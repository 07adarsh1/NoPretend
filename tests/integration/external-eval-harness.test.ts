import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTERNAL_REPOSITORIES, type ExternalRepoGroundTruth } from '../../evaluation/external/ground-truth.js';
import {
  evaluateExternalRepositories,
  formatExternalEvaluationMarkdown,
} from '../../evaluation/external/runner.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

describe('External repository evaluation harness', () => {
  it('defines five MIT-licensed external repositories covering all required categories', () => {
    expect(EXTERNAL_REPOSITORIES).toHaveLength(5);

    const categories = new Set(EXTERNAL_REPOSITORIES.map((r) => r.category));
    expect(categories).toEqual(
      new Set([
        'SaaS Dashboard',
        'E-commerce',
        'AI Chatbot',
        'Project Management',
        'File Management',
      ]),
    );

    for (const repo of EXTERNAL_REPOSITORIES) {
      expect(repo.license).toBe('MIT');
      expect(repo.pinnedCommit.length).toBeGreaterThanOrEqual(7);
      expect(repo.expectedDefaultRepairStatus).toBe('PLAN_ONLY');
    }
  });

  it('computes precision, graph accuracy, runtime/persistence accuracy, repair outcome, and timing cleanly', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-ext-harness-'));
    try {
      const targetFixture = path.join(tmpDir, 'mock-saas');
      await fs.cp(path.join(REPO_ROOT, 'fixtures', 'reality-map-app'), targetFixture, {
        recursive: true,
      });

      const miniSpec: ExternalRepoGroundTruth = {
        id: 'mock-saas',
        name: 'mock-saas',
        githubRepo: 'local/mock-saas',
        url: 'https://example.invalid/mock-saas',
        category: 'SaaS Dashboard',
        license: 'MIT',
        pinnedCommit: 'local00',
        expectedFramework: 'node-http',
        inspectedFindings: [
          {
            ruleId: 'NP-MOCK-004',
            filePath: 'src/app/api/auth/mock-login/route.ts',
            line: 5,
            verdict: 'TP',
            rationale: 'Mock auth endpoint.',
          },
          {
            ruleId: 'NP-MOCK-001',
            filePath: 'src/app/mock-login/page.tsx',
            line: 2,
            verdict: 'TP',
            rationale: 'Mock import.',
          },
          {
            ruleId: 'NP-HARD-001',
            filePath: 'src/components/analytics/RevenueAnalytics.tsx',
            line: 3,
            verdict: 'TP',
            rationale: 'Hardcoded dashboard metrics.',
          },
          {
            ruleId: 'NP-HARD-004',
            filePath: 'src/components/analytics/RevenueAnalytics.tsx',
            line: 8,
            verdict: 'TP',
            rationale: 'Hardcoded chart data.',
          },
          {
            ruleId: 'NP-SIM-003',
            filePath: 'src/components/checkout/CheckoutPanel.tsx',
            line: 10,
            verdict: 'TP',
            rationale: 'Fake checkout.',
          },
          {
            ruleId: 'NP-STATE-002',
            filePath: 'src/components/profile/BrokenProfileForm.tsx',
            line: 9,
            verdict: 'TP',
            rationale: 'Client-only profile draft.',
          },
          {
            ruleId: 'NP-STATE-003',
            filePath: 'src/components/upload/AvatarUploadPanel.tsx',
            line: 9,
            verdict: 'TP',
            rationale: 'Client-only upload preview.',
          },
        ],
        knownMissedDefectCount: 0,
        graphChecks: [
          {
            label: 'Checkout and analytics features',
            expectedSymbolSubstrings: ['checkout', 'analytics'],
            expectedMinConfirmedEdges: 10,
          },
        ],
        expectedRuntimeBlockedWithoutBaseUrl: true,
        expectedPersistenceClassifications: ['PERSISTENCE_UNVERIFIED'],
        expectedDefaultRepairStatus: 'PLAN_ONLY',
        expectedRepairVerificationStatusWhenUnstarted: 'VERIFICATION_BLOCKED',
      };

      const summary = await evaluateExternalRepositories({
        reposRoot: tmpDir,
        writeReports: false,
        repositories: [miniSpec],
      });

      expect(summary.benchmarkSeparation).toBe('external-only-separate-from-synthetic');
      expect(summary.repositoriesEvaluated).toBe(1);
      expect(summary.allAssertionsPassed).toBe(true);
      expect(summary.aggregateMetrics.overallPrecision).toBe(1);
      expect(summary.aggregateMetrics.featureGraphRelationshipAccuracy).toBe(1);
      expect(summary.aggregateMetrics.runtimeClassificationAccuracy).toBe(1);
      expect(summary.aggregateMetrics.persistenceClassificationAccuracy).toBe(1);
      expect(summary.aggregateMetrics.repairOutcomeAccuracy).toBe(1);

      const md = formatExternalEvaluationMarkdown(summary);
      expect(md).toContain('# NoPretend External Repository Evaluation Report');
      expect(md).toContain('external-only-separate-from-synthetic');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
