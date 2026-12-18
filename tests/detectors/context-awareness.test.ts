import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCAN_CONFIG } from '../../src/config/defaults.js';
import {
  ClientOnlyStateDetector,
  HardcodedDataDetector,
  MockDataDetector,
  PlaceholderActionDetector,
  SimulatedSuccessDetector,
} from '../../src/detectors/index.js';
import { buildProjectIndex } from '../../src/scanner/project-index.js';
import type { FileEntry, Finding } from '../../src/types/index.js';

function scanVirtualProject(files: Array<{ path: string; content: string; role?: FileEntry['role'] }>): Finding[] {
  const entries: FileEntry[] = files.map((f) => ({
    absolutePath: `/project/${f.path}`,
    relativePath: f.path,
    extension: f.path.endsWith('.tsx') ? '.tsx' : '.ts',
    role: f.role ?? (f.path.includes('/api/') ? 'api' : 'app'),
    content: f.content,
    sourceFile: ts.createSourceFile(
      f.path,
      f.content,
      ts.ScriptTarget.Latest,
      true,
      f.path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    ),
  }));

  const project = buildProjectIndex('/project', entries);
  const detectors = [
    new MockDataDetector(),
    new HardcodedDataDetector(),
    new PlaceholderActionDetector(),
    new SimulatedSuccessDetector(),
    new ClientOnlyStateDetector(),
  ];

  return entries.flatMap((entry) =>
    detectors.flatMap((detector) =>
      detector.detect({ file: entry, project, config: DEFAULT_SCAN_CONFIG }),
    ),
  );
}

describe('Phase 5.1 Context-Aware Detector & False-Positive Regression Tests', () => {
  it('does not flag reusable submit wrapper, conditional loading disabled button, or dropzone trigger while keeping genuine unwired buttons', () => {
    const cleanFindings = scanVirtualProject([
      {
        path: 'src/components/FormSubmit.tsx',
        content: `
          import { useFormStatus } from 'react-dom';
          export function FormSubmit({ children, disabled }: { children: React.ReactNode; disabled?: boolean }) {
            const { pending } = useFormStatus();
            return <Button type="submit" disabled={pending || disabled}>{children}</Button>;
          }
        `,
      },
      {
        path: 'src/components/ModelPicker.tsx',
        content: `
          export function ModelPicker({ isLoading, models, onSelectModel }: { isLoading: boolean; models: string[]; onSelectModel: () => void }) {
            return (
              <div>
                {isLoading ? (
                  <Button type="button" disabled>Loading...</Button>
                ) : models.length > 0 ? (
                  <Button type="button" onClick={onSelectModel}>Select</Button>
                ) : (
                  <Button type="button" disabled>No models available</Button>
                )}
              </div>
            );
          }
        `,
      },
      {
        path: 'src/components/UploadTrigger.tsx',
        content: `
          export function UploadTrigger({ getRootProps, getInputProps }: any) {
            return (
              <div {...getRootProps()}>
                <input {...getInputProps()} />
                <Button type="button">Pick Image</Button>
              </div>
            );
          }
        `,
      },
    ]);

    expect(cleanFindings).toHaveLength(0);

    const tpFindings = scanVirtualProject([
      {
        path: 'src/app/cart/page.tsx',
        content: `
          export function CartPage() {
            return (
              <div>
                <Button type="button">Go to Checkout</Button>
                <Button type="button" disabled>Coming soon</Button>
              </div>
            );
          }
        `,
      },
    ]);

    expect(tpFindings.some((f) => f.ruleId === 'NP-ACT-006')).toBe(true);
    expect(tpFindings.some((f) => f.ruleId === 'NP-ACT-005')).toBe(true);
  });

  it('distinguishes Promise.race timeouts, clearTimeout retries, and crawler rate-limit pacers from fake setTimeout simulations', () => {
    const cleanFindings = scanVirtualProject([
      {
        path: 'src/lib/worker.ts',
        content: `
          export async function runWithDeadline(task: () => Promise<string>, ms: number) {
            let timer: NodeJS.Timeout | undefined;
            const timeout = new Promise<string>((resolve) => {
              timer = setTimeout(() => resolve('timeout'), ms);
            });
            try {
              return await Promise.race([task(), timeout]);
            } finally {
              clearTimeout(timer);
            }
          }

          export async function paceRequests(leftMs: number, heartbeat: () => Promise<void>) {
            await new Promise((resolve) => setTimeout(resolve, leftMs));
            await heartbeat();
          }
        `,
      },
    ]);

    expect(cleanFindings).toHaveLength(0);

    const tpFindings = scanVirtualProject([
      {
        path: 'src/components/FakeFlow.tsx',
        content: `
          export async function loadDashboardMetrics() {
            await new Promise((resolve) => setTimeout(resolve, 600));
            return [];
          }
        `,
      },
    ]);

    expect(tpFindings.some((f) => f.ruleId === 'NP-SIM-001')).toBe(true);
  });

  it('traces nested fetch progress callbacks, child prop sync helpers, AI SDK useChat hooks, and multi-hop uploads', () => {
    const cleanFindings = scanVirtualProject([
      {
        path: 'src/lib/apiClient.ts',
        content: `
          export async function apiRequest(url: string, body: unknown) {
            return fetch(url, { method: 'POST', body: JSON.stringify(body) });
          }
        `,
      },
      {
        path: 'src/services/uploadService.ts',
        content: `
          import { apiRequest } from '../lib/apiClient';
          export async function uploadUserAvatar(file: File) {
            return apiRequest('/api/avatar', { name: file.name });
          }
        `,
      },
      {
        path: 'src/components/AvatarWithPreview.tsx',
        content: `
          import { uploadUserAvatar } from '../services/uploadService';
          export function AvatarWithPreview() {
            const [preview, setPreview] = useState('');
            const handleFileChange = async (file: File) => {
              setPreview(URL.createObjectURL(file));
              await uploadUserAvatar(file);
            };
            return <input type="file" onChange={(e) => handleFileChange(e.target.files![0]!)} />;
          }
        `,
      },
      {
        path: 'src/components/JobSyncSection.tsx',
        content: `
          export function JobSyncSection() {
            const [message, setMessage] = useState('');
            const [connections, setConnections] = useState({});
            async function handleSync(waitForJob: any) {
              const res = await fetch('/api/sync', { method: 'POST' });
              const data = await res.json();
              await waitForJob(data.jobId, {
                onUpdate: (job: any) => setMessage(job.note),
              });
            }
            function markConnected(key: string) {
              setConnections((prev: any) => ({ ...prev, [key]: true }));
            }
            return (
              <div>
                <button type="button" onClick={handleSync}>Sync</button>
                <KeyRow onStatusChange={markConnected} />
              </div>
            );
          }
        `,
      },
      {
        path: 'src/components/AiChatPanel.tsx',
        content: `
          import { useChat } from '@ai-sdk/react';
          export function AiChatPanel() {
            const { handleSubmit } = useChat();
            const [loading, setLoading] = useState(false);
            const [attachment, setAttachment] = useState(null);
            const onSubmit = (e: any) => {
              setLoading(true);
              handleSubmit(e);
              setAttachment(null);
            };
            return <form onSubmit={onSubmit}><button type="submit">Send</button></form>;
          }
        `,
      },
    ]);

    expect(cleanFindings).toHaveLength(0);
  });

  it('recognizes awaited async service helpers in route handlers while still flagging mock token stubs and static marketing vs product catalogs', () => {
    const cleanFindings = scanVirtualProject([
      {
        path: 'src/lib/prisma.ts',
        content: `export const db = prisma;`,
      },
      {
        path: 'src/lib/sites.ts',
        content: `
          import { db } from './prisma';
          export async function listConnectedSites(userId: string) {
            return db.site.findMany({ where: { userId } });
          }
        `,
      },
      {
        path: 'src/app/api/sites/route.ts',
        role: 'api',
        content: `
          import { auth } from '@/lib/auth';
          import { listConnectedSites } from '../../../lib/sites';
          export async function GET() {
            const session = await auth();
            return Response.json(await listConnectedSites(session.user.id));
          }
        `,
      },
      {
        path: 'src/components/FeaturesSection.tsx',
        content: `
          const features = [
            { title: 'Local First', description: 'Zero code sent off-device' },
            { title: 'AST Powered', description: 'Inspects TypeScript nodes' }
          ];
          export function FeaturesSection() {
            return <div>{features.map((f) => <div key={f.title}>{f.title}</div>)}</div>;
          }
        `,
      },
    ]);

    expect(cleanFindings).toHaveLength(0);

    const tpFindings = scanVirtualProject([
      {
        path: 'src/app/api/fake-login/route.ts',
        role: 'api',
        content: `
          export async function POST() {
            return Response.json({ token: 'mock-jwt-abc', user: { email: 'test@example.com' } });
          }
        `,
      },
    ]);

    expect(tpFindings.some((f) => f.ruleId === 'NP-MOCK-004' && f.severity === 'critical')).toBe(true);
  });
});
