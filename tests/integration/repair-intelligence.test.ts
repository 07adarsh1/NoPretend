import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  RepairApprovalManager,
  RepairExecutor,
  RepairPlanBundleSchema,
  RepairPlanner,
  RuntimeRealityEngine,
  createIsolatedWorkspace
} from '../../src/index.js';

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(import.meta.dirname, '../..');
const REALITY_MAP_FIXTURE = path.join(ROOT_DIR, 'fixtures/reality-map-app');

describe('Phase 4: AI Repair Intelligence, Isolation & Verification', () => {
  it('plans deduplicated repairs across all 5 problem classes and distinguishes HYPOTHESIS vs CORROBORATED_STATIC_AND_RUNTIME', async () => {
    const planner = new RepairPlanner();

    // 1. Static-only plan -> HYPOTHESIS & PLAN_ONLY
    const staticPlan = await planner.createPlan({ targetPath: REALITY_MAP_FIXTURE });
    expect(RepairPlanBundleSchema.safeParse(staticPlan).success).toBe(true);
    expect(staticPlan.defaultBehavior).toBe('PLAN_ONLY');

    // Correct grouping: Dashboard Analytics has NP-HARD-001 + NP-HARD-004 + MISSING_EVIDENCE -> 1 repair task!
    const analyticsProposal = staticPlan.proposals.find(
      (p) => p.affectedFeature.slug === 'dashboard-analytics-page'
    );
    expect(analyticsProposal).toBeDefined();
    expect(analyticsProposal!.relatedFindingIds.length).toBe(2);
    expect(analyticsProposal!.rootCause.status).toBe('HYPOTHESIS');
    expect(analyticsProposal!.approvalStatus).toBe('PLAN_ONLY');

    // Verify no duplicate feature repair IDs
    const repairIds = staticPlan.proposals.map((p) => p.repairId);
    expect(new Set(repairIds).size).toBe(repairIds.length);

    // Check all 5 problem classes are represented
    const slugs = new Set(staticPlan.proposals.map((p) => p.affectedFeature.slug));
    expect(slugs.has('dashboard-analytics-page')).toBe(true);
    expect(slugs.has('profile-draft-page')).toBe(true);
    expect(slugs.has('mock-auth-page')).toBe(true);
    expect(slugs.has('file-upload-page')).toBe(true);
    expect(slugs.has('checkout-page')).toBe(true);

    // Sensitive domain flags detected for checkout & auth
    const checkoutProposal = staticPlan.proposals.find(
      (p) => p.affectedFeature.slug === 'checkout-page'
    );
    expect(checkoutProposal?.sensitiveDomains).toContain('PAYMENT_INTEGRATION');
    const mockAuthProposal = staticPlan.proposals.find(
      (p) => p.affectedFeature.slug === 'mock-auth-page'
    );
    expect(mockAuthProposal?.sensitiveDomains).toContain('AUTH_MODIFICATION');
    expect(mockAuthProposal?.sensitiveDomains).toContain('SECURITY_SENSITIVE');

    // 2. Plan corroborated by Phase 3 runtime failure -> CORROBORATED_STATIC_AND_RUNTIME
    const runtimeReportMock = {
      schemaVersion: '1.1.0' as const,
      tool: { name: 'nopretend' as const, version: '0.1.0', phase: 'phase-3.1-runtime' as const },
      targetPath: REALITY_MAP_FIXTURE,
      timestamp: new Date().toISOString(),
      dryRun: false,
      artifactSecurity: {
        localOnlyStorage: true,
        screenshotsEnabled: false,
        tracesEnabled: false,
        tracesSanitized: false as const,
        traceDisclosure: 'none',
        redactedReportFields: []
      },
      preflight: {
        targetPath: REALITY_MAP_FIXTURE,
        framework: 'node-http' as const,
        startCommandAuthorized: false,
        baseUrlValid: true,
        environment: 'local' as const,
        playwrightAvailable: true,
        browserAvailable: true,
        testCredentialsProvided: false,
        externalIntegrationsDetected: [],
        destructiveScenariosDetected: [],
        canExecuteBrowserTests: true,
        mutationAllowed: true,
        blockReasons: [],
        warnings: []
      },
      proposedPlan: [],
      results: [
        {
          scenarioId: 'scen:file-upload-page:file-upload',
          featureId: 'feature:file-upload-page',
          featureName: 'File Upload Page',
          title: 'File upload check',
          type: 'FILE_UPLOAD' as const,
          classification: 'RUNTIME_FAIL' as const,
          classificationReason: 'No upload HTTP request observed.',
          stepsExecuted: [],
          assertionsChecked: [],
          expectedResult: 'Upload',
          actualResult: 'File selection produced no NON_INTERCEPTED_HTTP upload request.',
          networkEvents: [],
          consoleErrors: [],
          screenshotPaths: [],
          traceSanitized: false,
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          durationMs: 10
        }
      ],
      summary: {
        totalScenarios: 1,
        byClassification: {
          RUNTIME_PASS: 0,
          RUNTIME_FAIL: 1,
          RUNTIME_BLOCKED: 0,
          RUNTIME_UNVERIFIED: 0,
          RUNTIME_SKIPPED: 0
        },
        durationMs: 10
      },
      limitations: []
    };

    const corroboratedPlan = await planner.createPlan({
      targetPath: REALITY_MAP_FIXTURE,
      featureFilter: 'file upload',
      runtimeReport: runtimeReportMock
    });
    expect(corroboratedPlan.proposals[0]?.rootCause.status).toBe('CORROBORATED_STATIC_AND_RUNTIME');
  });

  it('enforces approval states, sensitive-domain confirmations, rejection, and cancellation', async () => {
    const tempArtifacts = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-approval-'));
    try {
      const planner = new RepairPlanner();
      const plan = await planner.createPlan({ targetPath: REALITY_MAP_FIXTURE });
      const checkoutProposal = plan.proposals.find((p) => p.affectedFeature.slug === 'checkout-page')!;
      const analyticsProposal = plan.proposals.find(
        (p) => p.affectedFeature.slug === 'dashboard-analytics-page'
      )!;

      const approvalMgr = new RepairApprovalManager(tempArtifacts);
      const executor = new RepairExecutor();

      // 1. PLAN_ONLY cannot execute
      const blockedPlanOnly = await executor.execute({
        targetPath: REALITY_MAP_FIXTURE,
        proposal: analyticsProposal,
        approvalManager: approvalMgr,
        edits: [{ filePath: 'src/components/analytics/RevenueAnalytics.tsx', content: '// test' }]
      });
      expect(blockedPlanOnly.applied).toBe(false);
      expect(blockedPlanOnly.approvalStatus).toBe('APPROVAL_REQUIRED');

      // 2. Sensitive domain (checkout PAYMENT_INTEGRATION) approved WITHOUT confirming sensitive domain -> blocked!
      await approvalMgr.approve(checkoutProposal.repairId, { confirmedSensitiveDomains: [] });
      const blockedSensitive = await executor.execute({
        targetPath: REALITY_MAP_FIXTURE,
        proposal: checkoutProposal,
        approvalManager: approvalMgr,
        edits: [{ filePath: 'src/components/checkout/CheckoutPanel.tsx', content: '// test' }]
      });
      expect(blockedSensitive.applied).toBe(false);
      expect(blockedSensitive.error).toContain('PAYMENT_INTEGRATION');

      // 3. Rejection & cancellation block execution and subsequent approval
      await approvalMgr.reject(analyticsProposal.repairId, 'Will fix manually');
      const rejectedExec = await executor.execute({
        targetPath: REALITY_MAP_FIXTURE,
        proposal: analyticsProposal,
        approvalManager: approvalMgr,
        edits: [{ filePath: 'src/components/analytics/RevenueAnalytics.tsx', content: '// test' }]
      });
      expect(rejectedExec.applied).toBe(false);
      expect(rejectedExec.approvalStatus).toBe('REJECTED');
      await expect(approvalMgr.approve(analyticsProposal.repairId)).rejects.toThrow();

      await approvalMgr.cancel('repair:file-upload-page', 'Deferred');
      expect(approvalMgr.getRecord('repair:file-upload-page').status).toBe('CANCELLED');
    } finally {
      await fs.rm(tempArtifacts, { recursive: true, force: true });
    }
  });

  it('protects uncommitted Git user modifications, isolates repairs via git worktree, and handles rollback on failure', async () => {
    const tempRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-git-iso-'));
    const tempArtifacts = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-git-art-'));

    try {
      await fs.mkdir(path.join(tempRepo, 'src/components'), { recursive: true });
      await fs.writeFile(
        path.join(tempRepo, 'src/components/Analytics.tsx'),
        `const stats = [\n  { label: 'Total Revenue', value: '$50,000', change: '+10%' },\n  { label: 'Active Users', value: '1,200', change: '+5%' }\n];\nexport function Analytics() { return <div>{stats.map(s => <span key={s.label}>{s.value}</span>)}</div>; }\n`,
        'utf8'
      );
      await fs.writeFile(path.join(tempRepo, 'notes.txt'), 'original committed note\n', 'utf8');

      await execFileAsync('git', ['init'], { cwd: tempRepo });
      await execFileAsync('git', ['config', 'user.email', 'test@example.invalid'], { cwd: tempRepo });
      await execFileAsync('git', ['config', 'user.name', 'NoPretend Test'], { cwd: tempRepo });
      await execFileAsync('git', ['add', '.'], { cwd: tempRepo });
      await execFileAsync('git', ['commit', '-m', 'Initial commit'], { cwd: tempRepo });

      // Introduce uncommitted user modification
      await fs.writeFile(path.join(tempRepo, 'notes.txt'), 'user uncommitted work\n', 'utf8');

      // 1. Isolation must refuse dirty working tree unless disposable copy allowed
      await expect(createIsolatedWorkspace(tempRepo, 'repair:analytics')).rejects.toThrow(
        /uncommitted changes/i
      );

      // Commit user change so Git worktree isolation can run cleanly
      await execFileAsync('git', ['add', 'notes.txt'], { cwd: tempRepo });
      await execFileAsync('git', ['commit', '-m', 'Save user notes'], { cwd: tempRepo });

      const planner = new RepairPlanner();
      const plan = await planner.createPlan({ targetPath: tempRepo });
      const proposal = plan.proposals[0]!;

      const approvalMgr = new RepairApprovalManager(tempArtifacts);
      await approvalMgr.approve(proposal.repairId);
      const executor = new RepairExecutor();

      // 2. Path traversal edit fails & rolls back safely without touching original repo
      const failedExec = await executor.execute({
        targetPath: tempRepo,
        proposal,
        approvalManager: approvalMgr,
        edits: [{ filePath: '../outside-escape.ts', content: 'malicious' }]
      });
      expect(failedExec.applied).toBe(false);
      expect(failedExec.rolledBack).toBe(true);

      // 3. Valid approved edit in Git worktree isolates changes and preserves original repo untouched
      const originalBefore = await fs.readFile(
        path.join(tempRepo, 'src/components/Analytics.tsx'),
        'utf8'
      );

      const isolatedExec = await executor.execute({
        targetPath: tempRepo,
        proposal,
        approvalManager: approvalMgr,
        edits: [
          {
            filePath: 'src/components/Analytics.tsx',
            content: `import { useEffect, useState } from 'react';\nexport function Analytics() {\n  const [stats, setStats] = useState<{ label: string; value: string }[]>([]);\n  useEffect(() => { fetch('/api/analytics').then(r => r.json()).then(setStats); }, []);\n  return <div>{stats.map(s => <span key={s.label}>{s.value}</span>)}</div>;\n}\n`
          }
        ]
      });

      expect(isolatedExec.applied).toBe(true);
      expect(isolatedExec.isolationKind).toBe('git-worktree');
      expect(isolatedExec.verification?.filesChanged).toEqual(['src/components/Analytics.tsx']);
      // Disappearance of static finding alone MUST yield PARTIALLY_RESOLVED (never RESOLVED without runtime confirmation!)
      expect(isolatedExec.verification?.status).toBe('PARTIALLY_RESOLVED');
      expect(isolatedExec.verification?.resolvedFindingIds.length).toBeGreaterThan(0);

      // Original repository file remains completely untouched
      const originalAfter = await fs.readFile(
        path.join(tempRepo, 'src/components/Analytics.tsx'),
        'utf8'
      );
      expect(originalAfter).toBe(originalBefore);
    } finally {
      await fs.rm(tempRepo, { recursive: true, force: true });
      await fs.rm(tempArtifacts, { recursive: true, force: true });
    }
  }, 30_000);

  it('detects regressions (new static findings or failing tests), blocked verification, and full RESOLVED runtime verification', async () => {
    const tempRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-verify-repair-'));
    const tempArtifacts = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-verify-art-'));

    try {
      // Create a small runnable app with a client-only Profile form that we repair to hit a real API!
      await fs.mkdir(path.join(tempRepo, 'src/app/profile'), { recursive: true });
      await fs.mkdir(path.join(tempRepo, 'src/app/api/profile'), { recursive: true });
      await fs.writeFile(path.join(tempRepo, 'package.json'), '{"name":"repair-demo","private":true}', 'utf8');
      await fs.writeFile(
        path.join(tempRepo, 'src/app/api/profile/route.ts'),
        `declare const db: any;\nexport async function PATCH(req: Request) { const body = await req.json(); return Response.json({ profile: await db.profiles.update({ data: body }) }); }\n`,
        'utf8'
      );
      await fs.writeFile(
        path.join(tempRepo, 'src/app/profile/page.tsx'),
        `import { useState } from 'react';\nexport default function ProfilePage() {\n  const [profile, setProfile] = useState({ bio: 'Init' });\n  const handleSaveProfile = (e: any) => { e.preventDefault(); setProfile({ bio: 'Saved' }); };\n  return <form onSubmit={handleSaveProfile}><input aria-label="Bio" /><button type="submit">Save</button><p>{profile.bio}</p></form>;\n}\n`,
        'utf8'
      );

      const planner = new RepairPlanner();
      const plan = await planner.createPlan({ targetPath: tempRepo });
      const profileProposal = plan.proposals.find((p) => p.affectedFeature.slug === 'profile-page')!;
      expect(profileProposal).toBeDefined();

      const approvalMgr = new RepairApprovalManager(tempArtifacts);
      await approvalMgr.approve(profileProposal.repairId);
      const executor = new RepairExecutor();

      // 1. Regression introduced: repair introduces a console.log placeholder (NP-ACT-002)
      const regressedExec = await executor.execute({
        targetPath: tempRepo,
        proposal: profileProposal,
        approvalManager: approvalMgr,
        edits: [
          {
            filePath: 'src/app/profile/page.tsx',
            content: `export default function ProfilePage() {\n  const handleSaveProfile = (e: any) => { e.preventDefault(); console.log('stub'); };\n  return <form onSubmit={handleSaveProfile}><button type="submit">Save</button></form>;\n}\n`
          }
        ]
      });
      expect(regressedExec.verification?.status).toBe('REGRESSION_INTRODUCED');
      expect(regressedExec.verification?.newlyIntroducedFindings.length).toBeGreaterThan(0);

      // 2. Regression introduced via failing test verifier
      const testFailedExec = await executor.execute({
        targetPath: tempRepo,
        proposal: profileProposal,
        approvalManager: approvalMgr,
        edits: [
          {
            filePath: 'src/app/profile/page.tsx',
            content: `export default function ProfilePage() {\n  const handleSaveProfile = async (e: any) => { e.preventDefault(); await fetch('/api/profile', { method: 'PATCH' }); };\n  return <form onSubmit={handleSaveProfile}><button type="submit">Save</button></form>;\n}\n`
          }
        ],
        testVerifier: async () => false
      });
      expect(testFailedExec.verification?.status).toBe('REGRESSION_INTRODUCED');

      // 3. Verification blocked when runtime verification targets production/blocked environment
      const blockedVerifyExec = await executor.execute({
        targetPath: tempRepo,
        proposal: profileProposal,
        approvalManager: approvalMgr,
        edits: [
          {
            filePath: 'src/app/profile/page.tsx',
            content: `export default function ProfilePage() {\n  const handleSaveProfile = async (e: any) => { e.preventDefault(); await fetch('/api/profile', { method: 'PATCH' }); };\n  return <form onSubmit={handleSaveProfile}><button type="submit">Save</button></form>;\n}\n`
          }
        ],
        runtimeVerifyOptions: {
          baseUrl: 'https://production-app.example.com',
          collectTraces: false,
          collectScreenshots: false,
          artifactsDir: path.join(tempArtifacts, 'rt-blocked')
        }
      });
      expect(blockedVerifyExec.verification?.status).toBe('VERIFICATION_BLOCKED');

      // 4. Full RESOLVED when static, graph, tests, AND live Playwright runtime verification pass!
      const serverMod = (await import(path.join(REALITY_MAP_FIXTURE, 'server.mjs'))) as {
        createRealityMapAppServer: () => import('node:http').Server;
      };
      const server = serverMod.createRealityMapAppServer();
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address() as AddressInfo;

      try {
        const resolvedExec = await executor.execute({
          targetPath: tempRepo,
          proposal: profileProposal,
          approvalManager: approvalMgr,
          edits: [
            {
              filePath: 'src/app/profile/page.tsx',
              content: `export default function ProfilePage() {\n  const handleSaveProfile = async (e: any) => { e.preventDefault(); await fetch('/api/profile', { method: 'PATCH', body: JSON.stringify({ bio: 'ok' }) }); };\n  return <form onSubmit={handleSaveProfile}><input aria-label="Name" /><textarea aria-label="Bio" /><button type="submit">Update Profile</button></form>;\n}\n`
            }
          ],
          testVerifier: async () => true,
          runtimeVerifyOptions: {
            baseUrl: `http://127.0.0.1:${addr.port}`,
            collectTraces: false,
            collectScreenshots: false,
            artifactsDir: path.join(tempArtifacts, 'rt-pass')
          }
        });

        expect(resolvedExec.verification?.status).toBe('RESOLVED');
        expect(resolvedExec.verification?.after.runtimeClassification).toBe('RUNTIME_PASS');
      } finally {
        server.close();
      }
    } finally {
      await fs.rm(tempRepo, { recursive: true, force: true });
      await fs.rm(tempArtifacts, { recursive: true, force: true });
    }
  }, 30_000);

  it('supports repair CLI commands (--plan, --feature --plan, and repair-report) without modifying code', async () => {
    const cliEntry = path.join(ROOT_DIR, 'dist/cli/index.js');
    const tempArtifacts = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-repair-cli-'));

    try {
      const { stdout: planOut } = await execFileAsync(process.execPath, [
        cliEntry,
        'repair',
        REALITY_MAP_FIXTURE,
        '--feature',
        'dashboard',
        '--plan',
        '--artifacts-dir',
        tempArtifacts
      ]);
      expect(planOut).toContain('PLAN_ONLY');
      expect(planOut).toContain('repair:dashboard-analytics-page');

      const { stdout: reportOut } = await execFileAsync(process.execPath, [
        cliEntry,
        'repair-report',
        tempArtifacts
      ]);
      expect(reportOut).toContain('# NoPretend Repair Plan Report');
      expect(reportOut).toContain('repair:dashboard-analytics-page');
    } finally {
      await fs.rm(tempArtifacts, { recursive: true, force: true });
    }
  });
});
