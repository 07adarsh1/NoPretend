import type { ResolvedScanConfig, Severity } from '../types/index.js';

export const DEFAULT_EXCLUDES: string[] = [
  '**/node_modules/**',
  '**/dist/**',
  '**/build/**',
  '**/coverage/**',
  '**/.next/**',
  '**/.nuxt/**',
  '**/.svelte-kit/**',
  '**/.turbo/**',
  '**/.git/**',
  '**/out/**',
  '**/*.d.ts',
  '**/*.min.js',
  '**/*.min.mjs',
  '**/*.bundle.js',
  '**/__generated__/**',
  '**/*.generated.*',
  '**/*.gen.*'
];

export const DEFAULT_INCLUDES: string[] = [
  '**/*.ts',
  '**/*.tsx',
  '**/*.js',
  '**/*.jsx',
  '**/*.mjs',
  '**/*.cjs',
  '**/*.json'
];

export const DEFAULT_TEST_PATHS: string[] = [
  '**/*.test.*',
  '**/*.spec.*',
  '**/__tests__/**',
  '**/__mocks__/**',
  '**/__fixtures__/**',
  '**/fixtures/**',
  '**/test/**',
  '**/tests/**',
  '**/test-utils/**',
  '**/testing/**',
  '**/e2e/**',
  '**/cypress/**',
  '**/playwright/**',
  '**/*.stories.*',
  '**/*.story.*',
  '**/stories/**',
  '**/vitest.setup.*',
  '**/jest.setup.*'
];

export const DEFAULT_DEMO_PATHS: string[] = [
  '**/demo/**',
  '**/demos/**',
  '**/example/**',
  '**/examples/**',
  '**/preview/**',
  '**/previews/**',
  '**/sandbox/**',
  '**/playground/**',
  '**/seed/**',
  '**/seeds/**',
  '**/storybook/**',
  '**/.storybook/**'
];

export const DEFAULT_CONFIG_PATHS: string[] = [
  '**/config/**',
  '**/constants/**',
  '**/theme/**',
  '**/themes/**',
  '**/styles/**',
  '**/i18n/**',
  '**/locales/**',
  '**/translations/**',
  '**/tailwind.config.*',
  '**/next.config.*',
  '**/vite.config.*',
  '**/vitest.config.*',
  '**/tsconfig.json',
  '**/package.json',
  '**/package-lock.json',
  '**/eslint.config.*'
];

export const DEFAULT_SCAN_CONFIG: ResolvedScanConfig = {
  exclude: DEFAULT_EXCLUDES,
  include: DEFAULT_INCLUDES,
  testPaths: DEFAULT_TEST_PATHS,
  demoPaths: DEFAULT_DEMO_PATHS,
  configPaths: DEFAULT_CONFIG_PATHS,
  disabledRules: [],
  minSeverity: 'low',
  maxFindingsPerRulePerFile: 5,
  includeDemoFiles: false,
  includeTestFiles: false
};

export const SEVERITY_RANK: Record<Severity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4
};
