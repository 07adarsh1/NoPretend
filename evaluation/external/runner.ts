import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FeatureRealityEngine } from '../../src/graph/engine.js';
import { RepairPlanner } from '../../src/repair/repair-planner.js';
import { RepairVerifier } from '../../src/repair/repair-verifier.js';
import { RuntimeRealityEngine } from '../../src/runtime/runtime-engine.js';
import { RealityAuditEngine } from '../../src/scanner/engine.js';
import { EXTERNAL_REPOSITORIES, type ExternalRepoGroundTruth } from './ground-truth.js';

export interface ExternalRepoEvalResult {
  id: string;
  name: string;
  githubRepo: string;
  url: string;
  category: string;
  license: string;
  pinnedCommit: string;
  filesScanned: number;
  scanDurationMs: number;
  featureMapDurationMs: number;
  totalDurationMs: number;
  rssDeltaMb: number;
  heapUsedDeltaMb: number;
  peakRssMb: number;
  staticMetrics: {
    totalDetected: number;
    inspectedCount: number;
    truePositives: number;
    falsePositives: number;
    falseNegatives: number;
    precision: number | null;
    recall: number | null;
    falsePositiveRatePerFinding: number | null;
    falsePositiveRatePerFile: number;
  };
  featureGraphMetrics: {
    totalFeatures: number;
    totalNodes: number;
    totalEdges: number;
    confirmedEdges: number;
    inferredEdges: number;
    missingEvidenceCount: number;
    graphChecksPassed: number;
    graphChecksTotal: number;
    relationshipAccuracy: number;
  };
  runtimeMetrics: {
    frameworkDetected: string;
    environmentDetected: string;
    totalScenarios: number;
    correctlyClassifiedScenarios: number;
    runtimeClassificationAccuracy: number | null;
    correctlyClassifiedPersistence: number;
    persistenceClassificationAccuracy: number | null;
  };
  repairMetrics: {
    totalProposals: number;
    allDefaultPlanOnly: boolean;
    verificationStatus: string;
    verificationOutcomeAccurate: boolean;
  };
  assertionsPassed: boolean;
  failures: string[];
}

export interface DetectorEvalMetric {
  detector: string;
  detected: number;
  truePositives: number;
  falsePositives: number;
  precision: number | null;
}

export interface ExternalEvaluationSummary {
  schemaVersion: '1.1.0';
  generatedAt: string;
  reposRoot: string;
  benchmarkSeparation: 'external-only-separate-from-synthetic';
  repositoriesEvaluated: number;
  aggregateMetrics: {
    totalFilesScanned: number;
    totalFindings: number;
    truePositives: number;
    falsePositives: number;
    falseNegatives: number;
    overallPrecision: number | null;
    overallRecall: number | null;
    overallFalsePositiveRatePerFinding: number | null;
    overallFalsePositiveRatePerFile: number;
    featureGraphRelationshipAccuracy: number;
    runtimeClassificationAccuracy: number | null;
    persistenceClassificationAccuracy: number | null;
    repairOutcomeAccuracy: number;
    totalScanDurationMs: number;
    maxRssMb: number;
  };
  perDetectorMetrics: DetectorEvalMetric[];
  repositories: ExternalRepoEvalResult[];
  allAssertionsPassed: boolean;
  failures: string[];
}

function roundRatio(num: number): number {
  return Number(num.toFixed(4));
}

function normalizeRel(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

export async function evaluateExternalRepositories(options?: {
  reposRoot?: string;
  resultsDir?: string;
  writeReports?: boolean;
  repositories?: ExternalRepoGroundTruth[];
}): Promise<ExternalEvaluationSummary> {
  const repoRoot = path.resolve(import.meta.dirname, '..', '..');
  const reposRoot = path.resolve(options?.reposRoot ?? path.join(repoRoot, '.external-repos'));
  const resultsDir = path.resolve(
    options?.resultsDir ?? path.join(repoRoot, 'evaluation', 'external', 'results'),
  );
  const targets = options?.repositories ?? EXTERNAL_REPOSITORIES;

  const auditEngine = new RealityAuditEngine();
  const featureEngine = new FeatureRealityEngine(auditEngine);
  const runtimeEngine = new RuntimeRealityEngine(featureEngine);
  const repairPlanner = new RepairPlanner(featureEngine);
  const repairVerifier = new RepairVerifier(featureEngine, runtimeEngine);

  const tmpArtifactsRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-ext-eval-'));
  const results: ExternalRepoEvalResult[] = [];
  const globalFailures: string[] = [];
  const detectorStats = new Map<string, { tp: number; fp: number }>([
    ['mock-data', { tp: 0, fp: 0 }],
    ['hardcoded-data', { tp: 0, fp: 0 }],
    ['placeholder-action', { tp: 0, fp: 0 }],
    ['simulated-success', { tp: 0, fp: 0 }],
    ['client-only-state', { tp: 0, fp: 0 }],
  ]);

  try {
    for (const spec of targets) {
      const targetPath = path.join(reposRoot, spec.id);
      const repoFailures: string[] = [];

      const exists = await fs
        .stat(targetPath)
        .then((s) => s.isDirectory())
        .catch(() => false);
      if (!exists) {
        globalFailures.push(`Missing external repository directory: ${targetPath}`);
        continue;
      }

      const memBefore = process.memoryUsage();
      const totalStart = performance.now();

      // 1. Static Audit (read-only)
      const scanStart = performance.now();
      const auditReport = await auditEngine.scan({ targetPath });
      const scanDurationMs = Math.round(performance.now() - scanStart);

      // 2. Feature Graph Map (read-only)
      const mapStart = performance.now();
      const featureMap = await featureEngine.analyze({ targetPath });
      const featureMapDurationMs = Math.round(performance.now() - mapStart);

      // 3. Runtime Preflight & Unstarted Safe Verification (read-only, allowStartApp=false)
      const artifactsDir = path.join(tmpArtifactsRoot, spec.id);
      const { report: runtimeReport } = await runtimeEngine.verify({
        targetPath,
        allowStartApp: false,
        dryRun: false,
        collectScreenshots: false,
        collectTraces: false,
        artifactsDir,
      });

      // 4. Repair Planning (PLAN_ONLY default) & Blocked Verification Check (no repo writes)
      const repairBundle = await repairPlanner.createPlan({
        targetPath,
        featureMap,
        runtimeReport,
      });

      let repairVerificationStatus = 'NO_PROPOSALS_AVAILABLE';
      let verificationOutcomeAccurate = true;
      if (repairBundle.proposals.length > 0) {
        const scenarioFeatureIds = new Set(runtimeReport.results.map((r) => r.featureId));
        const targetProposal =
          repairBundle.proposals.find((p) => scenarioFeatureIds.has(p.affectedFeature.id)) ??
          repairBundle.proposals[0]!;
        const verification = await repairVerifier.verifyRepair({
          proposal: targetProposal,
          beforeMap: featureMap,
          isolatedPath: targetPath,
          filesChanged: [],
          runtimeVerifyOptions: {
            allowStartApp: false,
            dryRun: false,
            collectScreenshots: false,
            collectTraces: false,
            artifactsDir: path.join(tmpArtifactsRoot, `${spec.id}-verify`),
          },
        });
        repairVerificationStatus = verification.status;
        const expectedStatuses = scenarioFeatureIds.has(targetProposal.affectedFeature.id)
          ? [spec.expectedRepairVerificationStatusWhenUnstarted]
          : ['VERIFICATION_BLOCKED', 'UNRESOLVED'];
        if (!expectedStatuses.includes(verification.status)) {
          verificationOutcomeAccurate = false;
          repoFailures.push(
            `RepairVerifier returned ${verification.status}, expected one of ${expectedStatuses.join(', ')}`,
          );
        }
      }

      const memAfter = process.memoryUsage();
      const totalDurationMs = Math.round(performance.now() - totalStart);
      const rssDeltaMb = roundRatio((memAfter.rss - memBefore.rss) / (1024 * 1024));
      const heapUsedDeltaMb = roundRatio((memAfter.heapUsed - memBefore.heapUsed) / (1024 * 1024));
      const peakRssMb = roundRatio(Math.max(memBefore.rss, memAfter.rss) / (1024 * 1024));

      // Compute Static Precision / Recall / FPR against inspected ground truth
      let tp = 0;
      let fp = 0;
      const detectedKeys = new Map<string, typeof auditReport.findings[number]>();
      for (const f of auditReport.findings) {
        detectedKeys.set(`${f.ruleId}|${normalizeRel(f.filePath)}|${f.line}`, f);
      }

      const gtByKey = new Map(
        spec.inspectedFindings.map((g) => [`${g.ruleId}|${normalizeRel(g.filePath)}|${g.line}`, g]),
      );

      for (const f of auditReport.findings) {
        const key = `${f.ruleId}|${normalizeRel(f.filePath)}|${f.line}`;
        const gt = gtByKey.get(key);
        if (!gt) {
          repoFailures.push(`Unlabeled finding encountered in ${spec.id}: ${key}`);
          continue;
        }
        const detBucket = detectorStats.get(f.detector) ?? { tp: 0, fp: 0 };
        if (gt.verdict === 'TP') {
          tp += 1;
          detBucket.tp += 1;
        } else {
          fp += 1;
          detBucket.fp += 1;
        }
        detectorStats.set(f.detector, detBucket);
      }

      const fnFromMissingExpectedTp = spec.inspectedFindings.filter(
        (g) => g.verdict === 'TP' && !detectedKeys.has(`${g.ruleId}|${normalizeRel(g.filePath)}|${g.line}`),
      ).length;
      const fn = spec.knownMissedDefectCount + fnFromMissingExpectedTp;

      const inspectedTotal = tp + fp;
      const precision = inspectedTotal > 0 ? roundRatio(tp / inspectedTotal) : null;
      const recallDenominator = tp + fn;
      const recall = recallDenominator > 0 ? roundRatio(tp / recallDenominator) : null;
      const fprPerFinding = inspectedTotal > 0 ? roundRatio(fp / inspectedTotal) : null;
      const fprPerFile =
        auditReport.summary.filesScanned > 0
          ? roundRatio(fp / auditReport.summary.filesScanned)
          : 0;

      // Feature Graph checks
      let graphChecksPassed = 0;
      const featureText = featureMap.features
        .map(
          (feat) =>
            `${feat.id} ${feat.name} ${feat.relatedPages.map((p) => p.symbolName).join(' ')} ${feat.apiRoutes.map((a) => a.symbolName).join(' ')}`,
        )
        .join(' ')
        .toLowerCase();

      for (const check of spec.graphChecks) {
        const symbolsPresent = check.expectedSymbolSubstrings.every((sub) =>
          featureText.includes(sub.toLowerCase()),
        );
        const edgesOk =
          check.expectedMinConfirmedEdges === undefined ||
          featureMap.summary.confirmedEdges >= check.expectedMinConfirmedEdges;
        if (symbolsPresent && edgesOk) {
          graphChecksPassed += 1;
        } else {
          repoFailures.push(`Feature graph check failed for "${check.label}"`);
        }
      }
      const relationshipAccuracy =
        spec.graphChecks.length > 0 ? roundRatio(graphChecksPassed / spec.graphChecks.length) : 1;

      if (runtimeReport.preflight.framework !== spec.expectedFramework) {
        repoFailures.push(
          `Expected framework ${spec.expectedFramework}, detected ${runtimeReport.preflight.framework}`,
        );
      }

      // Runtime & persistence classification accuracy (unstarted repo must classify RUNTIME_BLOCKED and PERSISTENCE_UNVERIFIED)
      let correctRuntime = 0;
      let correctPersistence = 0;
      for (const res of runtimeReport.results) {
        if (spec.expectedRuntimeBlockedWithoutBaseUrl && res.classification === 'RUNTIME_BLOCKED') {
          correctRuntime += 1;
        } else if (!spec.expectedRuntimeBlockedWithoutBaseUrl && res.classification !== 'RUNTIME_BLOCKED') {
          correctRuntime += 1;
        } else {
          repoFailures.push(`Unexpected runtime classification ${res.classification} for ${res.scenarioId}`);
        }

        const pStatus = res.persistenceResult?.status ?? 'PERSISTENCE_UNVERIFIED';
        if ((spec.expectedPersistenceClassifications as string[]).includes(pStatus)) {
          correctPersistence += 1;
        } else {
          repoFailures.push(`Unexpected persistence status ${pStatus} for ${res.scenarioId}`);
        }
      }

      const runtimeAccuracy =
        runtimeReport.results.length > 0
          ? roundRatio(correctRuntime / runtimeReport.results.length)
          : null;
      const persistenceAccuracy =
        runtimeReport.results.length > 0
          ? roundRatio(correctPersistence / runtimeReport.results.length)
          : null;

      const allDefaultPlanOnly = repairBundle.proposals.every(
        (p) => p.approvalStatus === spec.expectedDefaultRepairStatus,
      );
      if (!allDefaultPlanOnly) {
        repoFailures.push('Repair proposal did not default to PLAN_ONLY');
        verificationOutcomeAccurate = false;
      }

      const assertionsPassed = repoFailures.length === 0;
      if (!assertionsPassed) {
        for (const rf of repoFailures) {
          globalFailures.push(`${spec.id}: ${rf}`);
        }
      }

      results.push({
        id: spec.id,
        name: spec.name,
        githubRepo: spec.githubRepo,
        url: spec.url,
        category: spec.category,
        license: spec.license,
        pinnedCommit: spec.pinnedCommit,
        filesScanned: auditReport.summary.filesScanned,
        scanDurationMs,
        featureMapDurationMs,
        totalDurationMs,
        rssDeltaMb,
        heapUsedDeltaMb,
        peakRssMb,
        staticMetrics: {
          totalDetected: auditReport.findings.length,
          inspectedCount: inspectedTotal,
          truePositives: tp,
          falsePositives: fp,
          falseNegatives: fn,
          precision,
          recall,
          falsePositiveRatePerFinding: fprPerFinding,
          falsePositiveRatePerFile: fprPerFile,
        },
        featureGraphMetrics: {
          totalFeatures: featureMap.features.length,
          totalNodes: featureMap.summary.totalNodes,
          totalEdges: featureMap.summary.totalEdges,
          confirmedEdges: featureMap.summary.confirmedEdges,
          inferredEdges: featureMap.summary.inferredEdges,
          missingEvidenceCount: featureMap.summary.missingEvidenceCount,
          graphChecksPassed,
          graphChecksTotal: spec.graphChecks.length,
          relationshipAccuracy,
        },
        runtimeMetrics: {
          frameworkDetected: runtimeReport.preflight.framework,
          environmentDetected: runtimeReport.preflight.environment,
          totalScenarios: runtimeReport.results.length,
          correctlyClassifiedScenarios: correctRuntime,
          runtimeClassificationAccuracy: runtimeAccuracy,
          correctlyClassifiedPersistence: correctPersistence,
          persistenceClassificationAccuracy: persistenceAccuracy,
        },
        repairMetrics: {
          totalProposals: repairBundle.proposals.length,
          allDefaultPlanOnly,
          verificationStatus: repairVerificationStatus,
          verificationOutcomeAccurate,
        },
        assertionsPassed,
        failures: repoFailures,
      });
    }
  } finally {
    await fs.rm(tmpArtifactsRoot, { recursive: true, force: true });
  }

  const totalFiles = results.reduce((acc, r) => acc + r.filesScanned, 0);
  const totalFindings = results.reduce((acc, r) => acc + r.staticMetrics.totalDetected, 0);
  const totalTp = results.reduce((acc, r) => acc + r.staticMetrics.truePositives, 0);
  const totalFp = results.reduce((acc, r) => acc + r.staticMetrics.falsePositives, 0);
  const totalFn = results.reduce((acc, r) => acc + r.staticMetrics.falseNegatives, 0);
  const totalGraphPassed = results.reduce((acc, r) => acc + r.featureGraphMetrics.graphChecksPassed, 0);
  const totalGraphChecks = results.reduce((acc, r) => acc + r.featureGraphMetrics.graphChecksTotal, 0);
  const totalRuntimeScens = results.reduce((acc, r) => acc + r.runtimeMetrics.totalScenarios, 0);
  const totalRuntimeCorrect = results.reduce(
    (acc, r) => acc + r.runtimeMetrics.correctlyClassifiedScenarios,
    0,
  );
  const totalPersistenceCorrect = results.reduce(
    (acc, r) => acc + r.runtimeMetrics.correctlyClassifiedPersistence,
    0,
  );
  const totalRepairsAccurate = results.filter((r) => r.repairMetrics.verificationOutcomeAccurate).length;

  const perDetectorMetrics: DetectorEvalMetric[] = [...detectorStats.entries()].map(
    ([detector, counts]) => {
      const detected = counts.tp + counts.fp;
      return {
        detector,
        detected,
        truePositives: counts.tp,
        falsePositives: counts.fp,
        precision: detected > 0 ? roundRatio(counts.tp / detected) : null,
      };
    },
  );

  const summary: ExternalEvaluationSummary = {
    schemaVersion: '1.1.0',
    generatedAt: new Date().toISOString(),
    reposRoot,
    benchmarkSeparation: 'external-only-separate-from-synthetic',
    repositoriesEvaluated: results.length,
    aggregateMetrics: {
      totalFilesScanned: totalFiles,
      totalFindings,
      truePositives: totalTp,
      falsePositives: totalFp,
      falseNegatives: totalFn,
      overallPrecision: totalTp + totalFp > 0 ? roundRatio(totalTp / (totalTp + totalFp)) : null,
      overallRecall: totalTp + totalFn > 0 ? roundRatio(totalTp / (totalTp + totalFn)) : null,
      overallFalsePositiveRatePerFinding:
        totalTp + totalFp > 0 ? roundRatio(totalFp / (totalTp + totalFp)) : null,
      overallFalsePositiveRatePerFile: totalFiles > 0 ? roundRatio(totalFp / totalFiles) : 0,
      featureGraphRelationshipAccuracy:
        totalGraphChecks > 0 ? roundRatio(totalGraphPassed / totalGraphChecks) : 1,
      runtimeClassificationAccuracy:
        totalRuntimeScens > 0 ? roundRatio(totalRuntimeCorrect / totalRuntimeScens) : null,
      persistenceClassificationAccuracy:
        totalRuntimeScens > 0 ? roundRatio(totalPersistenceCorrect / totalRuntimeScens) : null,
      repairOutcomeAccuracy: results.length > 0 ? roundRatio(totalRepairsAccurate / results.length) : 0,
      totalScanDurationMs: results.reduce((acc, r) => acc + r.scanDurationMs, 0),
      maxRssMb: results.reduce((acc, r) => Math.max(acc, r.peakRssMb), 0),
    },
    perDetectorMetrics,
    repositories: results,
    allAssertionsPassed: results.length === targets.length && globalFailures.length === 0,
    failures: globalFailures,
  };

  if (options?.writeReports) {
    await fs.mkdir(resultsDir, { recursive: true });
    await fs.writeFile(
      path.join(resultsDir, 'latest-external-eval.json'),
      JSON.stringify(summary, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(resultsDir, 'latest-external-eval.md'),
      formatExternalEvaluationMarkdown(summary),
      'utf8',
    );
  }

  return summary;
}

export function formatExternalEvaluationMarkdown(summary: ExternalEvaluationSummary): string {
  const agg = summary.aggregateMetrics;
  const lines: string[] = [
    '# NoPretend External Repository Evaluation Report',
    '',
    `> **Generated:** ${summary.generatedAt}  `,
    `> **Benchmark Scope:** \`${summary.benchmarkSeparation}\` (kept strictly separate from synthetic Phase 1 & Phase 3.1 suites)  `,
    `> **Repositories Evaluated:** ${summary.repositoriesEvaluated}`,
    '',
    '## Aggregate Metrics',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Files Scanned | ${agg.totalFilesScanned} |`,
    `| Total Findings | ${agg.totalFindings} (TP=${agg.truePositives}, FP=${agg.falsePositives}, FN=${agg.falseNegatives}) |`,
    `| Static Precision | ${agg.overallPrecision !== null ? `${(agg.overallPrecision * 100).toFixed(1)}%` : 'N/A'} |`,
    `| Static Recall (inspected findings ground truth) | ${agg.overallRecall !== null ? `${(agg.overallRecall * 100).toFixed(1)}%` : 'N/A'} |`,
    `| False-Positive Rate (per finding / per file) | ${agg.overallFalsePositiveRatePerFinding !== null ? `${(agg.overallFalsePositiveRatePerFinding * 100).toFixed(1)}%` : 'N/A'} / ${(agg.overallFalsePositiveRatePerFile * 100).toFixed(2)}% |`,
    `| Feature Graph Relationship Accuracy | ${(agg.featureGraphRelationshipAccuracy * 100).toFixed(1)}% |`,
    `| Runtime Classification Accuracy | ${agg.runtimeClassificationAccuracy !== null ? `${(agg.runtimeClassificationAccuracy * 100).toFixed(1)}%` : 'N/A'} |`,
    `| Persistence Classification Accuracy | ${agg.persistenceClassificationAccuracy !== null ? `${(agg.persistenceClassificationAccuracy * 100).toFixed(1)}%` : 'N/A'} |`,
    `| Repair Outcome Accuracy | ${(agg.repairOutcomeAccuracy * 100).toFixed(1)}% |`,
    `| Total Static Scan Duration | ${agg.totalScanDurationMs}ms |`,
    `| Peak Process RSS Observed | ${agg.maxRssMb} MB |`,
    '',
    '## Per-Repository Results',
    '',
    '| Repository | Category | License | Commit | Files | Findings (TP/FP) | Precision | Scan (ms) | Graph Edges (Conf/Inf/Miss) | Runtime Accuracy | Repair Outcome |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const r of summary.repositories) {
    const prec =
      r.staticMetrics.precision !== null ? `${(r.staticMetrics.precision * 100).toFixed(1)}%` : 'N/A (0 findings)';
    const rtAcc =
      r.runtimeMetrics.runtimeClassificationAccuracy !== null
        ? `${(r.runtimeMetrics.runtimeClassificationAccuracy * 100).toFixed(1)}% (${r.runtimeMetrics.totalScenarios} blocked)`
        : 'N/A';
    lines.push(
      `| [${r.name}](${r.url}) | ${r.category} | ${r.license} | \`${r.pinnedCommit}\` | ${r.filesScanned} | ${r.staticMetrics.totalDetected} (${r.staticMetrics.truePositives}/${r.staticMetrics.falsePositives}) | ${prec} | ${r.scanDurationMs}ms | ${r.featureGraphMetrics.confirmedEdges}/${r.featureGraphMetrics.inferredEdges}/${r.featureGraphMetrics.missingEvidenceCount} | ${rtAcc} | \`${r.repairMetrics.verificationStatus}\` |`,
    );
  }

  lines.push('');
  lines.push('## Per-Detector Precision');
  lines.push('');
  lines.push('| Detector | Detected | True Positives | False Positives | Precision |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const dm of summary.perDetectorMetrics) {
    lines.push(
      `| \`${dm.detector}\` | ${dm.detected} | ${dm.truePositives} | ${dm.falsePositives} | ${dm.precision !== null ? `${(dm.precision * 100).toFixed(1)}%` : 'N/A (0 findings)'} |`,
    );
  }
  lines.push('');
  lines.push('## Notes & Methodology');
  lines.push('');
  lines.push(
    '- All external repositories were cloned shallowly read-only and never modified or installed.',
  );
  lines.push(
    '- Precision and false-positive rates reflect manual source inspection of every flagged finding in these real codebases, intentionally retaining false positives (e.g., crawl-delay `setTimeout` helpers or server-action `SubmitButton` wrappers) without curve-fitting.',
  );
  lines.push(
    '- Recall measures detected items over inspected ground-truth defects (`TP / (TP + FN)`); exhaustive line-by-line auditing of every unflagged file across ~700 external source files is not claimed.',
  );
  lines.push('');

  return lines.join('\n');
}
