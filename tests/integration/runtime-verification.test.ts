import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { runRuntimeBenchmark } from '../../evaluation/runtime-benchmark.js';
import {
  RuntimeReportSchema,
  RuntimeRealityEngine,
  redactSecretsDeep,
  redactSensitiveString
} from '../../src/index.js';
import { validateBaseUrl } from '../../src/runtime/environment-preflight.js';
import { NetworkMonitor, sanitizeHeaders, sanitizeUrl } from '../../src/runtime/network-monitor.js';

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(import.meta.dirname, '../..');
const REALITY_MAP_FIXTURE = path.join(ROOT_DIR, 'fixtures/reality-map-app');

describe('Phase 3 & 3.1: Runtime Trust, Evidence & Safety Hardening', () => {
  it('supports dry-run planning without launching a browser and detects destructive operations', async () => {
    const engine = new RuntimeRealityEngine();
    const { report, writtenReports } = await engine.verify({
      targetPath: REALITY_MAP_FIXTURE,
      dryRun: true
    });

    expect(writtenReports).toBeUndefined();
    expect(report.dryRun).toBe(true);
    expect(report.schemaVersion).toBe('1.1.0');
    expect(report.artifactSecurity.tracesSanitized).toBe(false);
    expect(report.artifactSecurity.localOnlyStorage).toBe(true);
    expect(report.proposedPlan.length).toBeGreaterThanOrEqual(7);
    expect(report.results.every((r) => r.classification === 'RUNTIME_SKIPPED')).toBe(true);
    expect(
      report.proposedPlan.some((s) => s.featureId === 'feature:checkout-page' && s.isDestructive)
    ).toBe(true);
  });

  it('validates base URLs, blocks SSRF/internal/unauthorized loopback targets, and restricts unknown/production environments', async () => {
    // Scheme & SSRF checks
    expect(validateBaseUrl('file:///etc/passwd', {}).valid).toBe(false);
    expect(validateBaseUrl('http://169.254.169.254/latest/meta-data/', { allowInternalNetwork: true }).valid).toBe(false);
    expect(validateBaseUrl('http://10.0.0.5:8080', {}).valid).toBe(false);
    expect(validateBaseUrl('http://192.168.1.50:3000', {}).valid).toBe(false);
    // Inferred loopback without explicit --base-url or --allow-local is blocked
    expect(validateBaseUrl('http://127.0.0.1:3000', {}).valid).toBe(false);
    expect(validateBaseUrl('http://127.0.0.1:3000', { allowLocalNetwork: true }).valid).toBe(true);

    // Production blocks execution and never loads env credentials automatically
    const prevEmail = process.env.NOPRETEND_TEST_EMAIL;
    const prevPwd = process.env.NOPRETEND_TEST_PASSWORD;
    process.env.NOPRETEND_TEST_EMAIL = 'leak@prod.example.com';
    process.env.NOPRETEND_TEST_PASSWORD = 'prod-env-password-123';

    const engine = new RuntimeRealityEngine();
    const tempArtifacts = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-prod-block-'));
    try {
      const { report } = await engine.verify({
        targetPath: REALITY_MAP_FIXTURE,
        baseUrl: 'https://production-app.example.com',
        artifactsDir: tempArtifacts,
        collectTraces: false,
        collectScreenshots: false
      });

      expect(report.preflight.environment).toBe('production');
      expect(report.preflight.mutationAllowed).toBe(false);
      expect(report.preflight.testCredentialsProvided).toBe(false);
      expect(report.preflight.canExecuteBrowserTests).toBe(false);
      expect(report.results.every((r) => r.classification === 'RUNTIME_BLOCKED')).toBe(true);
    } finally {
      if (prevEmail === undefined) delete process.env.NOPRETEND_TEST_EMAIL;
      else process.env.NOPRETEND_TEST_EMAIL = prevEmail;
      if (prevPwd === undefined) delete process.env.NOPRETEND_TEST_PASSWORD;
      else process.env.NOPRETEND_TEST_PASSWORD = prevPwd;
      await fs.rm(tempArtifacts, { recursive: true, force: true });
    }
  });

  it('redacts sensitive headers, tokens, passwords, and query parameters', () => {
    const cleanHeaders = sanitizeHeaders({
      authorization: 'Bearer super-secret-jwt',
      cookie: 'session=abc',
      'set-cookie': 'sid=xyz',
      'content-type': 'application/json',
      'x-nopretend-mock': 'true'
    });
    expect(cleanHeaders.authorization).toBeUndefined();
    expect(cleanHeaders.cookie).toBeUndefined();
    expect(cleanHeaders['set-cookie']).toBeUndefined();
    expect(cleanHeaders['content-type']).toBe('application/json');

    expect(sanitizeUrl('http://127.0.0.1:4173/auth?token=secret123&tab=profile')).toBe(
      'http://127.0.0.1:4173/auth?token=%5BREDACTED%5D&tab=profile'
    );

    const redacted = redactSecretsDeep(
      {
        password: 'my-test-password',
        note: 'Header Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123'
      },
      ['my-test-password']
    );
    expect(redacted.password).toBe('[REDACTED]');
    expect(redacted.note).not.toContain('eyJ');
    expect(redactSensitiveString('secret is my-test-password', ['my-test-password'])).toBe(
      'secret is [REDACTED]'
    );
  });

  it('detects Playwright route interception and supports configurable trace/screenshot disabling and DB readback hooks', async () => {
    const pw = await import('playwright');
    const serverMod = (await import(path.join(REALITY_MAP_FIXTURE, 'server.mjs'))) as {
      createRealityMapAppServer: () => import('node:http').Server;
    };

    const server = serverMod.createRealityMapAppServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const tempArtifacts = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-p31-e2e-'));

    try {
      // 1. Direct Playwright page.route interception detection in NetworkMonitor
      const browser = await pw.chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        const monitor = new NetworkMonitor();
        monitor.attach(page);
        await page.route('**/api/profile', async (route) => {
          monitor.markInterceptedUrl(route.request().url());
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            headers: { 'x-playwright-intercepted': 'true' },
            body: JSON.stringify({ profile: { name: 'Intercepted', bio: 'Intercepted' } })
          });
        });
        await page.goto(`${baseUrl}/profile`, { waitUntil: 'networkidle' });
        const events = monitor.getEvents();
        const intercepted = events.find((e) => e.url.includes('/api/profile'));
        expect(intercepted).toBeDefined();
        expect(intercepted!.backendEvidence).toBe('MOCKED_RESPONSE');
        expect(intercepted!.interceptionMechanism).toBe('playwright-route');
      } finally {
        await browser.close();
      }

      // 2. Configurable trace/screenshot disabling + DATABASE_READBACK_CONFIRMED hook + allowIntentionalMocks
      const engine = new RuntimeRealityEngine();
      const { report, writtenReports } = await engine.verify({
        targetPath: REALITY_MAP_FIXTURE,
        baseUrl,
        artifactsDir: tempArtifacts,
        collectTraces: false,
        collectScreenshots: false,
        allowIntentionalMocks: true,
        testCredentials: {
          email: 'nopretend-test@example.invalid',
          password: 'synthetic-test-password'
        },
        databaseReadbackVerifier: async ({ scenario }) =>
          scenario.featureId === 'feature:profile-update-page'
      });

      expect(RuntimeReportSchema.safeParse(report).success).toBe(true);
      expect(report.artifactSecurity.tracesEnabled).toBe(false);
      expect(report.artifactSecurity.screenshotsEnabled).toBe(false);
      expect(report.artifactSecurity.tracesSanitized).toBe(false);

      const profileRes = report.results.find((r) => r.featureId === 'feature:profile-update-page');
      expect(profileRes?.classification).toBe('RUNTIME_PASS');
      expect(profileRes?.persistenceResult?.evidenceLevel).toBe('DATABASE_READBACK_CONFIRMED');
      expect(profileRes?.screenshotPaths).toHaveLength(0);
      expect(profileRes?.tracePath).toBeUndefined();

      // Intentional mock mode marks mocked endpoints as RUNTIME_UNVERIFIED instead of assuming invalid
      const swRes = report.results.find((r) => r.featureId === 'feature:service-worker-page');
      expect(swRes?.classification).toBe('RUNTIME_UNVERIFIED');

      // Verify runtime-report CLI works with updated schema
      const cliEntry = path.join(ROOT_DIR, 'dist/cli/index.js');
      const { stdout: rtOut } = await execFileAsync(process.execPath, [
        cliEntry,
        'runtime-report',
        tempArtifacts
      ]);
      expect(rtOut).toContain('Artifact Security & Trace Disclosure');
      expect(rtOut).toContain('DATABASE_READBACK_CONFIRMED');
      expect(writtenReports?.jsonPath).toBeTruthy();
    } finally {
      server.close();
      await fs.rm(tempArtifacts, { recursive: true, force: true });
    }
  }, 30_000);

  it('passes all 10 independent Phase 3.1 runtime benchmark cases', async () => {
    const benchmark = await runRuntimeBenchmark(ROOT_DIR);
    expect(benchmark.totalCases).toBe(10);
    expect(benchmark.failedCases).toBe(0);
    expect(benchmark.passed).toBe(true);
  }, 45_000);

  it('supports authorized startCommandArgs with shell disabled and fails gracefully when browser binaries are absent', async () => {
    // 1. Authorized local server startup using explicit executable + args array (shell: false)
    const tempArtifacts = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-autostart-'));
    try {
      const engine = new RuntimeRealityEngine();
      const { report } = await engine.verify({
        targetPath: REALITY_MAP_FIXTURE,
        featureFilter: 'dashboard analytics',
        baseUrl: 'http://127.0.0.1:4173',
        allowStart: true,
        startCommandArgs: {
          command: 'node',
          args: ['server.mjs']
        },
        collectTraces: false,
        collectScreenshots: false,
        artifactsDir: tempArtifacts
      });

      expect(report.preflight.startCommandAuthorized).toBe(true);
      expect(report.results[0]?.classification).toBe('RUNTIME_UNVERIFIED');
    } finally {
      await fs.rm(tempArtifacts, { recursive: true, force: true });
    }

    // 2. Missing Playwright browser binary fails gracefully while static scanning continues working
    const emptyBrowsersDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-nobrowser-'));
    const childEnv = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: emptyBrowsersDir };
    try {
      const cliEntry = path.join(ROOT_DIR, 'dist/cli/index.js');
      const { stdout: verifyOut } = await execFileAsync(
        process.execPath,
        [cliEntry, 'verify', REALITY_MAP_FIXTURE, '--base-url', 'http://127.0.0.1:4173', '--artifacts-dir', emptyBrowsersDir],
        { env: childEnv }
      );
      expect(verifyOut).toContain('Playwright Chromium binary was not found');
      expect(verifyOut).toContain('npx playwright install chromium');

      // Static scan must still succeed cleanly with zero dependency on browser binaries
      const { stdout: scanOut } = await execFileAsync(
        process.execPath,
        [cliEntry, 'scan', REALITY_MAP_FIXTURE, '--format', 'json'],
        { env: childEnv }
      );
      const parsedScan = JSON.parse(scanOut) as { summary: { totalFindings: number } };
      expect(parsedScan.summary.totalFindings).toBeGreaterThan(0);
    } finally {
      await fs.rm(emptyBrowsersDir, { recursive: true, force: true });
    }
  }, 30_000);
});
