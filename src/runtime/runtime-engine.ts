import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { FeatureRealityEngine } from '../graph/engine.js';
import { formatRuntimeMarkdownReport } from '../reporters/runtime-markdown-reporter.js';
import { TOOL_VERSION } from '../scanner/engine.js';
import type {
  RuntimeClassification,
  RuntimeReport,
  RuntimeScenario,
  RuntimeVerifyOptions,
  ScenarioExecutionResult
} from '../types/runtime.js';
import { PlaywrightBrowserRunner } from './browser-runner.js';
import { runEnvironmentPreflight } from './environment-preflight.js';
import { EvidenceCollector } from './evidence-collector.js';
import { planRuntimeScenarios } from './scenario-planner.js';

export class RuntimeRealityEngine {
  private readonly featureEngine: FeatureRealityEngine;

  constructor(featureEngine?: FeatureRealityEngine) {
    this.featureEngine = featureEngine ?? new FeatureRealityEngine();
  }

  async verify(options: RuntimeVerifyOptions): Promise<{
    report: RuntimeReport;
    writtenReports?: { jsonPath: string; mdPath: string };
  }> {
    const startMs = performance.now();
    const resolvedTarget = path.resolve(options.targetPath);
    const artifactsDir = options.artifactsDir ?? path.join(process.cwd(), 'artifacts', 'runtime');
    const collectTraces = options.collectTraces ?? true;
    const collectScreenshots = options.collectScreenshots ?? true;

    // 1. Build Phase 2 Feature Reality Map as scenario planning context
    const featureMap = await this.featureEngine.analyze({ targetPath: resolvedTarget });

    // 2. Plan scenarios from pages, forms, handlers, routes, and findings
    const proposedPlan = await planRuntimeScenarios(
      resolvedTarget,
      featureMap,
      options.featureFilter
    );

    // 3. Safety preflight (never launches browser or executes arbitrary scripts)
    const preflight = await runEnvironmentPreflight(options, featureMap, proposedPlan);

    // Never load env credentials in production
    const testEmail =
      preflight.environment === 'production'
        ? options.testCredentials?.email
        : (options.testCredentials?.email ?? process.env.NOPRETEND_TEST_EMAIL);
    const testPassword =
      preflight.environment === 'production'
        ? options.testCredentials?.password
        : (options.testCredentials?.password ?? process.env.NOPRETEND_TEST_PASSWORD);

    const collector = new EvidenceCollector(
      artifactsDir,
      [testPassword ?? ''].filter(Boolean)
    );

    const results: ScenarioExecutionResult[] = [];
    const nowIso = new Date().toISOString();

    // 4. Dry-run mode: return planned scenarios without launching browser or starting app
    if (options.dryRun) {
      for (const scen of proposedPlan) {
        results.push(
          buildNonExecutedResult(
            scen,
            'RUNTIME_SKIPPED',
            'Dry-run mode: scenario proposed for developer review without browser execution.',
            nowIso
          )
        );
      }
      const report = assembleReport(
        resolvedTarget,
        true,
        collectScreenshots,
        collectTraces,
        preflight,
        proposedPlan,
        results,
        startMs
      );
      return { report };
    }

    // 5. Check global preflight execution blockers (Playwright missing, production env, invalid/unauthorized baseUrl)
    if (!preflight.canExecuteBrowserTests || !preflight.baseUrl || !preflight.baseUrlValid) {
      const blockReason =
        preflight.blockReasons.join(' ') ||
        'Preflight blocked live browser execution.';
      for (const scen of proposedPlan) {
        results.push(
          buildNonExecutedResult(scen, 'RUNTIME_BLOCKED', blockReason, nowIso)
        );
      }
      const report = assembleReport(
        resolvedTarget,
        false,
        collectScreenshots,
        collectTraces,
        preflight,
        proposedPlan,
        results,
        startMs
      );
      const writtenReports = await collector.writeReports(
        report,
        formatRuntimeMarkdownReport(report)
      );
      return { report, writtenReports };
    }

    // 6. Optionally start local server ONLY if explicitly authorized (`allowStart: true`) and unreachable
    let managedServer: ChildProcess | undefined;
    try {
      const reachableBefore = await isBaseUrlReachable(preflight.baseUrl);
      if (!reachableBefore) {
        if (
          options.allowStart &&
          (options.startCommandArgs || preflight.startCommand) &&
          preflight.environment === 'local'
        ) {
          managedServer = startAuthorizedLocalServer(
            options.startCommandArgs ?? preflight.startCommand!,
            resolvedTarget
          );
          const ready = await waitForServerReady(preflight.baseUrl, 10_000);
          if (!ready) {
            for (const scen of proposedPlan) {
              results.push(
                buildNonExecutedResult(
                  scen,
                  'RUNTIME_BLOCKED',
                  `Authorized local server failed to respond at ${preflight.baseUrl}.`,
                  nowIso
                )
              );
            }
            const report = assembleReport(
              resolvedTarget,
              false,
              collectScreenshots,
              collectTraces,
              preflight,
              proposedPlan,
              results,
              startMs
            );
            const writtenReports = await collector.writeReports(
              report,
              formatRuntimeMarkdownReport(report)
            );
            return { report, writtenReports };
          }
        } else {
          const msg = `Target base URL ${preflight.baseUrl} is not reachable and local application startup is not authorized (--allow-start).`;
          preflight.blockReasons.push(msg);
          for (const scen of proposedPlan) {
            results.push(buildNonExecutedResult(scen, 'RUNTIME_BLOCKED', msg, nowIso));
          }
          const report = assembleReport(
            resolvedTarget,
            false,
            collectScreenshots,
            collectTraces,
            preflight,
            proposedPlan,
            results,
            startMs
          );
          const writtenReports = await collector.writeReports(
            report,
            formatRuntimeMarkdownReport(report)
          );
          return { report, writtenReports };
        }
      }

      // 7. Execute authorized scenarios via Playwright
      const runner = new PlaywrightBrowserRunner();
      await runner.launch();
      try {
        for (const scen of proposedPlan) {
          // Unknown environments restrict all mutation scenarios by default
          if (scen.isMutation && !preflight.mutationAllowed) {
            results.push(
              buildNonExecutedResult(
                scen,
                'RUNTIME_BLOCKED',
                `Mutation scenario blocked: environment "${preflight.environment}" restricts state-changing operations by default.`,
                new Date().toISOString()
              )
            );
            continue;
          }

          if (
            scen.isDestructive &&
            (!options.allowDestructive || preflight.environment === 'production')
          ) {
            results.push(
              buildNonExecutedResult(
                scen,
                'RUNTIME_BLOCKED',
                scen.destructiveReason ??
                  'Destructive/payment/email operation blocked by safety preflight.',
                new Date().toISOString()
              )
            );
            continue;
          }

          if (scen.type === 'AUTHENTICATION' && !preflight.testCredentialsProvided) {
            results.push(
              buildNonExecutedResult(
                scen,
                'RUNTIME_BLOCKED',
                'Authentication scenario blocked: synthetic test credentials were not provided.',
                new Date().toISOString()
              )
            );
            continue;
          }

          const execResult = await runner.runScenario(scen, {
            baseUrl: preflight.baseUrl,
            timeoutMs: options.timeoutMs ?? 8000,
            testEmail,
            testPassword,
            collectTraces,
            collectScreenshots,
            allowIntentionalMocks: options.allowIntentionalMocks,
            databaseReadbackVerifier: options.databaseReadbackVerifier,
            evidenceCollector: collector
          });
          results.push(execResult);
        }
      } finally {
        await runner.close();
      }
    } finally {
      if (managedServer && !managedServer.killed) {
        managedServer.kill();
      }
    }

    const report = assembleReport(
      resolvedTarget,
      false,
      collectScreenshots,
      collectTraces,
      preflight,
      proposedPlan,
      results,
      startMs
    );
    const writtenReports = await collector.writeReports(
      report,
      formatRuntimeMarkdownReport(report)
    );

    return { report, writtenReports };
  }
}

function buildNonExecutedResult(
  scen: RuntimeScenario,
  classification: RuntimeClassification,
  reason: string,
  timestamp: string
): ScenarioExecutionResult {
  return {
    scenarioId: scen.id,
    featureId: scen.featureId,
    featureName: scen.featureName,
    title: scen.title,
    type: scen.type,
    classification,
    classificationReason: reason,
    stepsExecuted: [],
    assertionsChecked: [],
    expectedResult: scen.expectedOutcome,
    actualResult: reason,
    networkEvents: [],
    consoleErrors: [],
    screenshotPaths: [],
    traceSanitized: false,
    startedAt: timestamp,
    finishedAt: timestamp,
    durationMs: 0
  };
}

function assembleReport(
  targetPath: string,
  dryRun: boolean,
  screenshotsEnabled: boolean,
  tracesEnabled: boolean,
  preflight: RuntimeReport['preflight'],
  proposedPlan: RuntimeScenario[],
  results: ScenarioExecutionResult[],
  startMs: number
): RuntimeReport {
  const byClassification: Record<RuntimeClassification, number> = {
    RUNTIME_PASS: 0,
    RUNTIME_FAIL: 0,
    RUNTIME_BLOCKED: 0,
    RUNTIME_UNVERIFIED: 0,
    RUNTIME_SKIPPED: 0
  };

  for (const r of results) {
    byClassification[r.classification] += 1;
  }

  return {
    schemaVersion: '1.1.0',
    tool: {
      name: 'nopretend',
      version: TOOL_VERSION,
      phase: 'phase-3.1-runtime'
    },
    targetPath,
    timestamp: new Date().toISOString(),
    dryRun,
    artifactSecurity: {
      localOnlyStorage: true,
      screenshotsEnabled,
      tracesEnabled,
      tracesSanitized: false,
      traceDisclosure:
        'Binary Playwright .zip trace files are NOT sanitized and may contain DOM snapshots, storage state, headers, or credentials. Disable trace collection with --no-traces when inspecting sensitive applications.',
      redactedReportFields: [
        'networkEvents[].nonSensitiveHeaders (Authorization, Cookie, Set-Cookie, x-api-key stripped)',
        'networkEvents[].url (sensitive query parameters redacted)',
        'report.json & report.md string fields (Bearer, JWT, API keys, password/token/secret fields redacted)'
      ]
    },
    preflight,
    proposedPlan,
    results,
    summary: {
      totalScenarios: proposedPlan.length,
      byClassification,
      durationMs: Math.round(performance.now() - startMs)
    },
    limitations: [
      'NON_INTERCEPTED_HTTP indicates no browser route/MSW/service-worker interception was detected; it never proves a production backend processed the request unless independently verified.',
      'UI_PERSISTED_AFTER_RELOAD (including localStorage/sessionStorage) does not establish database persistence. DATABASE_READBACK_CONFIRMED requires explicit database-level verification.',
      'Binary Playwright .zip traces are not sanitized and may retain sensitive state; artifacts are stored locally only and never uploaded.',
      'Unknown environments restrict mutation tests by default, and production environments block all mutation and destructive tests.',
      'Runtime benchmark results are tracked separately from the Phase 1 synthetic static-analysis benchmark.'
    ]
  };
}

async function isBaseUrlReachable(baseUrl: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(baseUrl, { signal: controller.signal });
    clearTimeout(timer);
    return res.status < 500;
  } catch {
    return false;
  }
}

async function waitForServerReady(baseUrl: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isBaseUrlReachable(baseUrl)) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function startAuthorizedLocalServer(
  commandOrSpec: string | { command: string; args: string[] },
  cwd: string
): ChildProcess {
  if (typeof commandOrSpec === 'object') {
    const resolvedCmd =
      commandOrSpec.command === 'node' ? process.execPath : commandOrSpec.command;
    return spawn(resolvedCmd, commandOrSpec.args, {
      cwd,
      shell: false,
      stdio: 'ignore'
    });
  }

  const parts = commandOrSpec.trim().split(/\s+/);
  if (parts[0] === 'node') {
    return spawn(process.execPath, parts.slice(1), {
      cwd,
      shell: false,
      stdio: 'ignore'
    });
  }
  if (parts[0] === 'npm' && process.env.npm_execpath) {
    return spawn(process.execPath, [process.env.npm_execpath, ...parts.slice(1)], {
      cwd,
      shell: false,
      stdio: 'ignore'
    });
  }
  return spawn(parts[0]!, parts.slice(1), {
    cwd,
    shell: false,
    stdio: 'ignore'
  });
}
