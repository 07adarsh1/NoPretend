import fs from 'node:fs/promises';
import path from 'node:path';
import type { FeatureRealityMapResult } from '../types/feature-map.js';
import type {
  EnvironmentKind,
  PreflightResult,
  RuntimeScenario,
  RuntimeVerifyOptions
} from '../types/runtime.js';

export interface PlaywrightProbeResult {
  playwrightAvailable: boolean;
  browserAvailable: boolean;
  browserExecutablePath?: string;
}

export interface BaseUrlValidationResult {
  valid: boolean;
  environment: EnvironmentKind;
  reason?: string;
}

const SHELL_META_RE = /[;|&$`><\r\n]/;

export async function probePlaywrightAvailability(): Promise<PlaywrightProbeResult> {
  try {
    const pw = await import('playwright');
    const exePath = pw.chromium.executablePath();
    try {
      await fs.access(exePath);
      return {
        playwrightAvailable: true,
        browserAvailable: true,
        browserExecutablePath: exePath
      };
    } catch {
      const headlessShellDir = path
        .dirname(path.dirname(exePath))
        .replace(/chromium-(\d+)$/, 'chromium_headless_shell-$1');
      try {
        await fs.access(headlessShellDir);
        return {
          playwrightAvailable: true,
          browserAvailable: true,
          browserExecutablePath: headlessShellDir
        };
      } catch {
        return {
          playwrightAvailable: true,
          browserAvailable: false,
          browserExecutablePath: exePath
        };
      }
    }
  } catch {
    return {
      playwrightAvailable: false,
      browserAvailable: false
    };
  }
}

export function classifyEnvironment(baseUrl?: string): EnvironmentKind {
  if (!baseUrl) {
    return process.env.NODE_ENV === 'production' ? 'production' : 'unknown';
  }

  try {
    const parsed = new URL(baseUrl);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local')
    ) {
      return 'local';
    }
    if (/\b(staging|stage|preview|qa|uat|dev|sandbox|test)\b/i.test(host)) {
      return 'staging';
    }
    if (/\b(prod|production)\b/i.test(host) || /^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(`${parsed.protocol}//${host}`)) {
      return host.includes('unknown') ? 'unknown' : 'production';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export function validateBaseUrl(
  rawUrl: string | undefined,
  options: Pick<RuntimeVerifyOptions, 'baseUrl' | 'allowLocalNetwork' | 'allowInternalNetwork'>
): BaseUrlValidationResult {
  if (!rawUrl) {
    return {
      valid: false,
      environment: process.env.NODE_ENV === 'production' ? 'production' : 'unknown',
      reason: 'No base URL provided.'
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      valid: false,
      environment: 'unknown',
      reason: `Invalid base URL "${rawUrl}".`
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      environment: 'unknown',
      reason: `Unsupported URL scheme "${parsed.protocol}". Only http: and https: are permitted.`
    };
  }

  const host = parsed.hostname.toLowerCase();

  // Always block cloud metadata and link-local SSRF targets
  if (
    host === '169.254.169.254' ||
    host.startsWith('169.254.') ||
    host === 'metadata.google.internal' ||
    host === '100.100.100.200'
  ) {
    return {
      valid: false,
      environment: 'unknown',
      reason: `Access to metadata/link-local address "${host}" is strictly blocked.`
    };
  }

  // Block RFC1918 / internal network resources unless explicitly authorized
  const isInternalLan =
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host.endsWith('.internal');

  if (isInternalLan && !options.allowInternalNetwork) {
    return {
      valid: false,
      environment: 'unknown',
      reason: `Access to internal/private network resource "${host}" is blocked without explicit allowInternalNetwork authorization.`
    };
  }

  const env = classifyEnvironment(rawUrl);

  // Require explicit authorization (explicit --base-url or allowLocalNetwork) for loopback addresses
  const isExplicitlyProvided = Boolean(options.baseUrl);
  if (env === 'local' && !isExplicitlyProvided && !options.allowLocalNetwork) {
    return {
      valid: false,
      environment: 'local',
      reason: `Access to inferred local address "${rawUrl}" requires explicit --base-url or --allow-local authorization.`
    };
  }

  return {
    valid: true,
    environment: env
  };
}

export async function runEnvironmentPreflight(
  options: RuntimeVerifyOptions,
  featureMap: FeatureRealityMapResult,
  scenarios: RuntimeScenario[]
): Promise<PreflightResult> {
  const targetPath = path.resolve(options.targetPath);
  const warnings: string[] = [];
  const blockReasons: string[] = [];

  let framework: PreflightResult['framework'] = 'unknown';
  let detectedStartCommand: string | undefined = options.startCommand;
  let inferredBaseUrl = options.baseUrl ?? process.env.NOPRETEND_BASE_URL;

  // 1. Inspect target package.json without installing dependencies or executing scripts
  try {
    const pkgRaw = await fs.readFile(path.join(targetPath, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
    if (allDeps.next) framework = 'nextjs';
    else if (allDeps.vite) framework = 'vite';
    else if (allDeps.react || allDeps['react-dom']) framework = 'react';
    else if (pkg.scripts?.start?.includes('node ')) framework = 'node-http';

    if (!detectedStartCommand && !options.startCommandArgs) {
      if (pkg.scripts?.dev) detectedStartCommand = 'npm run dev';
      else if (pkg.scripts?.start) detectedStartCommand = 'npm start';
    }

    if (!inferredBaseUrl) {
      const scriptText = `${pkg.scripts?.dev ?? ''} ${pkg.scripts?.start ?? ''}`;
      const portMatch = scriptText.match(/(?:--port|-p|PORT=)\s*(\d{4,5})/);
      if (portMatch) {
        inferredBaseUrl = `http://127.0.0.1:${portMatch[1]}`;
      } else if (framework === 'vite') {
        inferredBaseUrl = 'http://127.0.0.1:5173';
      } else if (framework === 'nextjs' || framework === 'react') {
        inferredBaseUrl = 'http://127.0.0.1:3000';
      }
    }
  } catch {
    warnings.push('No readable package.json found in target directory; framework/start command unknown.');
  }

  if (detectedStartCommand && SHELL_META_RE.test(detectedStartCommand)) {
    blockReasons.push(
      'Start command contains unsafe shell metacharacters and was rejected. Pass explicit startCommandArgs with shell execution disabled.'
    );
    detectedStartCommand = undefined;
  }

  const urlCheck = validateBaseUrl(inferredBaseUrl, options);
  const environment = urlCheck.environment;
  if (inferredBaseUrl && !urlCheck.valid && urlCheck.reason) {
    blockReasons.push(urlCheck.reason);
  }

  // 2. Check Playwright & browser binaries (probe only; static scan continues working without Playwright)
  const pwProbe = await probePlaywrightAvailability();
  if (!pwProbe.playwrightAvailable) {
    blockReasons.push(
      'Optional dependency `playwright` is not installed. Run `npm install playwright && npx playwright install chromium` for browser verification. Static scanning (`scan`, `map`) remains unaffected.'
    );
  } else if (!pwProbe.browserAvailable) {
    blockReasons.push(
      'Playwright Chromium binary was not found. Run `npx playwright install chromium` before live verification. Static scanning (`scan`, `map`) remains unaffected.'
    );
  }

  // 3. Start command authorization
  const startCommandAuthorized = Boolean(options.allowStart);
  if (!options.baseUrl && detectedStartCommand && !startCommandAuthorized && !options.dryRun) {
    warnings.push(
      `Start command "${detectedStartCommand}" detected but not authorized (--allow-start not passed).`
    );
  }

  // 4. Never read production credentials automatically
  let testEmail: string | undefined;
  let testPassword: string | undefined;
  if (environment === 'production') {
    warnings.push(
      'Production environment detected: automatic credential loading from environment variables is disabled.'
    );
  } else {
    testEmail = options.testCredentials?.email ?? process.env.NOPRETEND_TEST_EMAIL;
    testPassword = options.testCredentials?.password ?? process.env.NOPRETEND_TEST_PASSWORD;
  }
  const testCredentialsProvided = Boolean(testEmail && testPassword);

  if (scenarios.some((s) => s.type === 'AUTHENTICATION') && !testCredentialsProvided) {
    warnings.push(
      'Authentication scenarios detected without configured synthetic test credentials.'
    );
  }

  // 5. External integrations & destructive scenarios from Phase 2 graph
  const externalIntegrationsDetected = [
    ...new Set(
      featureMap.graph.nodes
        .filter((n) => n.type === 'EXTERNAL_INTEGRATION')
        .map((n) => `${n.symbolName} (${String(n.metadata.provider ?? 'external')})`)
    )
  ];

  const destructiveScenariosDetected = scenarios
    .filter((s) => s.isDestructive)
    .map((s) => `${s.id} (${s.destructiveReason ?? s.title})`);

  if (environment === 'production') {
    blockReasons.push(
      'Target environment is production; all mutation and destructive tests are blocked.'
    );
  } else if (environment === 'unknown' && !options.dryRun) {
    warnings.push(
      'Target environment is unknown; mutation, form submission, upload, and authentication scenarios are restricted by default.'
    );
  }

  if (!inferredBaseUrl && !options.dryRun) {
    blockReasons.push('No base URL is configured for live browser execution.');
  }

  const mutationAllowed =
    urlCheck.valid && (environment === 'local' || environment === 'staging');

  const canExecuteBrowserTests =
    !options.dryRun &&
    pwProbe.playwrightAvailable &&
    pwProbe.browserAvailable &&
    urlCheck.valid &&
    environment !== 'production';

  return {
    targetPath,
    framework,
    startCommand: options.startCommandArgs
      ? `${options.startCommandArgs.command} ${options.startCommandArgs.args.join(' ')}`
      : detectedStartCommand,
    startCommandAuthorized,
    baseUrl: inferredBaseUrl,
    baseUrlValid: urlCheck.valid,
    environment,
    playwrightAvailable: pwProbe.playwrightAvailable,
    browserAvailable: pwProbe.browserAvailable,
    browserExecutablePath: pwProbe.browserExecutablePath,
    testCredentialsProvided,
    externalIntegrationsDetected,
    destructiveScenariosDetected,
    canExecuteBrowserTests,
    mutationAllowed,
    blockReasons,
    warnings
  };
}
