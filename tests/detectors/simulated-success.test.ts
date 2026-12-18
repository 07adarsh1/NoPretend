import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCAN_CONFIG } from '../../src/config/defaults.js';
import { SimulatedSuccessDetector } from '../../src/detectors/simulated-success.detector.js';
import { buildProjectIndex } from '../../src/scanner/project-index.js';
import type { FileEntry } from '../../src/types/index.js';

function runSimulatedDetector(content: string, filePath = 'src/components/Flow.tsx') {
  const entry: FileEntry = {
    absolutePath: `/project/${filePath}`,
    relativePath: filePath,
    extension: '.tsx',
    role: 'app',
    content,
    sourceFile: ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  };
  const project = buildProjectIndex('/project', [entry]);
  const detector = new SimulatedSuccessDetector();
  return detector.detect({ file: entry, project, config: DEFAULT_SCAN_CONFIG });
}

describe('SimulatedSuccessDetector', () => {
  it('flags setTimeout simulated success and fake payment confirmation', () => {
    const findings = runSimulatedDetector(`
      export function Payment() {
        const [paid, setPaid] = useState(false);
        const handleCheckout = () => {
          setTimeout(() => {
            setPaid(true);
          }, 1000);
        };
        return <button onClick={handleCheckout}>{paid ? 'Paid' : 'Pay'}</button>;
      }
    `);

    expect(findings.some((f) => f.ruleId === 'NP-SIM-003' && f.severity === 'critical')).toBe(true);
  });

  it('flags Promise setTimeout loading delay with no network call', () => {
    const findings = runSimulatedDetector(`
      export async function loadReports() {
        await new Promise((resolve) => setTimeout(resolve, 600));
        return [];
      }
    `);

    expect(findings.some((f) => f.ruleId === 'NP-SIM-001' && f.classification === 'SUSPICIOUS')).toBe(
      true
    );
  });

  it('does NOT flag legitimate debounce setTimeout, toast/copied auto-dismiss, or real fetch + setSuccess', () => {
    const findings = runSimulatedDetector(`
      export function Legitimate() {
        const [copied, setCopied] = useState(false);
        const [saved, setSaved] = useState(false);

        const handleCopy = async () => {
          await navigator.clipboard.writeText('abc');
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        };

        const handleSave = async () => {
          await fetch('/api/settings', { method: 'POST' });
          setSaved(true);
        };

        return <div>{copied}{saved}</div>;
      }
    `);

    expect(findings).toHaveLength(0);
  });
});
