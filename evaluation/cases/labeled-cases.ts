import type { Classification, Confidence, Severity } from '../../src/types/index.js';

export type DetectorGroup =
  | 'mock-data'
  | 'hardcoded-data'
  | 'placeholder-action'
  | 'simulated-success'
  | 'client-only-state';

export interface LabeledCaseFile {
  path: string;
  content: string;
}

export interface LabeledEvaluationCase {
  id: string;
  title: string;
  category: string;
  detectorGroup: DetectorGroup;
  shouldReport: boolean;
  expectedClassification: Classification | null;
  expectedRuleId: string | null;
  expectedSeverity: Severity | null;
  expectedConfidence: Confidence | null;
  rationale: string;
  files: LabeledCaseFile[];
}

export const LABELED_EVALUATION_CASES: LabeledEvaluationCase[] = [
  // =========================================================================
  // 1. MOCK DATA & TEST / DEMO FIXTURES (12 cases)
  // =========================================================================
  {
    id: 'eval-01',
    title: 'Imported mock dataset in production UI component',
    category: 'Imported mock datasets',
    detectorGroup: 'mock-data',
    shouldReport: true,
    expectedClassification: 'MOCKED',
    expectedRuleId: 'NP-MOCK-001',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'Both module path and exported symbol match mock dataset conventions in app code.',
    files: [
      {
        path: 'src/mocks/users.ts',
        content: `export const mockUsers = [{ id: '1', name: 'Alice', email: 'alice@example.com' }];`
      },
      {
        path: 'src/components/TeamList.tsx',
        content: `import { mockUsers } from '../mocks/users';\nexport function TeamList() { return <ul>{mockUsers.map(u => <li key={u.id}>{u.name}</li>)}</ul>; }`
      }
    ]
  },
  {
    id: 'eval-02',
    title: 'CommonJS require of fixture module in API route',
    category: 'Imported mock datasets',
    detectorGroup: 'mock-data',
    shouldReport: true,
    expectedClassification: 'MOCKED',
    expectedRuleId: 'NP-MOCK-001',
    expectedSeverity: 'high',
    expectedConfidence: 'medium',
    rationale: 'CommonJS require of fixture module in app/API code; confidence medium so severity is high (not critical).',
    files: [
      {
        path: 'src/fixtures/orders.js',
        content: `module.exports = [{ id: 'ord_1', total: 42 }];`
      },
      {
        path: 'src/app/api/orders/route.js',
        content: `const orders = require('../../../fixtures/orders');\nexport async function GET() { return Response.json({ orders }); }`
      }
    ]
  },
  {
    id: 'eval-03',
    title: 'Faker synthetic data import in production component',
    category: 'Imported mock datasets',
    detectorGroup: 'mock-data',
    shouldReport: true,
    expectedClassification: 'MOCKED',
    expectedRuleId: 'NP-MOCK-002',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'Application component directly imports @faker-js/faker.',
    files: [
      {
        path: 'src/components/CustomerCard.tsx',
        content: `import { faker } from '@faker-js/faker';\nexport function CustomerCard() { return <div>{faker.person.fullName()}</div>; }`
      }
    ]
  },
  {
    id: 'eval-04',
    title: 'Static domain JSON dataset imported as backend replacement',
    category: 'Imported mock datasets',
    detectorGroup: 'mock-data',
    shouldReport: true,
    expectedClassification: 'MOCKED',
    expectedRuleId: 'NP-MOCK-003',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'Component imports products.json containing product domain records.',
    files: [
      {
        path: 'src/data/products.json',
        content: JSON.stringify([
          { id: 'p1', name: 'Widget A', price: 29, stock: 10 },
          { id: 'p2', name: 'Widget B', price: 59, stock: 4 }
        ])
      },
      {
        path: 'src/components/Catalog.tsx',
        content: `import products from '../data/products.json';\nexport function Catalog() { return <div>{products.length}</div>; }`
      }
    ]
  },
  {
    id: 'eval-05',
    title: 'Fake authentication API route returning hardcoded mock JWT token',
    category: 'Fake authentication responses',
    detectorGroup: 'mock-data',
    shouldReport: true,
    expectedClassification: 'MOCKED',
    expectedRuleId: 'NP-MOCK-004',
    expectedSeverity: 'critical',
    expectedConfidence: 'high',
    rationale: 'API login route returns literal mock-jwt-token without DB/auth call.',
    files: [
      {
        path: 'src/app/api/auth/login/route.ts',
        content: `export async function POST() {\n  return Response.json({ token: 'mock-jwt-token', user: { id: '1', email: 'a@b.com', role: 'admin' } });\n}`
      }
    ]
  },
  {
    id: 'eval-06',
    title: 'Test-only mock dataset inside __tests__ directory',
    category: 'Test-only mock datasets',
    detectorGroup: 'mock-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Tests using faker and mock modules are legitimate test fixtures.',
    files: [
      {
        path: 'src/__tests__/TeamList.test.tsx',
        content: `import { faker } from '@faker-js/faker';\nimport { mockUsers } from '../mocks/users';\nexport const sample = { name: faker.person.fullName(), count: mockUsers.length };`
      },
      {
        path: 'src/mocks/users.ts',
        content: `export const mockUsers = [{ id: '1', name: 'Alice' }];`
      }
    ]
  },
  {
    id: 'eval-07',
    title: 'Test authentication fixture returning mock token inside .spec.ts',
    category: 'Test authentication fixtures',
    detectorGroup: 'mock-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Auth stub inside *.spec.ts is excluded from production findings.',
    files: [
      {
        path: 'src/auth/login.spec.ts',
        content: `export function mockLoginResponse() { return { token: 'mock-jwt-token', user: { id: '1', email: 't@example.com' } }; }`
      }
    ]
  },
  {
    id: 'eval-08',
    title: 'Storybook stories file using mock data',
    category: 'Test-only mock datasets',
    detectorGroup: 'mock-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Storybook *.stories.tsx files are legitimately populated with static/mock props.',
    files: [
      {
        path: 'src/components/TeamList.stories.tsx',
        content: `import { mockUsers } from '../mocks/users';\nexport const Default = { args: { users: mockUsers } };`
      },
      {
        path: 'src/mocks/users.ts',
        content: `export const mockUsers = [{ id: '1', name: 'Story User' }];`
      }
    ]
  },
  {
    id: 'eval-09',
    title: 'Demo/preview application directory excluded from production findings',
    category: 'Test-only mock datasets',
    detectorGroup: 'mock-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Explicit demo/ and preview/ directories are treated as sandbox environments.',
    files: [
      {
        path: 'src/preview/PreviewStore.tsx',
        content: `import { faker } from '@faker-js/faker';\nexport const previewName = faker.commerce.productName();`
      }
    ]
  },
  {
    id: 'eval-10',
    title: 'Legitimate i18n locale JSON import',
    category: 'Legitimate static configuration',
    detectorGroup: 'mock-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Translation JSON in locales/ is legitimate static localization config.',
    files: [
      {
        path: 'src/locales/en.json',
        content: JSON.stringify({ title: 'Welcome', submit: 'Save changes' })
      },
      {
        path: 'src/components/Header.tsx',
        content: `import en from '../locales/en.json';\nexport function Header() { return <h1>{en.title}</h1>; }`
      }
    ]
  },
  {
    id: 'eval-11',
    title: 'Real database-backed authentication API route',
    category: 'Test authentication fixtures',
    detectorGroup: 'mock-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'API route queries db.users.findUnique before returning session payload.',
    files: [
      {
        path: 'src/app/api/auth/login/route.ts',
        content: `declare const db: any;\nexport async function POST(req: Request) {\n  const { email } = await req.json();\n  const user = await db.users.findUnique({ where: { email } });\n  return Response.json({ user });\n}`
      }
    ]
  },
  {
    id: 'eval-12',
    title: 'Mock import gated behind NODE_ENV === test guard',
    category: 'Test-only mock datasets',
    detectorGroup: 'mock-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Code inside conditional NODE_ENV === "test" guard should not be flagged as production defect.',
    files: [
      {
        path: 'src/services/session.ts',
        content: `export function getDebugToken() {\n  if (process.env.NODE_ENV === 'test') {\n    return { token: 'mock-test-token', user: { id: '1', email: 't@t.com' } };\n  }\n  return null;\n}`
      }
    ]
  },

  // =========================================================================
  // 2. HARDCODED DATA & LEGITIMATE CONSTANTS / MARKETING (12 cases)
  // =========================================================================
  {
    id: 'eval-13',
    title: 'Hardcoded dashboard KPI metrics array',
    category: 'Hardcoded dashboard data',
    detectorGroup: 'hardcoded-data',
    shouldReport: true,
    expectedClassification: 'HARDCODED',
    expectedRuleId: 'NP-HARD-001',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'KPI metrics array embeds static revenue and active user counts.',
    files: [
      {
        path: 'src/components/Overview.tsx',
        content: `const stats = [\n  { label: 'Total Revenue', value: '$92,400', change: '+14.1%' },\n  { label: 'Active Users', value: '3,410', change: '+6.0%' }\n];\nexport function Overview() { return <div>{stats.map(s => <span key={s.label}>{s.value}</span>)}</div>; }`
      }
    ]
  },
  {
    id: 'eval-14',
    title: 'Hardcoded StatCard JSX props',
    category: 'Hardcoded dashboard data',
    detectorGroup: 'hardcoded-data',
    shouldReport: true,
    expectedClassification: 'HARDCODED',
    expectedRuleId: 'NP-HARD-001',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'StatCard renders literal Monthly Revenue currency figure.',
    files: [
      {
        path: 'src/components/KpiRow.tsx',
        content: `declare const StatCard: any;\nexport function KpiRow() { return <StatCard title="Monthly Revenue" value="$18,500" />; }`
      }
    ]
  },
  {
    id: 'eval-15',
    title: 'Hardcoded time-series chart dataset',
    category: 'Hardcoded chart datasets',
    detectorGroup: 'hardcoded-data',
    shouldReport: true,
    expectedClassification: 'HARDCODED',
    expectedRuleId: 'NP-HARD-004',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'Monthly time-series chart data with numeric revenue values embedded in component.',
    files: [
      {
        path: 'src/components/RevenueChart.tsx',
        content: `const revenueSeries = [\n  { month: 'Jan', revenue: 4200 },\n  { month: 'Feb', revenue: 5100 },\n  { month: 'Mar', revenue: 6400 }\n];\nexport function RevenueChart() { return <div>{revenueSeries.length}</div>; }`
      }
    ]
  },
  {
    id: 'eval-16',
    title: 'Static domain collection of orders rendered in UI',
    category: 'Hardcoded dashboard data',
    detectorGroup: 'hardcoded-data',
    shouldReport: true,
    expectedClassification: 'HARDCODED',
    expectedRuleId: 'NP-HARD-002',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'Hardcoded order objects rendered via .map without backend query.',
    files: [
      {
        path: 'src/components/OrdersTable.tsx',
        content: `const orders = [\n  { id: '1', customer: 'Acme', amount: 120, status: 'paid' },\n  { id: '2', customer: 'Globex', amount: 450, status: 'pending' }\n];\nexport function OrdersTable() { return <ul>{orders.map(o => <li key={o.id}>{o.customer}</li>)}</ul>; }`
      }
    ]
  },
  {
    id: 'eval-17',
    title: 'Placeholder user profile object in component state',
    category: 'Hardcoded dashboard data',
    detectorGroup: 'hardcoded-data',
    shouldReport: true,
    expectedClassification: 'HARDCODED',
    expectedRuleId: 'NP-HARD-003',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'useState initialized with John Doe @example.com profile.',
    files: [
      {
        path: 'src/components/AccountBadge.tsx',
        content: `import { useState } from 'react';\nexport function AccountBadge() {\n  const [user] = useState({ name: 'John Doe', email: 'john@example.com', role: 'Admin' });\n  return <span>{user.name}</span>;\n}`
      }
    ]
  },
  {
    id: 'eval-18',
    title: 'Legitimate application constants and limits',
    category: 'Legitimate static configuration',
    detectorGroup: 'hardcoded-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Constants under src/constants/ and numeric thresholds are legitimate configuration.',
    files: [
      {
        path: 'src/constants/limits.ts',
        content: `export const MAX_RETRIES = 3;\nexport const PAGE_SIZES = [{ label: '10', value: 10 }, { label: '25', value: 25 }];`
      }
    ]
  },
  {
    id: 'eval-19',
    title: 'Legitimate navigation links and dropdown options inside component',
    category: 'Legitimate static configuration',
    detectorGroup: 'hardcoded-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'UI navigation items and dropdown options are legitimate static UI structure.',
    files: [
      {
        path: 'src/components/Sidebar.tsx',
        content: `const NAV = [{ label: 'Home', href: '/' }, { label: 'Billing', href: '/billing' }];\nconst SIZES = [{ label: 'Small', value: 'sm' }, { label: 'Large', value: 'lg' }];\nexport function Sidebar() { return <div>{NAV.length}{SIZES.length}</div>; }`
      }
    ]
  },
  {
    id: 'eval-20',
    title: 'Legitimate table column definitions',
    category: 'Legitimate static configuration',
    detectorGroup: 'hardcoded-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Column configuration with header and accessorKey should not trigger hardcoded data.',
    files: [
      {
        path: 'src/components/OrderColumns.tsx',
        content: `export const columns = [{ header: 'Revenue', accessorKey: 'revenue' }, { header: 'Status', accessorKey: 'status' }];`
      }
    ]
  },
  {
    id: 'eval-21',
    title: 'Static marketing illustrations and feature cards',
    category: 'Static marketing illustrations',
    detectorGroup: 'hardcoded-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Marketing landing page illustrations and feature highlights are legitimate static content.',
    files: [
      {
        path: 'src/components/HeroShowcase.tsx',
        content: `const illustrations = [\n  { title: 'Fast Audits', description: 'Scan locally in milliseconds', image: '/img/audit.svg', alt: 'Audit diagram' },\n  { title: 'Zero Cloud', description: 'Runs offline on your code', image: '/img/local.svg', alt: 'Local lock' }\n];\nexport function HeroShowcase() { return <div>{illustrations.map(i => <img key={i.title} src={i.image} alt={i.alt} />)}</div>; }`
      }
    ]
  },
  {
    id: 'eval-22',
    title: 'Static marketing pricing plans and FAQs',
    category: 'Static marketing illustrations',
    detectorGroup: 'hardcoded-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Pricing tier definitions and FAQ copy are legitimate marketing data.',
    files: [
      {
        path: 'src/components/Pricing.tsx',
        content: `const plans = [\n  { name: 'Starter', price: '$19/mo', features: ['5 repos'], cta: 'Start' },\n  { name: 'Team', price: '$49/mo', features: ['Unlimited'], cta: 'Upgrade', popular: true }\n];\nconst faqs = [\n  { question: 'Is it local?', answer: 'Yes.' },\n  { question: 'Do you store code?', answer: 'No.' }\n];\nexport function Pricing() { return <div>{plans.length}{faqs.length}</div>; }`
      }
    ]
  },
  {
    id: 'eval-23',
    title: 'Empty initial form state object',
    category: 'Legitimate static configuration',
    detectorGroup: 'hardcoded-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Empty string initializers in useState({ name: "", email: "" }) are normal form defaults.',
    files: [
      {
        path: 'src/components/SignupFields.tsx',
        content: `import { useState } from 'react';\nexport function SignupFields() { const [profile, setProfile] = useState({ name: '', email: '' }); return <span>{profile.name}</span>; }`
      }
    ]
  },
  {
    id: 'eval-24',
    title: 'Chart color palette configuration',
    category: 'Legitimate static configuration',
    detectorGroup: 'hardcoded-data',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Static theme/color arrays are legitimate UI configuration.',
    files: [
      {
        path: 'src/components/ChartLegend.tsx',
        content: `const CHART_COLORS = [{ name: 'Primary', hex: '#2563eb' }, { name: 'Accent', hex: '#16a34a' }];\nexport function ChartLegend() { return <div>{CHART_COLORS.length}</div>; }`
      }
    ]
  },

  // =========================================================================
  // 3. PLACEHOLDER ACTIONS & DELEGATED HANDLERS (12 cases)
  // =========================================================================
  {
    id: 'eval-25',
    title: 'Empty form onSubmit handler calling only preventDefault',
    category: 'Empty event handlers',
    detectorGroup: 'placeholder-action',
    shouldReport: true,
    expectedClassification: 'PLACEHOLDER',
    expectedRuleId: 'NP-ACT-001',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'Form submission intercepts submit with preventDefault and does nothing.',
    files: [
      {
        path: 'src/components/Newsletter.tsx',
        content: `export function Newsletter() { return <form onSubmit={(e) => { e.preventDefault(); }}><button type="submit">Join</button></form>; }`
      }
    ]
  },
  {
    id: 'eval-26',
    title: 'Empty onClick arrow handler',
    category: 'Empty event handlers',
    detectorGroup: 'placeholder-action',
    shouldReport: true,
    expectedClassification: 'PLACEHOLDER',
    expectedRuleId: 'NP-ACT-001',
    expectedSeverity: 'medium',
    expectedConfidence: 'high',
    rationale: 'Button onClick is an empty arrow block.',
    files: [
      {
        path: 'src/components/Toolbar.tsx',
        content: `export function Toolbar() { return <button type="button" onClick={() => {}}>Refresh</button>; }`
      }
    ]
  },
  {
    id: 'eval-27',
    title: 'Console-only event handler',
    category: 'Empty event handlers',
    detectorGroup: 'placeholder-action',
    shouldReport: true,
    expectedClassification: 'PLACEHOLDER',
    expectedRuleId: 'NP-ACT-002',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'Handler only calls console.log instead of performing an action.',
    files: [
      {
        path: 'src/components/ShareButton.tsx',
        content: `export function ShareButton() {\n  const handleClick = () => { console.log('shared'); };\n  return <button type="button" onClick={handleClick}>Share</button>;\n}`
      }
    ]
  },
  {
    id: 'eval-28',
    title: 'Alert-only placeholder handler',
    category: 'Empty event handlers',
    detectorGroup: 'placeholder-action',
    shouldReport: true,
    expectedClassification: 'PLACEHOLDER',
    expectedRuleId: 'NP-ACT-003',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'Handler only shows browser alert() placeholder.',
    files: [
      {
        path: 'src/components/ReportExport.tsx',
        content: `export function ReportExport() {\n  const handleExport = () => alert('Export coming soon');\n  return <button type="button" onClick={handleExport}>Export</button>;\n}`
      }
    ]
  },
  {
    id: 'eval-29',
    title: 'Placeholder TODO handler with no functional statements',
    category: 'Placeholder TODO handlers',
    detectorGroup: 'placeholder-action',
    shouldReport: true,
    expectedClassification: 'PLACEHOLDER',
    expectedRuleId: 'NP-ACT-004',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'Handler body has zero statements and a TODO comment.',
    files: [
      {
        path: 'src/components/SyncControl.tsx',
        content: `export function SyncControl() {\n  const handleSync = () => {\n    // TODO: connect sync endpoint\n  };\n  return <button type="button" onClick={handleSync}>Sync Now</button>;\n}`
      }
    ]
  },
  {
    id: 'eval-30',
    title: 'Function throwing explicit Not implemented error',
    category: 'Placeholder TODO handlers',
    detectorGroup: 'placeholder-action',
    shouldReport: true,
    expectedClassification: 'PLACEHOLDER',
    expectedRuleId: 'NP-ACT-004',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'API route explicitly throws Not implemented.',
    files: [
      {
        path: 'src/app/api/webhook/route.ts',
        content: `export async function POST() {\n  throw new Error('Not implemented');\n}`
      }
    ]
  },
  {
    id: 'eval-31',
    title: 'Hardcoded disabled Coming soon button',
    category: 'Placeholder TODO handlers',
    detectorGroup: 'placeholder-action',
    shouldReport: true,
    expectedClassification: 'PLACEHOLDER',
    expectedRuleId: 'NP-ACT-005',
    expectedSeverity: 'medium',
    expectedConfidence: 'high',
    rationale: 'Button is permanently disabled with Coming soon title.',
    files: [
      {
        path: 'src/components/SsoButton.tsx',
        content: `export function SsoButton() { return <button type="button" disabled title="Coming soon">SSO Login</button>; }`
      }
    ]
  },
  {
    id: 'eval-32',
    title: 'Delegated destructured parent callback handler',
    category: 'Delegated event handlers',
    detectorGroup: 'placeholder-action',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Component delegates save action to parent onSave prop.',
    files: [
      {
        path: 'src/components/ChildForm.tsx',
        content: `export function ChildForm({ onSave }: { onSave: (v: string) => void }) {\n  const handleSubmit = (e: any) => { e.preventDefault(); onSave('hello'); };\n  return <form onSubmit={handleSubmit}><button type="submit">Save</button></form>;\n}`
      }
    ]
  },
  {
    id: 'eval-33',
    title: 'Delegated props.onSubmit callback via React.memo wrapper',
    category: 'Delegated event handlers',
    detectorGroup: 'placeholder-action',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Memoized component delegates via props.onSubmit.',
    files: [
      {
        path: 'src/components/MemoForm.tsx',
        content: `import React, { useState } from 'react';\nexport const MemoForm = React.memo(function MemoForm(props: { onSubmit: (v: string) => void }) {\n  const [text, setText] = useState('');\n  const handleSubmit = (e: any) => { e.preventDefault(); props.onSubmit(text); };\n  return <form onSubmit={handleSubmit}><button type="submit">Send</button></form>;\n});`
      }
    ]
  },
  {
    id: 'eval-34',
    title: 'Modal content wrapper using e.stopPropagation()',
    category: 'Delegated event handlers',
    detectorGroup: 'placeholder-action',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Preventing click bubbling inside a modal container is normal UI behavior.',
    files: [
      {
        path: 'src/components/ModalContent.tsx',
        content: `export function ModalContent({ children }: { children: any }) { return <div onClick={(e) => e.stopPropagation()}>{children}</div>; }`
      }
    ]
  },
  {
    id: 'eval-35',
    title: 'Default parameter no-op callback fallback',
    category: 'Delegated event handlers',
    detectorGroup: 'placeholder-action',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Default parameter fallback onClose = () => {} is safe defensive typing.',
    files: [
      {
        path: 'src/components/Drawer.tsx',
        content: `export function Drawer({ onClose = () => {} }: { onClose?: () => void }) { return <button type="button" onClick={onClose}>Close</button>; }`
      }
    ]
  },
  {
    id: 'eval-36',
    title: 'UI primitive button forwarding {...props}',
    category: 'Delegated event handlers',
    detectorGroup: 'placeholder-action',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Design system primitive in components/ui/ forwarding {...props} must not be flagged.',
    files: [
      {
        path: 'src/components/ui/button.tsx',
        content: `export function Button({ children, ...props }: any) { return <button {...props}>{children}</button>; }`
      }
    ]
  },

  // =========================================================================
  // 4. SIMULATED SUCCESS & LEGITIMATE TIMERS / INTEGRATIONS (9 cases)
  // =========================================================================
  {
    id: 'eval-37',
    title: 'Simulated payment confirmation with setTimeout and fake TXN ID',
    category: 'Simulated payment confirmations',
    detectorGroup: 'simulated-success',
    shouldReport: true,
    expectedClassification: 'MOCKED',
    expectedRuleId: 'NP-SIM-003',
    expectedSeverity: 'critical',
    expectedConfidence: 'high',
    rationale: 'Checkout handler uses setTimeout and synthetic TXN ID without Stripe/API call.',
    files: [
      {
        path: 'src/components/PayModal.tsx',
        content: `import { useState } from 'react';\nexport function PayModal() {\n  const [paid, setPaid] = useState(false);\n  const handlePay = () => {\n    setTimeout(() => {\n      const ref = \`TXN-\${Date.now()}\`;\n      setPaid(true);\n    }, 900);\n  };\n  return <button type="button" onClick={handlePay}>{paid ? 'Done' : 'Pay'}</button>;\n}`
      }
    ]
  },
  {
    id: 'eval-38',
    title: 'Simulated auth login handler setting authenticated state locally',
    category: 'Fake authentication responses',
    detectorGroup: 'simulated-success',
    shouldReport: true,
    expectedClassification: 'MOCKED',
    expectedRuleId: 'NP-SIM-004',
    expectedSeverity: 'critical',
    expectedConfidence: 'high',
    rationale: 'Login handler sets authenticated state without calling auth provider or backend.',
    files: [
      {
        path: 'src/components/LoginBox.tsx',
        content: `import { useState } from 'react';\nexport function LoginBox() {\n  const [isAuthenticated, setIsAuthenticated] = useState(false);\n  const handleLogin = (e: any) => { e.preventDefault(); setIsAuthenticated(true); };\n  return <form onSubmit={handleLogin}><button type="submit">{isAuthenticated ? 'In' : 'Sign In'}</button></form>;\n}`
      }
    ]
  },
  {
    id: 'eval-39',
    title: 'Promise-wrapped setTimeout simulating async API loading delay',
    category: 'Simulated payment confirmations',
    detectorGroup: 'simulated-success',
    shouldReport: true,
    expectedClassification: 'SUSPICIOUS',
    expectedRuleId: 'NP-SIM-001',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'Service function awaits Promise setTimeout with no network/DB call.',
    files: [
      {
        path: 'src/services/reportService.ts',
        content: `export async function generateReport() {\n  await new Promise((resolve) => setTimeout(resolve, 1000));\n  return { ok: true };\n}`
      }
    ]
  },
  {
    id: 'eval-40',
    title: 'setTimeout setting form submitted success state without API call',
    category: 'Simulated payment confirmations',
    detectorGroup: 'simulated-success',
    shouldReport: true,
    expectedClassification: 'SUSPICIOUS',
    expectedRuleId: 'NP-SIM-001',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'Form submit simulates completion with setTimeout and setSubmitted(true).',
    files: [
      {
        path: 'src/components/FeedbackForm.tsx',
        content: `import { useState } from 'react';\nexport function FeedbackForm() {\n  const [submitted, setSubmitted] = useState(false);\n  const handleSubmit = (e: any) => {\n    e.preventDefault();\n    setTimeout(() => setSubmitted(true), 500);\n  };\n  return <form onSubmit={handleSubmit}><button type="submit">{submitted ? 'Sent' : 'Send'}</button></form>;\n}`
      }
    ]
  },
  {
    id: 'eval-41',
    title: 'Legitimate search debounce timer with clearTimeout',
    category: 'Legitimate debounce timers',
    detectorGroup: 'simulated-success',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'useEffect debounce using setTimeout + clearTimeout is legitimate UI timing.',
    files: [
      {
        path: 'src/components/SearchBox.tsx',
        content: `import { useEffect, useState } from 'react';\nexport function SearchBox({ onQuery }: { onQuery: (q: string) => void }) {\n  const [q, setQ] = useState('');\n  useEffect(() => {\n    const t = setTimeout(() => onQuery(q), 250);\n    return () => clearTimeout(t);\n  }, [q, onQuery]);\n  return <input value={q} onChange={(e) => setQ(e.target.value)} />;\n}`
      }
    ]
  },
  {
    id: 'eval-42',
    title: 'Legitimate clipboard copy badge auto-dismiss timer',
    category: 'Legitimate debounce timers',
    detectorGroup: 'simulated-success',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'setTimeout(() => setCopied(false), 2000) after clipboard write is legitimate UI UX.',
    files: [
      {
        path: 'src/components/CopyBtn.tsx',
        content: `import { useState } from 'react';\nexport function CopyBtn({ text }: { text: string }) {\n  const [copied, setCopied] = useState(false);\n  const handleClick = async () => {\n    await navigator.clipboard.writeText(text);\n    setCopied(true);\n    setTimeout(() => setCopied(false), 2000);\n  };\n  return <button type="button" onClick={handleClick}>{copied ? 'Copied' : 'Copy'}</button>;\n}`
      }
    ]
  },
  {
    id: 'eval-43',
    title: 'Legitimate Stripe payment confirmation integration',
    category: 'Legitimate payment integrations',
    detectorGroup: 'simulated-success',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Real stripe.confirmPayment call before setting payment success state.',
    files: [
      {
        path: 'src/components/StripeCheckout.tsx',
        content: `declare const stripe: any;\nimport { useState } from 'react';\nexport function StripeCheckout() {\n  const [paid, setPaid] = useState(false);\n  const handleCheckout = async (e: any) => {\n    e.preventDefault();\n    await stripe.confirmPayment({ confirmParams: { return_url: '/done' } });\n    setPaid(true);\n  };\n  return <form onSubmit={handleCheckout}><button type="submit">{paid ? 'Paid' : 'Pay'}</button></form>;\n}`
      }
    ]
  },
  {
    id: 'eval-44',
    title: 'Legitimate checkout calling imported payment helper module',
    category: 'Legitimate payment integrations',
    detectorGroup: 'simulated-success',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'API fetch hidden inside imported ../lib/payments helper should be recognized via 1-hop cross-file resolution.',
    files: [
      {
        path: 'src/lib/payments.ts',
        content: `export async function submitCheckout(cartId: string) {\n  const res = await fetch('/api/checkout', { method: 'POST', body: JSON.stringify({ cartId }) });\n  return res.json();\n}`
      },
      {
        path: 'src/components/CheckoutPanel.tsx',
        content: `import { useState } from 'react';\nimport { submitCheckout } from '../lib/payments';\nexport function CheckoutPanel({ cartId }: { cartId: string }) {\n  const [paid, setPaid] = useState(false);\n  const handleCheckout = async (e: any) => {\n    e.preventDefault();\n    await submitCheckout(cartId);\n    setPaid(true);\n  };\n  return <form onSubmit={handleCheckout}><button type="submit">{paid ? 'Paid' : 'Pay'}</button></form>;\n}`
      }
    ]
  },
  {
    id: 'eval-45',
    title: 'Legitimate auth login calling imported auth helper',
    category: 'Test authentication fixtures',
    detectorGroup: 'simulated-success',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Imported loginUser helper performing fetch should prevent false positive on handleLogin.',
    files: [
      {
        path: 'src/lib/auth.ts',
        content: `export async function loginUser(email: string) {\n  return fetch('/api/auth/login', { method: 'POST', body: JSON.stringify({ email }) });\n}`
      },
      {
        path: 'src/components/SignInForm.tsx',
        content: `import { useState } from 'react';\nimport { loginUser } from '../lib/auth';\nexport function SignInForm() {\n  const [authenticated, setAuthenticated] = useState(false);\n  const handleLogin = async (e: any) => {\n    e.preventDefault();\n    await loginUser('a@b.com');\n    setAuthenticated(true);\n  };\n  return <form onSubmit={handleLogin}><button type="submit">{authenticated ? 'OK' : 'Go'}</button></form>;\n}`
      }
    ]
  },

  // =========================================================================
  // 5. CLIENT-ONLY STATE & REAL PERSISTENCE / UPLOADS (9 cases)
  // =========================================================================
  {
    id: 'eval-46',
    title: 'Local-only profile update modifying only React state',
    category: 'Local-only state changes',
    detectorGroup: 'client-only-state',
    shouldReport: true,
    expectedClassification: 'CLIENT_ONLY',
    expectedRuleId: 'NP-STATE-002',
    expectedSeverity: 'high',
    expectedConfidence: 'medium',
    rationale: 'handleSaveProfile calls setProfile with no API, helper, or storage persistence.',
    files: [
      {
        path: 'src/components/EditProfile.tsx',
        content: `import { useState } from 'react';\nexport function EditProfile() {\n  const [profile, setProfile] = useState({ bio: '' });\n  const handleSaveProfile = (e: any) => {\n    e.preventDefault();\n    setProfile({ bio: 'Updated locally' });\n  };\n  return <form onSubmit={handleSaveProfile}><button type="submit">Save</button><span>{profile.bio}</span></form>;\n}`
      }
    ]
  },
  {
    id: 'eval-47',
    title: 'Local-only form submission appending to in-memory React array',
    category: 'Local-only state changes',
    detectorGroup: 'client-only-state',
    shouldReport: true,
    expectedClassification: 'CLIENT_ONLY',
    expectedRuleId: 'NP-STATE-001',
    expectedSeverity: 'medium',
    expectedConfidence: 'medium',
    rationale: 'Form onSubmit appends to local state array without API or storage call.',
    files: [
      {
        path: 'src/components/TodoCreate.tsx',
        content: `import { useState } from 'react';\nexport function TodoCreate() {\n  const [todos, setTodos] = useState<string[]>([]);\n  const handleSubmit = (e: any) => {\n    e.preventDefault();\n    setTodos([...todos, 'New Task']);\n  };\n  return <form onSubmit={handleSubmit}><button type="submit">Add</button>{todos.length}</form>;\n}`
      }
    ]
  },
  {
    id: 'eval-48',
    title: 'Fake file upload creating only browser-local URL.createObjectURL preview',
    category: 'Fake upload previews',
    detectorGroup: 'client-only-state',
    shouldReport: true,
    expectedClassification: 'CLIENT_ONLY',
    expectedRuleId: 'NP-STATE-003',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'URL.createObjectURL called with no FormData, upload helper, or fetch upload.',
    files: [
      {
        path: 'src/components/PhotoDropzone.tsx',
        content: `import { useState } from 'react';\nexport function PhotoDropzone() {\n  const [preview, setPreview] = useState('');\n  const handleChange = (e: any) => {\n    const f = e.target.files?.[0];\n    if (f) setPreview(URL.createObjectURL(f));\n  };\n  return <div><input type="file" onChange={handleChange} />{preview && <img src={preview} />}</div>;\n}`
      }
    ]
  },
  {
    id: 'eval-49',
    title: 'Fake file upload using FileReader.readAsDataURL without upload request',
    category: 'Fake upload previews',
    detectorGroup: 'client-only-state',
    shouldReport: true,
    expectedClassification: 'CLIENT_ONLY',
    expectedRuleId: 'NP-STATE-003',
    expectedSeverity: 'high',
    expectedConfidence: 'high',
    rationale: 'FileReader.readAsDataURL sets local state without any upload API.',
    files: [
      {
        path: 'src/components/DocReader.tsx',
        content: `import { useState } from 'react';\nexport function DocReader() {\n  const [dataUrl, setDataUrl] = useState('');\n  const handleSelect = (e: any) => {\n    const reader = new FileReader();\n    reader.onload = () => setDataUrl(String(reader.result));\n    if (e.target.files?.[0]) reader.readAsDataURL(e.target.files[0]);\n  };\n  return <div><input type="file" onChange={handleSelect} />{dataUrl}</div>;\n}`
      }
    ]
  },
  {
    id: 'eval-50',
    title: 'Form with actual API fetch persistence',
    category: 'Forms with actual API persistence',
    detectorGroup: 'client-only-state',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Optimistic state update paired with fetch("/api/todos") is real persistence.',
    files: [
      {
        path: 'src/components/RealTodoForm.tsx',
        content: `import { useState } from 'react';\nexport function RealTodoForm() {\n  const [todos, setTodos] = useState<string[]>([]);\n  const handleSubmit = async (e: any) => {\n    e.preventDefault();\n    setTodos([...todos, 'New Task']);\n    await fetch('/api/todos', { method: 'POST', body: JSON.stringify({ title: 'New Task' }) });\n  };\n  return <form onSubmit={handleSubmit}><button type="submit">Add</button>{todos.length}</form>;\n}`
      }
    ]
  },
  {
    id: 'eval-51',
    title: 'Profile form calling API hidden behind imported helper function',
    category: 'Forms with actual API persistence',
    detectorGroup: 'client-only-state',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'saveUserProfile imported from ../lib/profileApi calls fetch, so handleSaveProfile is real.',
    files: [
      {
        path: 'src/lib/profileApi.ts',
        content: `export async function saveUserProfile(bio: string) {\n  return fetch('/api/profile', { method: 'PATCH', body: JSON.stringify({ bio }) });\n}`
      },
      {
        path: 'src/components/ProfileBioForm.tsx',
        content: `import { useState } from 'react';\nimport { saveUserProfile } from '../lib/profileApi';\nexport function ProfileBioForm() {\n  const [profile, setProfile] = useState({ bio: '' });\n  const handleSaveProfile = async (e: any) => {\n    e.preventDefault();\n    setProfile({ bio: 'Next' });\n    await saveUserProfile('Next');\n  };\n  return <form onSubmit={handleSaveProfile}><button type="submit">Save</button>{profile.bio}</form>;\n}`
      }
    ]
  },
  {
    id: 'eval-52',
    title: 'Preview followed by real FormData upload in same component',
    category: 'Preview followed by real upload',
    detectorGroup: 'client-only-state',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Preview URL.createObjectURL combined with FormData fetch upload on submit is legitimate UX.',
    files: [
      {
        path: 'src/components/AvatarWithSubmit.tsx',
        content: `import { useState } from 'react';\nexport function AvatarWithSubmit() {\n  const [preview, setPreview] = useState('');\n  const [file, setFile] = useState<File | null>(null);\n  const handlePick = (e: any) => {\n    const picked = e.target.files?.[0];\n    if (picked) { setFile(picked); setPreview(URL.createObjectURL(picked)); }\n  };\n  const handleSubmit = async (e: any) => {\n    e.preventDefault();\n    if (!file) return;\n    const fd = new FormData();\n    fd.append('file', file);\n    await fetch('/api/avatar', { method: 'POST', body: fd });\n  };\n  return <form onSubmit={handleSubmit}><input type="file" onChange={handlePick} />{preview}<button type="submit">Upload</button></form>;\n}`
      }
    ]
  },
  {
    id: 'eval-53',
    title: 'Preview followed by imported upload helper',
    category: 'Preview followed by real upload',
    detectorGroup: 'client-only-state',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'URL.createObjectURL paired with imported uploadMediaFile helper calling fetch is real.',
    files: [
      {
        path: 'src/lib/mediaApi.ts',
        content: `export async function uploadMediaFile(file: File) {\n  const formData = new FormData();\n  formData.append('media', file);\n  return fetch('/api/media', { method: 'POST', body: formData });\n}`
      },
      {
        path: 'src/components/MediaPicker.tsx',
        content: `import { useState } from 'react';\nimport { uploadMediaFile } from '../lib/mediaApi';\nexport function MediaPicker() {\n  const [preview, setPreview] = useState('');\n  const handleUpload = async (e: any) => {\n    const f = e.target.files?.[0];\n    if (!f) return;\n    setPreview(URL.createObjectURL(f));\n    await uploadMediaFile(f);\n  };\n  return <div><input type="file" onChange={handleUpload} />{preview}</div>;\n}`
      }
    ]
  },
  {
    id: 'eval-54',
    title: 'React state persisted to localStorage via useEffect',
    category: 'Forms with actual API persistence',
    detectorGroup: 'client-only-state',
    shouldReport: false,
    expectedClassification: null,
    expectedRuleId: null,
    expectedSeverity: null,
    expectedConfidence: null,
    rationale: 'Adding items to state that syncs to localStorage inside useEffect is persisted locally.',
    files: [
      {
        path: 'src/components/DraftNotes.tsx',
        content: `import { useEffect, useState } from 'react';\nexport function DraftNotes() {\n  const [notes, setNotes] = useState<string[]>([]);\n  useEffect(() => { localStorage.setItem('notes', JSON.stringify(notes)); }, [notes]);\n  const handleAddNote = () => setNotes([...notes, 'Note']);\n  return <button type="button" onClick={handleAddNote}>Add ({notes.length})</button>;\n}`
      }
    ]
  }
];
