import path from 'node:path';
import { loadScanConfig } from '../config/loader.js';
import { createDefaultDetectors } from '../detectors/index.js';
import type {
  Classification,
  Confidence,
  Detector,
  Finding,
  RuntimeVerificationHook,
  ScanOptions,
  ScanResult,
  ScanSummary,
  Severity
} from '../types/index.js';
import { filterAndDeduplicateFindings } from './deduplicator.js';
import { discoverAndLoadFiles } from './file-discovery.js';
import { buildProjectIndex } from './project-index.js';

export const TOOL_VERSION = '0.1.0';

export interface EngineDependencies {
  detectors?: Detector[];
  runtimeHooks?: RuntimeVerificationHook[];
}

export class RealityAuditEngine {
  private readonly detectors: Detector[];
  private readonly runtimeHooks: RuntimeVerificationHook[];

  constructor(deps?: EngineDependencies) {
    this.detectors = deps?.detectors ?? createDefaultDetectors();
    this.runtimeHooks = deps?.runtimeHooks ?? [];
  }

  async scan(options: ScanOptions): Promise<ScanResult> {
    const startTime = performance.now();
    const resolvedTarget = path.resolve(options.targetPath);

    const { config, warnings } = await loadScanConfig(resolvedTarget, options);
    const discovery = await discoverAndLoadFiles(resolvedTarget, config);
    const projectIndex = buildProjectIndex(resolvedTarget, discovery.files);

    const rawFindings: Finding[] = [];
    const errors = [...discovery.errors];

    for (const file of discovery.files) {
      if (!file.sourceFile) continue;

      for (const detector of this.detectors) {
        try {
          const detected = detector.detect({
            file,
            project: projectIndex,
            config
          });
          rawFindings.push(...detected);
        } catch (err) {
          errors.push({
            filePath: file.relativePath,
            message: `Detector "${detector.id}" failed: ${(err as Error).message}`,
            code: 'DETECTOR_ERROR'
          });
        }
      }
    }

    const findings = filterAndDeduplicateFindings(rawFindings, config).map((finding) => {
      // Extensibility point for future Phase 2 runtime verification providers
      const needsRuntime =
        this.runtimeHooks.some((hook) => hook.canVerify(finding)) ||
        finding.verificationHint === 'REQUIRES_RUNTIME_CHECK';

      return {
        ...finding,
        verificationHint: needsRuntime ? 'REQUIRES_RUNTIME_CHECK' : finding.verificationHint
      } satisfies Finding;
    });

    const durationMs = Math.round(performance.now() - startTime);
    const summary = buildSummary(
      discovery.totalFilesDiscovered,
      discovery.files.filter((f) => Boolean(f.sourceFile)).length,
      discovery.filesSkipped,
      discovery.testFilesIgnored,
      discovery.demoFilesIgnored,
      findings,
      durationMs
    );

    return {
      tool: {
        name: 'nopretend',
        version: TOOL_VERSION,
        phase: 'phase-1-static'
      },
      targetPath: resolvedTarget,
      timestamp: new Date().toISOString(),
      config,
      summary,
      findings,
      errors,
      warnings
    };
  }
}

function buildSummary(
  totalFilesDiscovered: number,
  filesScanned: number,
  filesSkipped: number,
  testFilesIgnored: number,
  demoFilesIgnored: number,
  findings: Finding[],
  durationMs: number
): ScanSummary {
  const byClassification: Record<Classification, number> = {
    MOCKED: 0,
    HARDCODED: 0,
    PLACEHOLDER: 0,
    CLIENT_ONLY: 0,
    SUSPICIOUS: 0,
    UNVERIFIED: 0
  };

  const bySeverity: Record<Severity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0
  };

  const byConfidence: Record<Confidence, number> = {
    high: 0,
    medium: 0,
    low: 0
  };

  for (const f of findings) {
    byClassification[f.classification] += 1;
    bySeverity[f.severity] += 1;
    byConfidence[f.confidence] += 1;
  }

  return {
    totalFilesDiscovered,
    filesScanned,
    filesSkipped,
    testFilesIgnored,
    demoFilesIgnored,
    totalFindings: findings.length,
    byClassification,
    bySeverity,
    byConfidence,
    durationMs
  };
}
