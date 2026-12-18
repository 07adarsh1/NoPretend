import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCAN_CONFIG } from '../../src/config/defaults.js';
import { HardcodedDataDetector } from '../../src/detectors/hardcoded-data.detector.js';
import { buildProjectIndex } from '../../src/scanner/project-index.js';
import type { FileEntry, FileRole } from '../../src/types/index.js';

function runHardcodedDetector(content: string, filePath = 'src/components/Widget.tsx', role: FileRole = 'app') {
  const entry: FileEntry = {
    absolutePath: `/project/${filePath}`,
    relativePath: filePath,
    extension: '.tsx',
    role,
    content,
    sourceFile: ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  };
  const project = buildProjectIndex('/project', [entry]);
  const detector = new HardcodedDataDetector();
  return detector.detect({ file: entry, project, config: DEFAULT_SCAN_CONFIG });
}

describe('HardcodedDataDetector', () => {
  it('flags hardcoded dashboard KPI metrics and StatCard literals', () => {
    const findings = runHardcodedDetector(`
      export function Dashboard() {
        return <StatCard title="Total Revenue" value="$48,290" />;
      }
    `);

    expect(findings.some((f) => f.ruleId === 'NP-HARD-001' && f.classification === 'HARDCODED')).toBe(true);
  });

  it('flags fixed chart time-series datasets', () => {
    const findings = runHardcodedDetector(`
      const chartData = [
        { month: 'Jan', revenue: 1000 },
        { month: 'Feb', revenue: 2000 },
        { month: 'Mar', revenue: 3000 }
      ];
      export function RevenueChart() { return <div>{chartData.length}</div>; }
    `);

    expect(findings.some((f) => f.ruleId === 'NP-HARD-004')).toBe(true);
  });

  it('flags placeholder user profile state', () => {
    const findings = runHardcodedDetector(`
      export function Profile() {
        const [profile, setProfile] = useState({ name: 'Jane Doe', email: 'jane@example.com', role: 'Admin' });
        return <div>{profile.name}</div>;
      }
    `);

    expect(findings.some((f) => f.ruleId === 'NP-HARD-003')).toBe(true);
  });

  it('does NOT flag legitimate constants, navigation links, dropdown options, FAQs, or pricing tiers', () => {
    const findings = runHardcodedDetector(`
      const NAV_LINKS = [
        { label: 'Home', href: '/' },
        { label: 'Docs', href: '/docs' }
      ];
      const PAGE_SIZES = [
        { label: '10 rows', value: 10 },
        { label: '25 rows', value: 25 }
      ];
      const FAQS = [
        { question: 'How does billing work?', answer: 'Monthly or annually.' },
        { question: 'Can I cancel?', answer: 'Yes.' }
      ];
      const PLANS = [
        { name: 'Starter', price: '$19/mo', features: ['5 projects'], cta: 'Start' },
        { name: 'Pro', price: '$49/mo', features: ['Unlimited'], cta: 'Upgrade', popular: true }
      ];
      const [form, setForm] = useState({ name: '', email: '' });
      export function Marketing() {
        return <div>{NAV_LINKS.length}{PAGE_SIZES.length}{FAQS.length}{PLANS.length}{form.name}</div>;
      }
    `);

    expect(findings).toHaveLength(0);
  });
});
