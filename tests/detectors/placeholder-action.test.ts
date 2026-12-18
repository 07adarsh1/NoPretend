import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCAN_CONFIG } from '../../src/config/defaults.js';
import { PlaceholderActionDetector } from '../../src/detectors/placeholder-action.detector.js';
import { buildProjectIndex } from '../../src/scanner/project-index.js';
import type { FileEntry, FileRole } from '../../src/types/index.js';

function runPlaceholderDetector(
  content: string,
  filePath = 'src/components/Actions.tsx',
  role: FileRole = 'app'
) {
  const entry: FileEntry = {
    absolutePath: `/project/${filePath}`,
    relativePath: filePath,
    extension: '.tsx',
    role,
    content,
    sourceFile: ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  };
  const project = buildProjectIndex('/project', [entry]);
  const detector = new PlaceholderActionDetector();
  return detector.detect({ file: entry, project, config: DEFAULT_SCAN_CONFIG });
}

describe('PlaceholderActionDetector', () => {
  it('flags empty submit handler, console-only handler, alert placeholder, and disabled coming soon button', () => {
    const findings = runPlaceholderDetector(`
      export function Actions() {
        const handleExport = () => { console.log('exporting'); };
        const handleAlert = () => alert('Coming soon!');
        return (
          <div>
            <form onSubmit={(e) => { e.preventDefault(); }}>
              <button type="submit">Send</button>
            </form>
            <button type="button" onClick={handleExport}>Export</button>
            <button type="button" onClick={handleAlert}>Notify</button>
            <button type="button" disabled title="Coming soon">Sync</button>
          </div>
        );
      }
    `);

    const ruleIds = new Set(findings.map((f) => f.ruleId));
    expect(ruleIds.has('NP-ACT-001')).toBe(true);
    expect(ruleIds.has('NP-ACT-002')).toBe(true);
    expect(ruleIds.has('NP-ACT-003')).toBe(true);
    expect(ruleIds.has('NP-ACT-005')).toBe(true);
  });

  it('flags unwired button outside a form', () => {
    const findings = runPlaceholderDetector(`
      export function Toolbar() {
        return <button type="button">Delete All</button>;
      }
    `);

    expect(findings.some((f) => f.ruleId === 'NP-ACT-006')).toBe(true);
  });

  it('does NOT flag modal stopPropagation, dynamic disabled buttons, form submit buttons, or UI primitives', () => {
    const findingsApp = runPlaceholderDetector(`
      export function ValidForm({ isLoading, onClose = () => {} }: { isLoading: boolean; onClose?: () => void }) {
        const handleSubmit = async (e: React.FormEvent) => {
          e.preventDefault();
          await fetch('/api/save', { method: 'POST' });
        };
        return (
          <div onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleSubmit}>
              <button type="submit" disabled={isLoading}>Save</button>
            </form>
            <button type="button" onClick={onClose}>Close</button>
          </div>
        );
      }
    `);
    expect(findingsApp).toHaveLength(0);

    const findingsPrimitive = runPlaceholderDetector(
      `export function Button({ children, ...props }: any) { return <button {...props}>{children}</button>; }`,
      'src/components/ui/button.tsx',
      'ui-primitive'
    );
    expect(findingsPrimitive).toHaveLength(0);
  });
});
