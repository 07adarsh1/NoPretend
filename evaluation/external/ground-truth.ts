export type ExternalCategory =
  | 'SaaS Dashboard'
  | 'E-commerce'
  | 'AI Chatbot'
  | 'Project Management'
  | 'File Management';

export interface InspectedFindingGroundTruth {
  ruleId: string;
  filePath: string;
  line: number;
  verdict: 'TP' | 'FP';
  rationale: string;
}

export interface ExpectedGraphCheck {
  label: string;
  expectedSymbolSubstrings: string[];
  expectedMinConfirmedEdges?: number;
}

export interface ExternalRepoGroundTruth {
  id: string;
  name: string;
  githubRepo: string;
  url: string;
  category: ExternalCategory;
  license: 'MIT';
  pinnedCommit: string;
  expectedFramework: 'nextjs' | 'react' | 'node-http' | 'unknown';
  inspectedFindings: InspectedFindingGroundTruth[];
  knownMissedDefectCount: number;
  graphChecks: ExpectedGraphCheck[];
  expectedRuntimeBlockedWithoutBaseUrl: boolean;
  expectedPersistenceClassifications: Array<'PERSISTENCE_UNVERIFIED'>;
  expectedDefaultRepairStatus: 'PLAN_ONLY';
  expectedRepairVerificationStatusWhenUnstarted: 'VERIFICATION_BLOCKED';
}

export const EXTERNAL_REPOSITORIES: ExternalRepoGroundTruth[] = [
  {
    id: 'crawlseo',
    name: 'crawlseo',
    githubRepo: 'crawlseo/crawlseo',
    url: 'https://github.com/crawlseo/crawlseo',
    category: 'SaaS Dashboard',
    license: 'MIT',
    pinnedCommit: 'b990609',
    expectedFramework: 'nextjs',
    inspectedFindings: [
      {
        ruleId: 'NP-MOCK-004',
        filePath: 'app/(dashboard)/settings/actions.ts',
        line: 17,
        verdict: 'FP',
        rationale: 'sessionUser() awaits NextAuth session via auth() before returning { id, email }.',
      },
      {
        ruleId: 'NP-MOCK-004',
        filePath: 'app/api/bing/sites/route.ts',
        line: 12,
        verdict: 'FP',
        rationale: 'GET awaits listBingSites(session.user.id) inside Response.json().',
      },
      {
        ruleId: 'NP-SIM-001',
        filePath: 'lib/crawler/robots.ts',
        line: 309,
        verdict: 'FP',
        rationale: 'Crawl-delay pacer Promise-wrapped setTimeout for polite HTTP crawling.',
      },
      {
        ruleId: 'NP-SIM-001',
        filePath: 'lib/jobs/loop.ts',
        line: 201,
        verdict: 'FP',
        rationale: 'Background worker loop shutdown timeout sleep.',
      },
      {
        ruleId: 'NP-SIM-001',
        filePath: 'lib/jobs/scheduler.ts',
        line: 253,
        verdict: 'FP',
        rationale: 'Job scheduler polling/backoff sleep.',
      },
      {
        ruleId: 'NP-SIM-001',
        filePath: 'worker/worker.ts',
        line: 105,
        verdict: 'FP',
        rationale: 'Process uncaughtException graceful flush delay before exit.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'components/account/account-actions.tsx',
        line: 40,
        verdict: 'FP',
        rationale: 'Reusable SubmitButton (type="submit") rendered inside parent <form action={...}>.',
      },
      {
        ruleId: 'NP-STATE-004',
        filePath: 'components/settings/bing-site-section.tsx',
        line: 103,
        verdict: 'FP',
        rationale: 'Optimistic message state update coupled with server action callback prop.',
      },
      {
        ruleId: 'NP-STATE-004',
        filePath: 'components/settings/connections-section.tsx',
        line: 140,
        verdict: 'FP',
        rationale: 'UI connection banner state synced via parent server flow.',
      },
      {
        ruleId: 'NP-STATE-004',
        filePath: 'components/sites/action-buttons.tsx',
        line: 226,
        verdict: 'FP',
        rationale: 'Status badge state callback after site action mutation.',
      },
      {
        ruleId: 'NP-STATE-004',
        filePath: 'components/sites/evaluate-alerts-button.tsx',
        line: 60,
        verdict: 'FP',
        rationale: 'Outcome banner state updated from alert evaluation action.',
      },
      {
        ruleId: 'NP-STATE-004',
        filePath: 'components/sites/sync-button.tsx',
        line: 159,
        verdict: 'FP',
        rationale: 'Sync status state updated around backend sync callback.',
      },
    ],
    knownMissedDefectCount: 0,
    graphChecks: [
      { label: 'Account route discovery', expectedSymbolSubstrings: ['account'], expectedMinConfirmedEdges: 0 },
      { label: 'Bing sites API discovery', expectedSymbolSubstrings: ['bing'], expectedMinConfirmedEdges: 5 },
    ],
    expectedRuntimeBlockedWithoutBaseUrl: true,
    expectedPersistenceClassifications: ['PERSISTENCE_UNVERIFIED'],
    expectedDefaultRepairStatus: 'PLAN_ONLY',
    expectedRepairVerificationStatusWhenUnstarted: 'VERIFICATION_BLOCKED',
  },
  {
    id: 'next-ecommerce-shopco',
    name: 'next-ecommerce-shopco',
    githubRepo: 'mohammadoftadeh/next-ecommerce-shopco',
    url: 'https://github.com/mohammadoftadeh/next-ecommerce-shopco',
    category: 'E-commerce',
    license: 'MIT',
    pinnedCommit: 'f360acb',
    expectedFramework: 'nextjs',
    inspectedFindings: [
      {
        ruleId: 'NP-HARD-002',
        filePath: 'src/app/page.tsx',
        line: 9,
        verdict: 'TP',
        rationale: 'Static hardcoded newArrivalsData product catalog without backend fetch.',
      },
      {
        ruleId: 'NP-HARD-002',
        filePath: 'src/app/page.tsx',
        line: 60,
        verdict: 'TP',
        rationale: 'Static hardcoded topSellingData product catalog without backend fetch.',
      },
      {
        ruleId: 'NP-HARD-002',
        filePath: 'src/app/page.tsx',
        line: 111,
        verdict: 'TP',
        rationale: 'Static hardcoded relatedProductData product catalog without backend fetch.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'src/app/cart/page.tsx',
        line: 94,
        verdict: 'TP',
        rationale: 'Promo "Apply" button has no onClick handler or form submission.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'src/app/cart/page.tsx',
        line: 101,
        verdict: 'TP',
        rationale: '"Go to Checkout" button has no onClick handler, link, or payment route.',
      },
      {
        ruleId: 'NP-STATE-004',
        filePath: 'src/components/cart-page/ProductCard.tsx',
        line: 117,
        verdict: 'TP',
        rationale: 'Cart quantity increment dispatches only browser Redux state with no backend sync.',
      },
      {
        ruleId: 'NP-STATE-004',
        filePath: 'src/components/cart-page/ProductCard.tsx',
        line: 120,
        verdict: 'TP',
        rationale: 'Cart item remove/decrement dispatches only browser Redux state with no backend sync.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'src/components/common/ReviewCard.tsx',
        line: 41,
        verdict: 'TP',
        rationale: 'Ellipsis review action button has no onClick handler.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'src/components/layout/Banner/TopBanner.tsx',
        line: 16,
        verdict: 'TP',
        rationale: 'Banner dismiss button has no onClick state handler.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'src/components/layout/Footer/NewsLetterSection.tsx',
        line: 39,
        verdict: 'TP',
        rationale: '"Subscribe to Newsletter" button has no click or submit handler.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'src/components/product-page/Tabs/ReviewsContent.tsx',
        line: 36,
        verdict: 'TP',
        rationale: '"Write a Review" button has no click or modal trigger handler.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'src/components/shop-page/filters/index.tsx',
        line: 22,
        verdict: 'TP',
        rationale: '"Apply Filter" button has no click handler.',
      },
    ],
    knownMissedDefectCount: 0,
    graphChecks: [
      { label: 'Storefront & Cart page grouping', expectedSymbolSubstrings: ['cart', 'home', 'shop'], expectedMinConfirmedEdges: 20 },
    ],
    expectedRuntimeBlockedWithoutBaseUrl: true,
    expectedPersistenceClassifications: ['PERSISTENCE_UNVERIFIED'],
    expectedDefaultRepairStatus: 'PLAN_ONLY',
    expectedRepairVerificationStatusWhenUnstarted: 'VERIFICATION_BLOCKED',
  },
  {
    id: 'nextjs-ollama-llm-ui',
    name: 'nextjs-ollama-llm-ui',
    githubRepo: 'jakobhoeg/nextjs-ollama-llm-ui',
    url: 'https://github.com/jakobhoeg/nextjs-ollama-llm-ui',
    category: 'AI Chatbot',
    license: 'MIT',
    pinnedCommit: '79c53f4',
    expectedFramework: 'nextjs',
    inspectedFindings: [
      {
        ruleId: 'NP-STATE-002',
        filePath: 'src/components/edit-username-form.tsx',
        line: 43,
        verdict: 'TP',
        rationale: 'Username update persists only in browser Zustand/localStorage store with no server API.',
      },
      {
        ruleId: 'NP-SIM-002',
        filePath: 'src/components/edit-username-form.tsx',
        line: 44,
        verdict: 'TP',
        rationale: 'toast.success("Name updated successfully") fires synchronously after local store update.',
      },
      {
        ruleId: 'NP-STATE-001',
        filePath: 'src/components/chat/chat.tsx',
        line: 79,
        verdict: 'FP',
        rationale: 'Calls Vercel AI SDK useChat handleSubmit() which posts to /api/chat.',
      },
      {
        ruleId: 'NP-STATE-004',
        filePath: 'src/components/chat/chat.tsx',
        line: 107,
        verdict: 'TP',
        rationale: 'removeLatestMessage modifies client chat state and localStorage with no backend persistence.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'src/components/image-embedder.tsx',
        line: 47,
        verdict: 'FP',
        rationale: 'Button sits inside react-dropzone <div {...getRootProps()}> upload trigger.',
      },
      {
        ruleId: 'NP-ACT-005',
        filePath: 'src/components/chat/chat-bottombar.tsx',
        line: 102,
        verdict: 'FP',
        rationale: 'Hardcoded disabled attribute occurs inside an enclosing isLoading ? ... : ... ternary.',
      },
      {
        ruleId: 'NP-ACT-005',
        filePath: 'src/components/chat/chat-topbar.tsx',
        line: 115,
        verdict: 'FP',
        rationale: 'Disabled button in chat-topbar is conditionally rendered during loading.',
      },
    ],
    knownMissedDefectCount: 0,
    graphChecks: [
      { label: 'Chat API route discovery', expectedSymbolSubstrings: ['chat'], expectedMinConfirmedEdges: 0 },
    ],
    expectedRuntimeBlockedWithoutBaseUrl: true,
    expectedPersistenceClassifications: ['PERSISTENCE_UNVERIFIED'],
    expectedDefaultRepairStatus: 'PLAN_ONLY',
    expectedRepairVerificationStatusWhenUnstarted: 'VERIFICATION_BLOCKED',
  },
  {
    id: 'SprintEase',
    name: 'SprintEase',
    githubRepo: 'RicardoGEsteves/SprintEase',
    url: 'https://github.com/RicardoGEsteves/SprintEase',
    category: 'Project Management',
    license: 'MIT',
    pinnedCommit: '42c775d',
    expectedFramework: 'nextjs',
    inspectedFindings: [
      {
        ruleId: 'NP-ACT-006',
        filePath: 'app/(marketing)/_components/footer.tsx',
        line: 10,
        verdict: 'TP',
        rationale: '"Privacy Policy" footer button has no onClick or Link destination.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'app/(marketing)/_components/footer.tsx',
        line: 13,
        verdict: 'TP',
        rationale: '"Terms of Service" footer button has no onClick or Link destination.',
      },
      {
        ruleId: 'NP-ACT-006',
        filePath: 'components/form/form-submit.tsx',
        line: 24,
        verdict: 'FP',
        rationale: 'Reusable FormSubmit wrapper (<Button type="submit">) mounted inside parent forms.',
      },
    ],
    knownMissedDefectCount: 0,
    graphChecks: [
      { label: 'Board layout & card APIs', expectedSymbolSubstrings: ['board', 'cards'], expectedMinConfirmedEdges: 7 },
    ],
    expectedRuntimeBlockedWithoutBaseUrl: true,
    expectedPersistenceClassifications: ['PERSISTENCE_UNVERIFIED'],
    expectedDefaultRepairStatus: 'PLAN_ONLY',
    expectedRepairVerificationStatusWhenUnstarted: 'VERIFICATION_BLOCKED',
  },
  {
    id: 'nexdrive',
    name: 'nexdrive',
    githubRepo: 'DiegoLibonati/nexdrive',
    url: 'https://github.com/DiegoLibonati/nexdrive',
    category: 'File Management',
    license: 'MIT',
    pinnedCommit: 'ff726a4',
    expectedFramework: 'nextjs',
    inspectedFindings: [],
    knownMissedDefectCount: 0,
    graphChecks: [
      { label: 'File manager API routes', expectedSymbolSubstrings: ['filemanager', 'auth'], expectedMinConfirmedEdges: 30 },
    ],
    expectedRuntimeBlockedWithoutBaseUrl: true,
    expectedPersistenceClassifications: ['PERSISTENCE_UNVERIFIED'],
    expectedDefaultRepairStatus: 'PLAN_ONLY',
    expectedRepairVerificationStatusWhenUnstarted: 'VERIFICATION_BLOCKED',
  },
];
