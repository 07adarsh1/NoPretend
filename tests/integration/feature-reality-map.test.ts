import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  FeatureGraphIRSchema,
  FeatureRealityEngine,
  FeatureRealityMapResultSchema,
  GRAPH_SCHEMA_VERSION,
  formatGraphJsonReport,
  formatRealityMapMarkdown
} from '../../src/index.js';

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(import.meta.dirname, '../..');
const REALITY_MAP_FIXTURE = path.join(ROOT_DIR, 'fixtures/reality-map-app');
const SUSPICIOUS_FIXTURE = path.join(ROOT_DIR, 'fixtures/suspicious-app');

describe('Phase 2: Feature Reality Map Engine & Graph IR', () => {
  it('discovers all 5 realistic features and maps full-stack chains, findings, and evidence classifications', async () => {
    const engine = new FeatureRealityEngine();
    const result = await engine.analyze({ targetPath: REALITY_MAP_FIXTURE });

    expect(result.errors).toHaveLength(0);
    expect(result.schemaVersion).toBe(GRAPH_SCHEMA_VERSION);

    // Schema validation
    const parsedResult = FeatureRealityMapResultSchema.safeParse(result);
    expect(parsedResult.success).toBe(true);
    expect(FeatureGraphIRSchema.safeParse(result.graph).success).toBe(true);

    // Five+ expected features discovered without fragmenting every component
    expect(result.features.length).toBeGreaterThanOrEqual(5);

    // Check Authentication (correctly implemented full chain)
    const loginFeature = result.features.find((f) => f.slug === 'login-page');
    expect(loginFeature).toBeDefined();
    expect(loginFeature!.relatedPages.map((p) => p.symbolName)).toContain('LoginPage');
    expect(loginFeature!.forms).toHaveLength(1);
    expect(loginFeature!.handlers.map((h) => h.symbolName)).toEqual(['handleLogin']);
    expect(loginFeature!.apiClients.map((c) => c.symbolName)).toContain('loginClient');
    expect(loginFeature!.apiRoutes.map((r) => r.symbolName)).toContain('POST /api/auth/login');
    expect(loginFeature!.services.map((s) => s.symbolName)).toContain('authenticateUser');
    expect(loginFeature!.databaseOperations.map((d) => d.symbolName)).toContain(
      'db.users.findUnique'
    );
    expect(loginFeature!.databaseModels.map((m) => m.symbolName)).toContain('users');
    expect(loginFeature!.missingEvidence).toHaveLength(0);
    expect(loginFeature!.findings).toHaveLength(0);
    expect(loginFeature!.confirmedRelationships.length).toBeGreaterThanOrEqual(8);
    expect(loginFeature!.runtimeUnverifiedRelationships.length).toBeGreaterThanOrEqual(1);

    // Check Profile Update (correctly implemented full chain + write operation)
    const profileFeature = result.features.find((f) => f.slug === 'profile-update-page');
    expect(profileFeature).toBeDefined();
    expect(profileFeature!.apiRoutes.map((r) => r.symbolName)).toContain('PATCH /api/profile');
    expect(profileFeature!.databaseOperations.map((d) => d.symbolName)).toContain(
      'db.profiles.update'
    );
    expect(profileFeature!.missingEvidence).toHaveLength(0);
    expect(profileFeature!.findings).toHaveLength(0);

    // Check File Upload (partially implemented / client-only)
    const uploadFeature = result.features.find((f) => f.slug === 'file-upload-page');
    expect(uploadFeature).toBeDefined();
    expect(uploadFeature!.missingEvidence.length).toBeGreaterThanOrEqual(1);
    expect(uploadFeature!.findings.some((f) => f.ruleId === 'NP-STATE-003')).toBe(true);

    // Check Checkout (deliberately suspicious simulated payment)
    const checkoutFeature = result.features.find((f) => f.slug === 'checkout-page');
    expect(checkoutFeature).toBeDefined();
    expect(checkoutFeature!.missingEvidence.length).toBeGreaterThanOrEqual(1);
    expect(checkoutFeature!.findings.some((f) => f.ruleId === 'NP-SIM-003')).toBe(true);

    // Check Dashboard Analytics (deliberately suspicious hardcoded metrics & chart data)
    const analyticsFeature = result.features.find((f) => f.slug === 'dashboard-analytics-page');
    expect(analyticsFeature).toBeDefined();
    expect(analyticsFeature!.dataSources.length).toBeGreaterThanOrEqual(2);
    expect(analyticsFeature!.missingEvidence.length).toBeGreaterThanOrEqual(1);
    expect(analyticsFeature!.findings.map((f) => f.ruleId)).toEqual(
      expect.arrayContaining(['NP-HARD-001', 'NP-HARD-004'])
    );
  });

  it('aggregates existing detector findings without duplicating any finding across features', async () => {
    const engine = new FeatureRealityEngine();
    const result = await engine.analyze({ targetPath: SUSPICIOUS_FIXTURE });

    const aggregatedFindings = result.features.flatMap((f) => f.findings);
    const totalAccounted = aggregatedFindings.length + result.unassignedFindings.length;
    expect(totalAccounted).toBe(result.summary.totalFindings);

    // Verify no duplicate (ruleId, filePath, line) across features
    const keys = aggregatedFindings.map((f) => `${f.ruleId}::${f.filePath}::${f.line}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('produces deterministic, stable node and edge IDs across repeated scans', async () => {
    const engine = new FeatureRealityEngine();
    const run1 = await engine.analyze({ targetPath: REALITY_MAP_FIXTURE });
    const run2 = await engine.analyze({ targetPath: REALITY_MAP_FIXTURE });

    expect(run1.graph.nodes.map((n) => n.id)).toEqual(run2.graph.nodes.map((n) => n.id));
    expect(run1.graph.edges.map((e) => e.id)).toEqual(run2.graph.edges.map((e) => e.id));
    expect(run1.features.map((f) => f.id)).toEqual(run2.features.map((f) => f.id));
  });

  it('prevents circular relationship expansion and respects configurable traversal limits', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-cycle-'));
    try {
      await fs.mkdir(path.join(tempDir, 'src/services'), { recursive: true });
      await fs.writeFile(
        path.join(tempDir, 'src/services/cycleService.ts'),
        `
        export function alpha() { return beta(); }
        export function beta() { return alpha(); }
        `,
        'utf8'
      );

      const engine = new FeatureRealityEngine();
      const result = await engine.analyze({
        targetPath: tempDir,
        limits: { maxNodes: 50, maxEdges: 50, maxDepth: 4 }
      });

      expect(result.errors).toHaveLength(0);
      // Should terminate cleanly without duplicate edges
      const edgeIds = result.graph.edges.map((e) => e.id);
      expect(new Set(edgeIds).size).toBe(edgeIds.length);

      // Verify maxNodes truncation works
      const capped = await engine.analyze({
        targetPath: REALITY_MAP_FIXTURE,
        limits: { maxNodes: 4 }
      });
      expect(capped.graph.truncated).toBe(true);
      expect(capped.graph.nodes.length).toBeLessThanOrEqual(4);
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('generates Markdown reality map reports without trust scores and supports CLI commands', async () => {
    const engine = new FeatureRealityEngine();
    const result = await engine.analyze({ targetPath: REALITY_MAP_FIXTURE });
    const md = formatRealityMapMarkdown(result);

    expect(md).toContain('# NoPretend Feature Reality Map Report');
    expect(md).toContain('Confirmed Relationships (`CONFIRMED_STATIC`)');
    expect(md).toContain('Missing Evidence (`MISSING_EVIDENCE`)');
    expect(md).toContain('Runtime Verification Requirements (`RUNTIME_UNVERIFIED`)');
    expect(md).toContain('does **not** assign arbitrary trust scores');
    expect(md).not.toMatch(/trust score:\s*\d+|overall score:\s*\d+|\d+%\s*ready/i);

    const jsonText = formatGraphJsonReport(result, true);
    const parsedGraph = JSON.parse(jsonText) as { schemaVersion: string; graph: unknown };
    expect(parsedGraph.schemaVersion).toBe(GRAPH_SCHEMA_VERSION);
    expect(FeatureGraphIRSchema.safeParse(parsedGraph.graph).success).toBe(true);

    // Exercise built CLI commands: map, explain, graph, report
    const cliEntry = path.join(ROOT_DIR, 'dist/cli/index.js');

    const { stdout: graphStdout } = await execFileAsync(process.execPath, [
      cliEntry,
      'graph',
      REALITY_MAP_FIXTURE,
      '--format',
      'json'
    ]);
    const cliGraph = JSON.parse(graphStdout) as { schemaVersion: string };
    expect(cliGraph.schemaVersion).toBe(GRAPH_SCHEMA_VERSION);

    const { stdout: explainStdout } = await execFileAsync(process.execPath, [
      cliEntry,
      'explain',
      REALITY_MAP_FIXTURE,
      '--feature',
      'profile update'
    ]);
    expect(explainStdout).toContain('Profile Update Page');
    expect(explainStdout).toContain('PATCH /api/profile');

    const { stdout: reportStdout } = await execFileAsync(process.execPath, [
      cliEntry,
      'report',
      REALITY_MAP_FIXTURE,
      '--mode',
      'reality-map'
    ]);
    expect(reportStdout).toContain('# NoPretend Feature Reality Map Report');
  });
});
