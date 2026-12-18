import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { RuntimeRealityEngine } from '../src/runtime/runtime-engine.js';
import type {
  BackendEvidenceClassification,
  PersistenceEvidenceLevel,
  RuntimeClassification
} from '../src/types/runtime.js';

export interface RuntimeBenchmarkCaseResult {
  id: string;
  title: string;
  passed: boolean;
  expectedClassification: RuntimeClassification;
  actualClassification: RuntimeClassification;
  expectedBackendEvidence?: BackendEvidenceClassification;
  actualBackendEvidence?: string[];
  expectedPersistenceLevel?: PersistenceEvidenceLevel;
  actualPersistenceLevel?: PersistenceEvidenceLevel;
  notes: string;
}

export interface RuntimeBenchmarkReport {
  timestamp: string;
  benchmarkKind: 'phase-3.1-runtime-independent';
  totalCases: number;
  passedCases: number;
  failedCases: number;
  accuracy: number;
  passed: boolean;
  cases: RuntimeBenchmarkCaseResult[];
}

export async function runRuntimeBenchmark(rootDir: string): Promise<RuntimeBenchmarkReport> {
  const fixtureDir = path.join(rootDir, 'fixtures/reality-map-app');
  const serverUrl = pathToFileURL(path.join(fixtureDir, 'server.mjs')).href;
  const serverMod = (await import(serverUrl)) as {
    createRealityMapAppServer: () => import('node:http').Server;
  };

  const server = serverMod.createRealityMapAppServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const tempArtifacts = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-runtime-bench-'));

  const engine = new RuntimeRealityEngine();
  const cases: RuntimeBenchmarkCaseResult[] = [];

  try {
    // Run against live fixture server (Cases 1, 3, 4, 5, 6, 7, 9-destructive-check)
    const liveRun = await engine.verify({
      targetPath: fixtureDir,
      baseUrl,
      artifactsDir: path.join(tempArtifacts, 'live'),
      collectTraces: false,
      collectScreenshots: false,
      testCredentials: {
        email: 'nopretend-test@example.invalid',
        password: 'synthetic-test-password'
      }
    });

    const byFeature = new Map(liveRun.report.results.map((r) => [r.featureId, r]));

    // 1. True backend response
    const authRes = byFeature.get('feature:login-page');
    cases.push({
      id: 'rt-01',
      title: 'True backend response (POST /api/auth/login)',
      passed:
        authRes?.classification === 'RUNTIME_PASS' &&
        authRes.networkEvents.some((e) => e.backendEvidence === 'NON_INTERCEPTED_HTTP'),
      expectedClassification: 'RUNTIME_PASS',
      actualClassification: authRes?.classification ?? 'RUNTIME_UNVERIFIED',
      expectedBackendEvidence: 'NON_INTERCEPTED_HTTP',
      actualBackendEvidence: authRes?.networkEvents.map((e) => e.backendEvidence),
      notes: authRes?.classificationReason ?? 'Missing scenario result'
    });

    // 2. Fixture/Mock-server response
    const mockAuthRes = byFeature.get('feature:mock-auth-page');
    cases.push({
      id: 'rt-02',
      title: 'Mocked API response (/api/auth/mock-login)',
      passed:
        mockAuthRes?.classification === 'RUNTIME_FAIL' &&
        mockAuthRes.networkEvents.some((e) => e.backendEvidence === 'MOCKED_RESPONSE'),
      expectedClassification: 'RUNTIME_FAIL',
      actualClassification: mockAuthRes?.classification ?? 'RUNTIME_UNVERIFIED',
      expectedBackendEvidence: 'MOCKED_RESPONSE',
      actualBackendEvidence: mockAuthRes?.networkEvents.map((e) => e.backendEvidence),
      notes: mockAuthRes?.classificationReason ?? 'Missing scenario result'
    });

    // 3. Service-worker response
    const swRes = byFeature.get('feature:service-worker-page');
    cases.push({
      id: 'rt-03',
      title: 'Service-worker intercepted response (/sw-demo)',
      passed:
        swRes?.classification === 'RUNTIME_FAIL' &&
        swRes.networkEvents.some(
          (e) =>
            e.backendEvidence === 'MOCKED_RESPONSE' &&
            e.interceptionMechanism === 'service-worker' &&
            e.fromServiceWorker
        ),
      expectedClassification: 'RUNTIME_FAIL',
      actualClassification: swRes?.classification ?? 'RUNTIME_UNVERIFIED',
      expectedBackendEvidence: 'MOCKED_RESPONSE',
      actualBackendEvidence: swRes?.networkEvents.map(
        (e) => `${e.backendEvidence}:${e.interceptionMechanism}` as BackendEvidenceClassification
      ),
      notes: swRes?.classificationReason ?? 'Missing scenario result'
    });

    // 4. localStorage-only persistence
    const localNotesRes = byFeature.get('feature:local-notes-page');
    cases.push({
      id: 'rt-04',
      title: 'localStorage-only persistence (/local-notes)',
      passed:
        localNotesRes?.classification === 'RUNTIME_FAIL' &&
        localNotesRes.persistenceResult?.evidenceLevel === 'UI_PERSISTED_AFTER_RELOAD' &&
        localNotesRes.persistenceResult?.browserStorageOnly === true,
      expectedClassification: 'RUNTIME_FAIL',
      actualClassification: localNotesRes?.classification ?? 'RUNTIME_UNVERIFIED',
      expectedPersistenceLevel: 'UI_PERSISTED_AFTER_RELOAD',
      actualPersistenceLevel: localNotesRes?.persistenceResult?.evidenceLevel,
      notes: localNotesRes?.classificationReason ?? 'Missing scenario result'
    });

    // 5. API-backed persistence with independent GET readback
    const profileRes = byFeature.get('feature:profile-update-page');
    cases.push({
      id: 'rt-05',
      title: 'API-backed persistence with readback (/profile)',
      passed:
        profileRes?.classification === 'RUNTIME_PASS' &&
        profileRes.persistenceResult?.evidenceLevel === 'API_READBACK_CONFIRMED',
      expectedClassification: 'RUNTIME_PASS',
      actualClassification: profileRes?.classification ?? 'RUNTIME_UNVERIFIED',
      expectedPersistenceLevel: 'API_READBACK_CONFIRMED',
      actualPersistenceLevel: profileRes?.persistenceResult?.evidenceLevel,
      notes: profileRes?.classificationReason ?? 'Missing scenario result'
    });

    // 6. UI-only file preview
    const uploadPreviewRes = byFeature.get('feature:file-upload-page');
    cases.push({
      id: 'rt-06',
      title: 'UI-only file preview (/upload)',
      passed: uploadPreviewRes?.classification === 'RUNTIME_FAIL',
      expectedClassification: 'RUNTIME_FAIL',
      actualClassification: uploadPreviewRes?.classification ?? 'RUNTIME_UNVERIFIED',
      notes: uploadPreviewRes?.classificationReason ?? 'Missing scenario result'
    });

    // 7. Successful upload with API readback
    const realUploadRes = byFeature.get('feature:real-upload-page');
    cases.push({
      id: 'rt-07',
      title: 'Successful upload with API readback (/upload-real)',
      passed:
        realUploadRes?.classification === 'RUNTIME_PASS' &&
        realUploadRes.persistenceResult?.evidenceLevel === 'API_READBACK_CONFIRMED',
      expectedClassification: 'RUNTIME_PASS',
      actualClassification: realUploadRes?.classification ?? 'RUNTIME_UNVERIFIED',
      expectedPersistenceLevel: 'API_READBACK_CONFIRMED',
      actualPersistenceLevel: realUploadRes?.persistenceResult?.evidenceLevel,
      notes: realUploadRes?.classificationReason ?? 'Missing scenario result'
    });

    // 8. Unknown environment blocks mutation
    const unknownRun = await engine.verify({
      targetPath: fixtureDir,
      featureFilter: 'profile update',
      baseUrl: 'https://198.51.100.10:8080', // TEST-NET-2 IP -> classified as unknown
      artifactsDir: path.join(tempArtifacts, 'unknown'),
      collectTraces: false,
      collectScreenshots: false
    });
    const unknownProfile = unknownRun.report.results[0];
    cases.push({
      id: 'rt-08',
      title: 'Unknown environment blocks mutation operations',
      passed:
        unknownRun.report.preflight.environment === 'unknown' &&
        unknownRun.report.preflight.mutationAllowed === false &&
        unknownProfile?.classification === 'RUNTIME_BLOCKED',
      expectedClassification: 'RUNTIME_BLOCKED',
      actualClassification: unknownProfile?.classification ?? 'RUNTIME_UNVERIFIED',
      notes: unknownProfile?.classificationReason ?? 'Missing scenario result'
    });

    // 9. Production destructive operation blocked
    const prodRun = await engine.verify({
      targetPath: fixtureDir,
      featureFilter: 'checkout',
      baseUrl: 'https://production-app.example.com',
      allowDestructive: true, // Still MUST be blocked in production!
      artifactsDir: path.join(tempArtifacts, 'prod'),
      collectTraces: false,
      collectScreenshots: false
    });
    const prodCheckout = prodRun.report.results[0];
    cases.push({
      id: 'rt-09',
      title: 'Production environment blocks destructive operations even if --allow-destructive',
      passed:
        prodRun.report.preflight.environment === 'production' &&
        prodCheckout?.classification === 'RUNTIME_BLOCKED',
      expectedClassification: 'RUNTIME_BLOCKED',
      actualClassification: prodCheckout?.classification ?? 'RUNTIME_UNVERIFIED',
      notes: prodCheckout?.classificationReason ?? 'Missing scenario result'
    });

    // 10. Local development startup requires explicit approval
    const offlineRun = await engine.verify({
      targetPath: fixtureDir,
      featureFilter: 'profile update',
      baseUrl: 'http://127.0.0.1:59999', // Offline port, allowStart omitted
      artifactsDir: path.join(tempArtifacts, 'offline'),
      collectTraces: false,
      collectScreenshots: false
    });
    const offlineProfile = offlineRun.report.results[0];
    cases.push({
      id: 'rt-10',
      title: 'Local startup blocked when --allow-start is not authorized',
      passed:
        offlineRun.report.preflight.startCommandAuthorized === false &&
        offlineProfile?.classification === 'RUNTIME_BLOCKED',
      expectedClassification: 'RUNTIME_BLOCKED',
      actualClassification: offlineProfile?.classification ?? 'RUNTIME_UNVERIFIED',
      notes: offlineProfile?.classificationReason ?? 'Missing scenario result'
    });
  } finally {
    server.close();
    await fs.rm(tempArtifacts, { recursive: true, force: true });
  }

  const passedCases = cases.filter((c) => c.passed).length;
  const failedCases = cases.length - passedCases;

  return {
    timestamp: new Date().toISOString(),
    benchmarkKind: 'phase-3.1-runtime-independent',
    totalCases: cases.length,
    passedCases,
    failedCases,
    accuracy: cases.length === 0 ? 0 : Number((passedCases / cases.length).toFixed(4)),
    passed: failedCases === 0,
    cases
  };
}

if (
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('runtime-benchmark.ts')
) {
  const rootDir = path.resolve(import.meta.dirname, '..');
  runRuntimeBenchmark(rootDir)
    .then(async (report) => {
      const resultsDir = path.join(rootDir, 'evaluation', 'results');
      await fs.mkdir(resultsDir, { recursive: true });
      const outPath = path.join(resultsDir, 'latest-runtime-eval.json');
      await fs.writeFile(outPath, JSON.stringify(report, null, 2), 'utf8');

      console.log('');
      console.log(`NoPretend Runtime Verification Benchmark (${report.totalCases} scenarios)`);
      console.log(
        `Status: ${report.passed ? 'PASSED' : 'FAILED'} | Passed: ${report.passedCases}/${report.totalCases} (${(report.accuracy * 100).toFixed(1)}%)`
      );
      for (const c of report.cases) {
        console.log(
          `  - [${c.passed ? 'PASS' : 'FAIL'}] ${c.id}: ${c.title} -> ${c.actualClassification}`
        );
      }
      console.log(`Saved to ${outPath}`);
      if (!report.passed) {
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      console.error(`Runtime benchmark failed: ${(err as Error).message}`);
      process.exitCode = 1;
    });
}
