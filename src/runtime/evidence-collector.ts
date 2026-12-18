import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  RuntimeReport,
  SanitizedNetworkEvent,
  ScenarioExecutionResult
} from '../types/runtime.js';

const BEARER_RE = /Bearer\s+[A-Za-z0-9._-]+/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const SECRET_KEY_RE = /\b(sk_live|sk_test|pk_live|ghp|gho|xoxb|AIza)[A-Za-z0-9_-]{8,}\b/g;
const SENSITIVE_FIELD_RE = /(password|passwd|secret|token|cookie|authorization|apiKey|api_key)/i;

export function redactSensitiveString(input: string, extraSecrets: string[] = []): string {
  let out = input
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .replace(JWT_RE, '[REDACTED_JWT]')
    .replace(SECRET_KEY_RE, '[REDACTED_SECRET]');

  for (const secret of extraSecrets) {
    if (secret && secret.length >= 4) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}

export function redactSecretsDeep<T>(value: T, extraSecrets: string[] = []): T {
  if (typeof value === 'string') {
    return redactSensitiveString(value, extraSecrets) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSecretsDeep(item, extraSecrets)) as T;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      if (SENSITIVE_FIELD_RE.test(k) && typeof v === 'string') {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSecretsDeep(v, extraSecrets);
      }
    }
    return out as T;
  }
  return value;
}

export interface RuntimeArtifactPaths {
  baseDir: string;
  screenshotsDir: string;
  tracesDir: string;
  networkDir: string;
  reportJsonPath: string;
  reportMdPath: string;
}

export class EvidenceCollector {
  private readonly paths: RuntimeArtifactPaths;
  private readonly extraSecrets: string[];

  constructor(artifactsDir: string, extraSecrets: string[] = []) {
    const baseDir = path.resolve(artifactsDir);
    this.paths = {
      baseDir,
      screenshotsDir: path.join(baseDir, 'screenshots'),
      tracesDir: path.join(baseDir, 'traces'),
      networkDir: path.join(baseDir, 'network'),
      reportJsonPath: path.join(baseDir, 'report.json'),
      reportMdPath: path.join(baseDir, 'report.md')
    };
    this.extraSecrets = extraSecrets;
  }

  getPaths(): RuntimeArtifactPaths {
    return this.paths;
  }

  async ensureDirectories(): Promise<void> {
    await fs.mkdir(this.paths.baseDir, { recursive: true });
    await fs.mkdir(this.paths.screenshotsDir, { recursive: true });
    await fs.mkdir(this.paths.tracesDir, { recursive: true });
    await fs.mkdir(this.paths.networkDir, { recursive: true });
  }

  getScreenshotPath(scenarioId: string, suffix = 'final'): string {
    return path.join(this.paths.screenshotsDir, `${sanitizeFileSlug(scenarioId)}-${suffix}.png`);
  }

  getTracePath(scenarioId: string): string {
    return path.join(this.paths.tracesDir, `${sanitizeFileSlug(scenarioId)}.zip`);
  }

  async writeScenarioNetworkLog(
    scenarioId: string,
    events: SanitizedNetworkEvent[]
  ): Promise<string> {
    await this.ensureDirectories();
    const dest = path.join(this.paths.networkDir, `${sanitizeFileSlug(scenarioId)}.json`);
    const redacted = redactSecretsDeep(events, this.extraSecrets);
    await fs.writeFile(dest, JSON.stringify(redacted, null, 2), 'utf8');
    return dest;
  }

  async writeReports(
    report: RuntimeReport,
    markdownContent: string
  ): Promise<{ jsonPath: string; mdPath: string }> {
    await this.ensureDirectories();
    const redactedReport = redactSecretsDeep(report, this.extraSecrets);
    const redactedMd = redactSensitiveString(markdownContent, this.extraSecrets);

    await fs.writeFile(
      this.paths.reportJsonPath,
      JSON.stringify(redactedReport, null, 2),
      'utf8'
    );
    await fs.writeFile(this.paths.reportMdPath, redactedMd, 'utf8');

    return {
      jsonPath: this.paths.reportJsonPath,
      mdPath: this.paths.reportMdPath
    };
  }

  sanitizeResult(result: ScenarioExecutionResult): ScenarioExecutionResult {
    return redactSecretsDeep(result, this.extraSecrets);
  }
}

function sanitizeFileSlug(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]+/g, '_');
}
