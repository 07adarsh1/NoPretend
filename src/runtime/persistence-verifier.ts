import type { Page } from 'playwright';
import type {
  DatabaseReadbackVerifier,
  PersistenceCheckResult,
  PersistenceEvidenceLevel,
  RuntimeScenario,
  SanitizedNetworkEvent
} from '../types/runtime.js';

export interface PersistenceVerificationContext {
  page: Page;
  scenario: RuntimeScenario;
  baseUrl: string;
  observedEventsBeforeReload: SanitizedNetworkEvent[];
  getPostReloadEvents: () => SanitizedNetworkEvent[];
  databaseReadbackVerifier?: DatabaseReadbackVerifier;
}

export async function verifyPostActionPersistence(
  ctx: PersistenceVerificationContext
): Promise<PersistenceCheckResult> {
  const { page, scenario, baseUrl, databaseReadbackVerifier } = ctx;
  const submittedValue = scenario.metadata?.verifyPersistenceValue;

  try {
    let preReloadPresent = false;
    if (submittedValue) {
      preReloadPresent = await pageContainsValue(page, submittedValue);
    }

    // 1. Reload and navigate away + return to verify state durability
    const targetUrl = new URL(scenario.routePath, baseUrl).toString();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => undefined);

    if (scenario.routePath !== '/') {
      const rootUrl = new URL('/', baseUrl).toString();
      await page.goto(rootUrl, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle').catch(() => undefined);
    }

    // 2. FILE_UPLOAD persistence check
    if (scenario.type === 'FILE_UPLOAD') {
      const imgSrcs = await page.evaluate(() => {
        const imgs = [...document.querySelectorAll('img')];
        return imgs.map((img) => img.getAttribute('src') ?? '').filter(Boolean);
      });

      const hasBlobPreviewOnly = imgSrcs.some((src) => src.startsWith('blob:'));
      if (imgSrcs.length === 0 || hasBlobPreviewOnly) {
        return {
          attempted: true,
          evidenceLevel: 'PERSISTENCE_UNVERIFIED',
          persisted: false,
          browserStorageOnly: false,
          apiReadbackObserved: false,
          databaseReadbackObserved: false,
          postReloadValue: imgSrcs[0],
          notes: hasBlobPreviewOnly
            ? 'Only a transient browser blob: preview URL was observed; no server upload persistence.'
            : 'After reload, no uploaded file reference remained rendered on the page.'
        };
      }

      // Check independent API readback for upload if readbackApiPath exists
      const readbackOk = await checkIndependentApiReadback(
        page,
        baseUrl,
        scenario.metadata?.readbackApiPath,
        imgSrcs[0] ?? 'synthetic-avatar.png',
        ctx.getPostReloadEvents()
      );

      let dbConfirmed = false;
      if (databaseReadbackVerifier) {
        dbConfirmed = await databaseReadbackVerifier({
          scenario,
          submittedValue: imgSrcs[0] ?? 'synthetic-avatar.png'
        });
      }

      const evidenceLevel: PersistenceEvidenceLevel = dbConfirmed
        ? 'DATABASE_READBACK_CONFIRMED'
        : readbackOk
          ? 'API_READBACK_CONFIRMED'
          : 'UI_PERSISTED_AFTER_RELOAD';

      return {
        attempted: true,
        evidenceLevel,
        persisted: true,
        browserStorageOnly: false,
        apiReadbackObserved: readbackOk,
        databaseReadbackObserved: dbConfirmed,
        postReloadValue: imgSrcs[0],
        notes: dbConfirmed
          ? `Uploaded asset reference (${imgSrcs[0]}) confirmed via independent database readback.`
          : readbackOk
            ? `Uploaded asset reference (${imgSrcs[0]}) confirmed via independent GET API readback after reload.`
            : `Uploaded asset reference (${imgSrcs[0]}) remained visible in UI after reload without independent API/database readback.`
      };
    }

    // 3. Form / Data persistence check
    if (!submittedValue) {
      return {
        attempted: true,
        evidenceLevel: 'PERSISTENCE_UNVERIFIED',
        persisted: null,
        browserStorageOnly: false,
        apiReadbackObserved: false,
        databaseReadbackObserved: false,
        notes: 'No synthetic verification value was configured to check post-reload persistence.'
      };
    }

    const postReloadPresent = await pageContainsValue(page, submittedValue);
    const inBrowserStorage = await pageStorageContainsValue(page, submittedValue);

    const apiReadbackObserved = await checkIndependentApiReadback(
      page,
      baseUrl,
      scenario.metadata?.readbackApiPath,
      submittedValue,
      ctx.getPostReloadEvents()
    );

    let databaseReadbackObserved = false;
    if (databaseReadbackVerifier) {
      databaseReadbackObserved = await databaseReadbackVerifier({
        scenario,
        submittedValue
      });
    }

    if (databaseReadbackObserved) {
      return {
        attempted: true,
        evidenceLevel: 'DATABASE_READBACK_CONFIRMED',
        persisted: true,
        browserStorageOnly: false,
        apiReadbackObserved,
        databaseReadbackObserved: true,
        preValue: preReloadPresent ? submittedValue : undefined,
        submittedValue,
        postReloadValue: submittedValue,
        notes: `Submitted value "${submittedValue}" verified by independent database-level readback after reload.`
      };
    }

    if (apiReadbackObserved && postReloadPresent) {
      return {
        attempted: true,
        evidenceLevel: 'API_READBACK_CONFIRMED',
        persisted: true,
        browserStorageOnly: false,
        apiReadbackObserved: true,
        databaseReadbackObserved: false,
        preValue: preReloadPresent ? submittedValue : undefined,
        submittedValue,
        postReloadValue: submittedValue,
        notes: `Submitted value "${submittedValue}" persisted in UI after reload and was confirmed by an independent read-only GET API readback.`
      };
    }

    if (postReloadPresent) {
      return {
        attempted: true,
        evidenceLevel: 'UI_PERSISTED_AFTER_RELOAD',
        persisted: !inBrowserStorage, // Browser-local storage does NOT prove backend persistence!
        browserStorageOnly: inBrowserStorage,
        apiReadbackObserved: false,
        databaseReadbackObserved: false,
        preValue: preReloadPresent ? submittedValue : undefined,
        submittedValue,
        postReloadValue: submittedValue,
        notes: inBrowserStorage
          ? `Submitted value "${submittedValue}" persisted only in browser localStorage/sessionStorage (not a backend API or database).`
          : `Submitted value "${submittedValue}" remained visible in UI after reload, but no independent API or database readback was observed.`
      };
    }

    return {
      attempted: true,
      evidenceLevel: 'PERSISTENCE_UNVERIFIED',
      persisted: false,
      browserStorageOnly: false,
      apiReadbackObserved: false,
      databaseReadbackObserved: false,
      preValue: preReloadPresent ? submittedValue : undefined,
      submittedValue,
      postReloadValue: undefined,
      notes: preReloadPresent
        ? `Submitted value "${submittedValue}" appeared locally before reload but disappeared after reload (client-only or failed persistence).`
        : `Submitted value "${submittedValue}" was not found after reload.`
    };
  } catch (err) {
    return {
      attempted: true,
      evidenceLevel: 'PERSISTENCE_UNVERIFIED',
      persisted: null,
      browserStorageOnly: false,
      apiReadbackObserved: false,
      databaseReadbackObserved: false,
      submittedValue,
      notes: `Persistence check could not be established: ${(err as Error).message}`
    };
  }
}

async function checkIndependentApiReadback(
  page: Page,
  baseUrl: string,
  readbackApiPath: string | undefined,
  needle: string,
  postReloadEvents: SanitizedNetworkEvent[]
): Promise<boolean> {
  // First check if the page itself performed a non-intercepted GET readback after reload
  const hadPostReloadGet = postReloadEvents.some(
    (e) =>
      e.method.toUpperCase() === 'GET' &&
      e.backendEvidence === 'NON_INTERCEPTED_HTTP' &&
      e.status !== null &&
      e.status < 400 &&
      (!readbackApiPath || e.url.includes(readbackApiPath))
  );

  // Also perform an independent read-only GET check when a readbackApiPath is known
  if (readbackApiPath) {
    try {
      const readbackUrl = new URL(readbackApiPath, baseUrl).toString();
      const resp = await page.request.get(readbackUrl);
      if (resp.ok()) {
        const headers = resp.headers();
        if (headers['x-nopretend-mock'] || headers['x-mock-response'] || headers['x-msw-intention']) {
          return false;
        }
        const text = await resp.text();
        if (text.includes(needle)) {
          return true;
        }
      }
    } catch {
      // Fall back to observed page GET event check below
    }
  }

  return hadPostReloadGet && (await pageContainsValue(page, needle));
}

async function pageContainsValue(page: Page, value: string): Promise<boolean> {
  return page.evaluate((needle) => {
    const bodyText = document.body?.innerText ?? '';
    if (bodyText.includes(needle)) return true;

    const inputs = [...document.querySelectorAll('input, textarea, select')];
    for (const el of inputs) {
      const val = (el as HTMLInputElement).value;
      if (typeof val === 'string' && val.includes(needle)) {
        return true;
      }
    }
    return false;
  }, value);
}

async function pageStorageContainsValue(page: Page, value: string): Promise<boolean> {
  return page.evaluate((needle) => {
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        const v = k ? window.localStorage.getItem(k) : null;
        if (v && v.includes(needle)) return true;
      }
      for (let i = 0; i < window.sessionStorage.length; i += 1) {
        const k = window.sessionStorage.key(i);
        const v = k ? window.sessionStorage.getItem(k) : null;
        if (v && v.includes(needle)) return true;
      }
    } catch {
      return false;
    }
    return false;
  }, value);
}
