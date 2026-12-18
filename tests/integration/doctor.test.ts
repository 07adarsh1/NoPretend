import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { DoctorEngine } from '../../src/doctor/doctor-engine.js';
import { formatDoctorMarkdown, formatDoctorTerminal } from '../../src/reporters/doctor-reporter.js';

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const FIXTURE_PATH = path.join(REPO_ROOT, 'fixtures', 'reality-map-app');
const DIST_CLI = path.join(REPO_ROOT, 'dist', 'cli', 'index.js');

describe('DoctorEngine and nopretend doctor CLI', () => {
  it('diagnoses features, blocked scenarios, and PLAN_ONLY repairs non-destructively', async () => {
    const engine = new DoctorEngine();
    const report = await engine.diagnose({ targetPath: FIXTURE_PATH });

    expect(report.schemaVersion).toBe('1.0.0');
    expect(report.mode).toBe('default-non-destructive');
    expect(report.staticSummary.totalFindings).toBeGreaterThanOrEqual(7);
    expect(report.featureMapSummary.totalFeatures).toBeGreaterThanOrEqual(5);
    expect(report.repairSummary.defaultBehavior).toBe('PLAN_ONLY');
    expect(report.repairSummary.totalProposals).toBeGreaterThanOrEqual(5);
    expect(report.runtimePreflight).not.toBeNull();
    expect(report.scenarios.length).toBeGreaterThan(0);

    // Must explicitly surface blocked/unverified scenarios rather than hiding them
    for (const scenario of report.scenarios) {
      expect(['BLOCKED', 'UNVERIFIED_PLAN_ONLY']).toContain(scenario.status);
      expect(scenario.reason.length).toBeGreaterThan(0);
    }

    // Checkout payment scenario remains blocked by default in unknown environment
    const checkout = report.features.find((f) => f.featureId.includes('checkout'));
    expect(checkout).toBeDefined();
    expect(checkout!.findings.length).toBeGreaterThan(0);
    expect(checkout!.scenarios.some((s) => s.status === 'BLOCKED')).toBe(true);
    expect(checkout!.repairProposal?.approvalStatus).toBe('PLAN_ONLY');

    const terminal = formatDoctorTerminal(report);
    expect(terminal).toContain('NoPretend Doctor');
    expect(terminal).toContain('[SCENARIO BLOCKED]');
    expect(terminal).toContain('[REPAIR PLAN_ONLY]');
  });

  it('supports static-only, no-runtime, and dry-run modes with base-url', async () => {
    const engine = new DoctorEngine();

    const staticOnly = await engine.diagnose({ targetPath: FIXTURE_PATH, staticOnly: true });
    expect(staticOnly.mode).toBe('static-only');
    expect(staticOnly.runtimePreflight).toBeNull();
    expect(staticOnly.scenarios).toHaveLength(0);
    expect(staticOnly.features.length).toBeGreaterThan(0);

    const noRuntime = await engine.diagnose({ targetPath: FIXTURE_PATH, noRuntime: true });
    expect(noRuntime.mode).toBe('no-runtime');
    expect(noRuntime.runtimePreflight).toBeNull();
    expect(noRuntime.scenarios).toHaveLength(0);
    expect(noRuntime.repairSummary.totalProposals).toBeGreaterThan(0);

    const dryRun = await engine.diagnose({
      targetPath: FIXTURE_PATH,
      dryRun: true,
      baseUrl: 'http://127.0.0.1:3100',
    });
    expect(dryRun.mode).toBe('dry-run');
    expect(dryRun.runtimePreflight?.environment).toBe('local');
    expect(dryRun.scenarios.some((s) => s.status === 'UNVERIFIED_PLAN_ONLY')).toBe(true);
    expect(dryRun.scenarios.some((s) => s.status === 'BLOCKED')).toBe(true);

    const markdown = formatDoctorMarkdown(dryRun);
    expect(markdown).toContain('# NoPretend Doctor Diagnostic Report');
    expect(markdown).toContain('## 2. Findings & Scenarios Grouped by Feature');
    expect(markdown).toContain('## 3. Limitations');
  });

  it('executes built CLI doctor with --format json and --format markdown --output', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-doctor-test-'));
    try {
      const jsonOut = path.join(tmpDir, 'doctor.json');
      const mdOut = path.join(tmpDir, 'doctor.md');

      const { stdout: jsonStdout } = await execFileAsync(
        process.execPath,
        [DIST_CLI, 'doctor', FIXTURE_PATH, '--no-runtime', '--format', 'json', '--output', jsonOut],
        { cwd: REPO_ROOT },
      );
      const parsedJson = JSON.parse(await fs.readFile(jsonOut, 'utf8'));
      expect(parsedJson.mode).toBe('no-runtime');
      expect(parsedJson.repairSummary.defaultBehavior).toBe('PLAN_ONLY');
      expect(jsonStdout).toContain('Doctor report written to');

      const { stdout: jsonStdoutDirect } = await execFileAsync(
        process.execPath,
        [DIST_CLI, 'doctor', FIXTURE_PATH, '--static-only', '--format', 'json'],
        { cwd: REPO_ROOT },
      );
      expect(JSON.parse(jsonStdoutDirect).schemaVersion).toBe('1.0.0');

      await execFileAsync(
        process.execPath,
        [DIST_CLI, 'doctor', FIXTURE_PATH, '--dry-run', '--format', 'markdown', '--output', mdOut],
        { cwd: REPO_ROOT },
      );
      const mdText = await fs.readFile(mdOut, 'utf8');
      expect(mdText).toContain('# NoPretend Doctor Diagnostic Report');
      expect(mdText).toContain('BLOCKED');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
