import type { Browser, Locator, Page } from 'playwright';
import type {
  DatabaseReadbackVerifier,
  PersistenceCheckResult,
  RuntimeScenario,
  ScenarioExecutionResult,
  ScenarioStep
} from '../types/runtime.js';
import type { EvidenceCollector } from './evidence-collector.js';
import { NetworkMonitor } from './network-monitor.js';
import { verifyPostActionPersistence } from './persistence-verifier.js';
import { classifyScenarioOutcome } from './runtime-classifier.js';

const SYNTHETIC_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export interface BrowserRunContext {
  baseUrl: string;
  timeoutMs: number;
  testEmail?: string;
  testPassword?: string;
  collectTraces: boolean;
  collectScreenshots: boolean;
  allowIntentionalMocks?: boolean;
  databaseReadbackVerifier?: DatabaseReadbackVerifier;
  evidenceCollector: EvidenceCollector;
}

export class PlaywrightBrowserRunner {
  private browser?: Browser;

  async launch(): Promise<void> {
    const pw = await import('playwright');
    this.browser = await pw.chromium.launch({ headless: true });
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = undefined;
    }
  }

  async runScenario(
    scenario: RuntimeScenario,
    ctx: BrowserRunContext
  ): Promise<ScenarioExecutionResult> {
    if (!this.browser) {
      throw new Error('Playwright browser is not launched.');
    }

    const startedAt = new Date().toISOString();
    const startMs = performance.now();

    const context = await this.browser.newContext();
    if (ctx.collectTraces) {
      await context.tracing.start({ screenshots: true, snapshots: true });
    }

    const page = await context.newPage();
    page.setDefaultTimeout(ctx.timeoutMs);

    const networkMonitor = new NetworkMonitor();
    networkMonitor.attach(page);

    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });

    const stepsExecuted: string[] = [];
    const assertionsChecked: Array<{ assertion: string; passed: boolean; detail: string }> = [];
    const screenshotPaths: string[] = [];
    let persistenceResult: PersistenceCheckResult | undefined;
    let executionError: string | undefined;
    let tracePath: string | undefined;
    let networkLogPath: string | undefined;
    let networkEvents: ReturnType<NetworkMonitor['getEvents']> = [];

    try {
      let navigationStatus: number | null = null;

      for (const step of scenario.userActions) {
        if (step.action === 'navigate') {
          const targetUrl = new URL(step.value ?? scenario.routePath, ctx.baseUrl).toString();
          const response = await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
          await page.waitForLoadState('networkidle').catch(() => undefined);
          navigationStatus = response?.status() ?? null;
          stepsExecuted.push(step.description);
        } else if (step.action === 'fill') {
          const resolvedValue = interpolateTestValue(step.value ?? '', ctx);
          const locator = resolveStableLocator(page, step.selectorHint);
          await locator.waitFor({ state: 'visible', timeout: ctx.timeoutMs });
          await locator.fill(resolvedValue);
          stepsExecuted.push(step.description);
        } else if (step.action === 'click') {
          const locator = resolveStableLocator(page, step.selectorHint);
          await locator.waitFor({ state: 'visible', timeout: ctx.timeoutMs });
          await locator.click();
          await page.waitForLoadState('networkidle').catch(() => undefined);
          await page.waitForTimeout(200);
          stepsExecuted.push(step.description);
        } else if (step.action === 'uploadFile') {
          const locator = resolveStableLocator(page, step.selectorHint);
          await locator.waitFor({ state: 'attached', timeout: ctx.timeoutMs });
          await locator.setInputFiles({
            name: step.value ?? 'synthetic-avatar.png',
            mimeType: 'image/png',
            buffer: Buffer.from(SYNTHETIC_PNG_BASE64, 'base64')
          });
          await page.waitForLoadState('networkidle').catch(() => undefined);
          await page.waitForTimeout(200);
          stepsExecuted.push(step.description);
        } else if (step.action === 'reload') {
          const beforeEvents = networkMonitor.getEvents();
          const beforeCount = beforeEvents.length;
          persistenceResult = await verifyPostActionPersistence({
            page,
            scenario,
            baseUrl: ctx.baseUrl,
            observedEventsBeforeReload: beforeEvents,
            getPostReloadEvents: () => networkMonitor.getEvents().slice(beforeCount),
            databaseReadbackVerifier: ctx.databaseReadbackVerifier
          });
          stepsExecuted.push(step.description);
        } else if (step.action === 'wait') {
          await page.waitForTimeout(300);
          stepsExecuted.push(step.description);
        }
      }

      if (ctx.collectScreenshots) {
        const shotPath = ctx.evidenceCollector.getScreenshotPath(scenario.id);
        await page.screenshot({ path: shotPath, fullPage: true });
        screenshotPaths.push(shotPath);
      }

      assertionsChecked.push({
        assertion: 'Page loaded cleanly with HTTP < 400',
        passed: navigationStatus !== null && navigationStatus < 400,
        detail: `Navigation HTTP status: ${navigationStatus ?? 'none'}`
      });

      assertionsChecked.push({
        assertion: 'No uncaught console/page errors during interaction',
        passed: consoleErrors.length === 0,
        detail:
          consoleErrors.length === 0
            ? '0 console/page errors observed'
            : `${consoleErrors.length} error(s): ${consoleErrors[0]}`
      });

      if (persistenceResult) {
        const persistenceOk =
          persistenceResult.persisted === true && !persistenceResult.browserStorageOnly;
        assertionsChecked.push({
          assertion: 'Submitted state persisted beyond browser-local storage',
          passed: persistenceOk,
          detail: `${persistenceResult.evidenceLevel}: ${persistenceResult.notes}`
        });
      }
    } catch (err) {
      executionError = (err as Error).message;
      if (ctx.collectScreenshots) {
        try {
          const errShot = ctx.evidenceCollector.getScreenshotPath(scenario.id, 'error');
          await page.screenshot({ path: errShot, fullPage: true });
          screenshotPaths.push(errShot);
        } catch {
          // Ignore screenshot failure after browser error
        }
      }
    } finally {
      networkMonitor.detach();
      networkEvents = networkMonitor.getEvents();

      if (ctx.collectTraces) {
        try {
          const candidateTrace = ctx.evidenceCollector.getTracePath(scenario.id);
          await context.tracing.stop({ path: candidateTrace });
          tracePath = candidateTrace;
        } catch {
          tracePath = undefined;
        }
      }

      try {
        networkLogPath = await ctx.evidenceCollector.writeScenarioNetworkLog(
          scenario.id,
          networkEvents
        );
      } catch {
        networkLogPath = undefined;
      }

      await context.close();
    }

    const finishedAt = new Date().toISOString();
    const durationMs = Math.max(0, Math.round(performance.now() - startMs));
    const { classification, reason } = classifyScenarioOutcome({
      scenario,
      assertions: assertionsChecked,
      networkEvents,
      persistenceResult,
      consoleErrors,
      executionError,
      allowIntentionalMocks: ctx.allowIntentionalMocks
    });

    const rawResult: ScenarioExecutionResult = {
      scenarioId: scenario.id,
      featureId: scenario.featureId,
      featureName: scenario.featureName,
      title: scenario.title,
      type: scenario.type,
      classification,
      classificationReason: reason,
      stepsExecuted,
      assertionsChecked,
      expectedResult: scenario.expectedOutcome,
      actualResult: reason,
      networkEvents,
      persistenceResult,
      consoleErrors,
      screenshotPaths,
      tracePath,
      traceSanitized: false,
      networkLogPath,
      startedAt,
      finishedAt,
      durationMs
    };

    return ctx.evidenceCollector.sanitizeResult(rawResult);
  }
}

function resolveStableLocator(
  page: Page,
  hint: ScenarioStep['selectorHint']
): Locator {
  if (!hint) {
    return page.locator('body');
  }

  if (hint.testId) {
    return page.getByTestId(hint.testId).first();
  }

  if (hint.role === 'button' && hint.text) {
    return page.getByRole('button', { name: hint.text }).first();
  }

  if (hint.label) {
    return page.getByLabel(hint.label).first();
  }

  if (hint.placeholder) {
    return page.getByPlaceholder(hint.placeholder).first();
  }

  if (hint.name) {
    return page.locator(`[name="${hint.name}"]`).first();
  }

  if (hint.inputType === 'textarea') {
    return page.locator('textarea').first();
  }

  if (hint.inputType) {
    return page.locator(`input[type="${hint.inputType}"]`).first();
  }

  return page.locator('input').first();
}

function interpolateTestValue(raw: string, ctx: BrowserRunContext): string {
  if (raw === '{{TEST_EMAIL}}') {
    return ctx.testEmail ?? 'nopretend-test@example.invalid';
  }
  if (raw === '{{TEST_PASSWORD}}') {
    return ctx.testPassword ?? 'synthetic-test-password';
  }
  return raw;
}
