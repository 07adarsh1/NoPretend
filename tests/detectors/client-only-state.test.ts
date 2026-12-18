import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCAN_CONFIG } from '../../src/config/defaults.js';
import { ClientOnlyStateDetector } from '../../src/detectors/client-only-state.detector.js';
import { buildProjectIndex } from '../../src/scanner/project-index.js';
import type { FileEntry } from '../../src/types/index.js';

function runClientOnlyDetector(content: string, filePath = 'src/components/Settings.tsx') {
  const entry: FileEntry = {
    absolutePath: `/project/${filePath}`,
    relativePath: filePath,
    extension: '.tsx',
    role: 'app',
    content,
    sourceFile: ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  };
  const project = buildProjectIndex('/project', [entry]);
  const detector = new ClientOnlyStateDetector();
  return detector.detect({ file: entry, project, config: DEFAULT_SCAN_CONFIG });
}

describe('ClientOnlyStateDetector', () => {
  it('flags local-only profile update and local-only URL.createObjectURL upload as CLIENT_ONLY potential issues', () => {
    const findings = runClientOnlyDetector(`
      export function ProfileEditor() {
        const [profile, setProfile] = useState({ name: '' });
        const [preview, setPreview] = useState('');

        const handleSaveProfile = (e: React.FormEvent) => {
          e.preventDefault();
          setProfile({ name: 'Updated' });
        };

        const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
          const f = e.target.files?.[0];
          if (f) setPreview(URL.createObjectURL(f));
        };

        return <form onSubmit={handleSaveProfile}><input type="file" onChange={handleAvatarChange} />{preview}</form>;
      }
    `);

    expect(findings.every((f) => f.classification === 'CLIENT_ONLY')).toBe(true);
    expect(findings.some((f) => f.ruleId === 'NP-STATE-002')).toBe(true);
    expect(findings.some((f) => f.ruleId === 'NP-STATE-003')).toBe(true);
    expect(findings[0]?.explanation.toLowerCase()).toContain('potential');
  });

  it('does NOT flag forms that call fetch, localStorage, or delegate to an onSave prop', () => {
    const findings = runClientOnlyDetector(`
      export function RealProfileForm({ onSave }: { onSave: (data: unknown) => Promise<void> }) {
        const [name, setName] = useState('');
        const [isOpen, setIsOpen] = useState(false);

        const handleSaveProfile = async (e: React.FormEvent) => {
          e.preventDefault();
          await onSave({ name });
        };

        const handleUpdateTheme = () => {
          localStorage.setItem('theme', 'dark');
          setIsOpen(false);
        };

        return <form onSubmit={handleSaveProfile}><button onClick={handleUpdateTheme}>{isOpen ? 'Close' : 'Open'}</button></form>;
      }
    `);

    expect(findings).toHaveLength(0);
  });
});
