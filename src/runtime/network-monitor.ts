import type { Page, Request, Response } from 'playwright';
import type {
  BackendEvidenceClassification,
  InterceptionMechanism,
  SanitizedNetworkEvent
} from '../types/runtime.js';

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
  'x-csrf-token',
  'x-session-token'
]);

const SENSITIVE_QUERY_PARAM_RE =
  /^(token|access_token|refresh_token|id_token|auth|key|apikey|api_key|secret|password|passwd|session|jwt|sig|signature)$/i;

const MOCK_PAYLOAD_MARKER_RE =
  /\b(mock-jwt|mock-token|fake-token|dummy-token|isMock|mockedResponse|isFixture)\b/i;

export class NetworkMonitor {
  private readonly events: SanitizedNetworkEvent[] = [];
  private readonly startTimes = new WeakMap<Request, number>();
  private readonly interceptedRequestUrls = new Set<string>();
  private readonly requestHandler: (req: Request) => void;
  private readonly responseHandler: (res: Response) => Promise<void>;
  private readonly failedHandler: (req: Request) => void;
  private page?: Page;

  constructor() {
    this.requestHandler = (req: Request) => {
      this.startTimes.set(req, performance.now());
    };

    this.responseHandler = async (res: Response) => {
      const req = res.request();
      const started = this.startTimes.get(req) ?? performance.now();
      const timingMs = Math.max(0, Math.round(performance.now() - started));
      const resourceType = req.resourceType();

      if (!['fetch', 'xhr', 'document'].includes(resourceType)) {
        return;
      }

      const rawUrl = res.url();
      const sanitizedUrl = sanitizeUrl(rawUrl);
      const rawHeaders = res.headers();
      const nonSensitiveHeaders = sanitizeHeaders(rawHeaders);
      const contentType = rawHeaders['content-type'];

      const detectionReasons: string[] = [];
      let interceptionMechanism: InterceptionMechanism = 'none';

      // 1. Check Playwright Service Worker flag
      let fromServiceWorker = false;
      try {
        fromServiceWorker = res.fromServiceWorker();
      } catch {
        fromServiceWorker = false;
      }

      // 2. Check MSW headers
      const hasMswHeader = Object.entries(rawHeaders).some(
        ([k, v]) =>
          k.toLowerCase().startsWith('x-msw') ||
          (k.toLowerCase() === 'x-powered-by' && /\bmsw\b/i.test(v))
      );

      // 3. Check Playwright route interception headers or explicit tracking
      const isPlaywrightIntercepted =
        Boolean(rawHeaders['x-playwright-intercepted']) ||
        Boolean(rawHeaders['x-playwright-route']) ||
        rawHeaders.server?.toLowerCase() === 'playwright-route' ||
        this.interceptedRequestUrls.has(rawUrl);

      // 4. Check Mock server / fixture headers
      const isMockServerHeader =
        Boolean(rawHeaders['x-nopretend-mock']) ||
        Boolean(rawHeaders['x-mock-response']) ||
        Boolean(rawHeaders['x-mock-server']) ||
        Boolean(rawHeaders['x-fixture']) ||
        /\b(json-server|miragejs?|wiremock|prism)\b/i.test(rawHeaders['x-powered-by'] ?? '') ||
        /\b(wiremock|prism)\b/i.test(rawHeaders.server ?? '');

      if (hasMswHeader) {
        interceptionMechanism = 'msw';
        detectionReasons.push('MSW header detected on response.');
      } else if (fromServiceWorker) {
        interceptionMechanism = 'service-worker';
        detectionReasons.push('Response served by a browser Service Worker (res.fromServiceWorker()).');
      } else if (isPlaywrightIntercepted) {
        interceptionMechanism = 'playwright-route';
        detectionReasons.push('Response intercepted by Playwright route handler.');
      } else if (isMockServerHeader) {
        interceptionMechanism = 'mock-server-header';
        detectionReasons.push('Mock server or fixture header detected on HTTP response.');
      }

      // 5. Inspect JSON payload for mock/fixture markers (without logging sensitive values)
      let hasMockPayloadMarker = false;
      let bodyKeys: string[] | undefined;

      if (
        contentType?.includes('application/json') &&
        (resourceType === 'fetch' || resourceType === 'xhr')
      ) {
        try {
          const text = await res.text();
          if (MOCK_PAYLOAD_MARKER_RE.test(text)) {
            hasMockPayloadMarker = true;
            detectionReasons.push('Response JSON contains mock/fixture marker token.');
          }
          const parsed = JSON.parse(text) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            bodyKeys = Object.keys(parsed as Record<string, unknown>).filter(
              (k) => !/password|secret|token|cookie|jwt|hash/i.test(k)
            );
            const obj = parsed as Record<string, unknown>;
            if (
              obj.mock === true ||
              obj.isMock === true ||
              obj.simulated === true ||
              obj.isFixture === true ||
              obj.fixture === true
            ) {
              hasMockPayloadMarker = true;
              detectionReasons.push('Response JSON flags mock/simulated/fixture boolean marker.');
            }
          }
        } catch {
          // Body unavailable or non-JSON; ignore safely
        }
      }

      if (hasMockPayloadMarker && interceptionMechanism === 'none') {
        interceptionMechanism = 'mock-payload-marker';
      }

      const status = res.status();
      const isMocked = interceptionMechanism !== 'none';

      let backendEvidence: BackendEvidenceClassification;
      if (isMocked) {
        backendEvidence = 'MOCKED_RESPONSE';
      } else if (status >= 500) {
        backendEvidence = 'NETWORK_UNAVAILABLE';
        detectionReasons.push(`HTTP ${status} server error response.`);
      } else if (resourceType === 'fetch' || resourceType === 'xhr') {
        backendEvidence = 'NON_INTERCEPTED_HTTP';
        detectionReasons.push(
          'Ordinary non-intercepted HTTP XHR/fetch observed (backend origin behavior still requires verification).'
        );
      } else {
        backendEvidence = 'BACKEND_ORIGIN_UNVERIFIED';
        detectionReasons.push('Document response observed; API backend origin unverified.');
      }

      this.events.push({
        url: sanitizedUrl,
        method: req.method(),
        status,
        timingMs,
        backendEvidence,
        interceptionMechanism,
        fromServiceWorker,
        detectionReasons,
        nonSensitiveHeaders,
        responseMeta: {
          contentType,
          ok: res.ok(),
          isMockHeader: isMockServerHeader || hasMswHeader,
          isIntercepted: isPlaywrightIntercepted || fromServiceWorker,
          hasMockPayloadMarker,
          bodyKeys
        }
      });
    };

    this.failedHandler = (req: Request) => {
      const started = this.startTimes.get(req) ?? performance.now();
      const timingMs = Math.max(0, Math.round(performance.now() - started));
      if (!['fetch', 'xhr', 'document'].includes(req.resourceType())) {
        return;
      }
      this.events.push({
        url: sanitizeUrl(req.url()),
        method: req.method(),
        status: null,
        timingMs,
        backendEvidence: 'NETWORK_UNAVAILABLE',
        interceptionMechanism: 'none',
        fromServiceWorker: false,
        detectionReasons: ['HTTP request failed or aborted before receiving a response.'],
        nonSensitiveHeaders: {},
        responseMeta: {
          ok: false,
          isMockHeader: false,
          isIntercepted: false,
          hasMockPayloadMarker: false
        }
      });
    };
  }

  markInterceptedUrl(url: string): void {
    this.interceptedRequestUrls.add(url);
  }

  attach(page: Page): void {
    this.page = page;
    page.on('request', this.requestHandler);
    page.on('response', this.responseHandler);
    page.on('requestfailed', this.failedHandler);
  }

  detach(): void {
    if (!this.page) return;
    this.page.off('request', this.requestHandler);
    this.page.off('response', this.responseHandler);
    this.page.off('requestfailed', this.failedHandler);
    this.page = undefined;
  }

  getEvents(): SanitizedNetworkEvent[] {
    return [...this.events];
  }

  clear(): void {
    this.events.length = 0;
    this.interceptedRequestUrls.clear();
  }
}

export function sanitizeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_QUERY_PARAM_RE.test(key)) {
        parsed.searchParams.set(key, '[REDACTED]');
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

export function sanitizeHeaders(headers: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    if (SENSITIVE_HEADER_KEYS.has(lower)) {
      continue;
    }
    clean[lower] = v;
  }
  return clean;
}
