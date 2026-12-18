import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { RealityAuditEngine } from '../src/scanner/engine.js';
import type { Finding, ScanResult } from '../src/types/index.js';
import {
  type DetectorGroup,
  LABELED_EVALUATION_CASES,
  type LabeledEvaluationCase
} from './cases/labeled-cases.js';

export interface CaseEvaluationOutcome {
  id: string;
  title: string;
  category: string;
  detectorGroup: DetectorGroup;
  shouldReport: boolean;
  passed: boolean;
  outcomeType: 'TP' | 'TN' | 'FP' | 'FN';
  expected: {
    classification: string | null;
    ruleId: string | null;
    severity: string | null;
    confidence: string | null;
  };
  actualFindings: Array<{
    ruleId: string;
    classification: string;
    severity: string;
    confidence: string;
    filePath: string;
    line: number;
  }>;
  failureReason?: string;
}

export interface DetectorGroupMetrics {
  detectorGroup: DetectorGroup;
  totalCases: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  trueNegatives: number;
  precision: number;
  recall: number;
}

export interface FixtureRegressionCheck {
  fixture: string;
  passed: boolean;
  totalFindings: number;
  baselineTotalFindings?: number;
  missingExpected: string[];
  unexpectedFindings: string[];
}

export interface EvaluationSummaryReport {
  timestamp: string;
  totalCases: number;
  positiveCases: number;
  negativeCases: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  trueNegatives: number;
  precision: number;
  recall: number;
  passed: boolean;
  resultsByDetector: DetectorGroupMetrics[];
  fixtureChecks: FixtureRegressionCheck[];
  failures: CaseEvaluationOutcome[];
  cases: CaseEvaluationOutcome[];
  limitations: string[];
}

export async function runEvaluationBenchmark(rootDir: string): Promise<EvaluationSummaryReport> {
  const engine = new RealityAuditEngine();
  const outcomes: CaseEvaluationOutcome[] = [];

  for (const testCase of LABELED_EVALUATION_CASES) {
    const outcome = await evaluateSingleCase(engine, testCase);
    outcomes.push(outcome);
  }

  const truePositives = outcomes.filter((o) => o.outcomeType === 'TP').length;
  const falsePositives = outcomes.filter((o) => o.outcomeType === 'FP').length;
  const falseNegatives = outcomes.filter((o) => o.outcomeType === 'FN').length;
  const trueNegatives = outcomes.filter((o) => o.outcomeType === 'TN').length;

  const precision = computeRate(truePositives, truePositives + falsePositives);
  const recall = computeRate(truePositives, truePositives + falseNegatives);

  const detectorGroups: DetectorGroup[] = [
    'mock-data',
    'hardcoded-data',
    'placeholder-action',
    'simulated-success',
    'client-only-state'
  ];

  const resultsByDetector: DetectorGroupMetrics[] = detectorGroups.map((group) => {
    const subset = outcomes.filter((o) => o.detectorGroup === group);
    const tp = subset.filter((o) => o.outcomeType === 'TP').length;
    const fp = subset.filter((o) => o.outcomeType === 'FP').length;
    const fn = subset.filter((o) => o.outcomeType === 'FN').length;
    const tn = subset.filter((o) => o.outcomeType === 'TN').length;

    return {
      detectorGroup: group,
      totalCases: subset.length,
      truePositives: tp,
      falsePositives: fp,
      falseNegatives: fn,
      trueNegatives: tn,
      precision: computeRate(tp, tp + fp),
      recall: computeRate(tp, tp + fn)
    };
  });

  const fixtureChecks = await verifyFixturesAgainstBaseline(engine, rootDir);
  const failures = outcomes.filter((o) => !o.passed);
  const allFixturesPassed = fixtureChecks.every((fc) => fc.passed);
  const passed = failures.length === 0 && allFixturesPassed;

  return {
    timestamp: new Date().toISOString(),
    totalCases: outcomes.length,
    positiveCases: outcomes.filter((o) => o.shouldReport).length,
    negativeCases: outcomes.filter((o) => !o.shouldReport).length,
    truePositives,
    falsePositives,
    falseNegatives,
    trueNegatives,
    precision,
    recall,
    passed,
    resultsByDetector,
    fixtureChecks,
    failures,
    cases: outcomes,
    limitations: [
      'Precision and recall metrics reflect performance on the curated 54-case synthetic evaluation benchmark and two sample fixtures only; they do not establish production accuracy on unseen real-world repositories.',
      'Static analysis inspects TypeScript/JavaScript ASTs without executing runtime network requests, state stores, or database queries.',
      'Cross-file persistence tracing is currently bounded to 1-hop imported helpers and prop callbacks within components.'
    ]
  };
}

async function evaluateSingleCase(
  engine: RealityAuditEngine,
  testCase: LabeledEvaluationCase
): Promise<CaseEvaluationOutcome> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), `nopretend-eval-${testCase.id}-`));
  try {
    for (const file of testCase.files) {
      const dest = path.join(tempDir, file.path);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, file.content, 'utf8');
    }

    const scanResult = await engine.scan({ targetPath: tempDir });
    const actualFindings = scanResult.findings.map((f) => ({
      ruleId: f.ruleId,
      classification: f.classification,
      severity: f.severity,
      confidence: f.confidence,
      filePath: f.filePath,
      line: f.line
    }));

    if (testCase.shouldReport) {
      const matched = scanResult.findings.find(
        (f: Finding) =>
          f.ruleId === testCase.expectedRuleId &&
          f.classification === testCase.expectedClassification &&
          f.severity === testCase.expectedSeverity &&
          f.confidence === testCase.expectedConfidence
      );

      if (matched) {
        return {
          id: testCase.id,
          title: testCase.title,
          category: testCase.category,
          detectorGroup: testCase.detectorGroup,
          shouldReport: true,
          passed: true,
          outcomeType: 'TP',
          expected: {
            classification: testCase.expectedClassification,
            ruleId: testCase.expectedRuleId,
            severity: testCase.expectedSeverity,
            confidence: testCase.expectedConfidence
          },
          actualFindings
        };
      }

      const reason =
        actualFindings.length === 0
          ? `Expected ${testCase.expectedRuleId} (${testCase.expectedClassification}, ${testCase.expectedSeverity}/${testCase.expectedConfidence}) but 0 findings were reported.`
          : `Expected ${testCase.expectedRuleId} (${testCase.expectedClassification}, ${testCase.expectedSeverity}/${testCase.expectedConfidence}) but got: ${actualFindings
              .map((a) => `${a.ruleId} (${a.classification}, ${a.severity}/${a.confidence})`)
              .join(', ')}`;

      return {
        id: testCase.id,
        title: testCase.title,
        category: testCase.category,
        detectorGroup: testCase.detectorGroup,
        shouldReport: true,
        passed: false,
        outcomeType: 'FN',
        expected: {
          classification: testCase.expectedClassification,
          ruleId: testCase.expectedRuleId,
          severity: testCase.expectedSeverity,
          confidence: testCase.expectedConfidence
        },
        actualFindings,
        failureReason: reason
      };
    }

    if (actualFindings.length === 0) {
      return {
        id: testCase.id,
        title: testCase.title,
        category: testCase.category,
        detectorGroup: testCase.detectorGroup,
        shouldReport: false,
        passed: true,
        outcomeType: 'TN',
        expected: {
          classification: null,
          ruleId: null,
          severity: null,
          confidence: null
        },
        actualFindings
      };
    }

    return {
      id: testCase.id,
      title: testCase.title,
      category: testCase.category,
      detectorGroup: testCase.detectorGroup,
      shouldReport: false,
      passed: false,
      outcomeType: 'FP',
      expected: {
        classification: null,
        ruleId: null,
        severity: null,
        confidence: null
      },
      actualFindings,
      failureReason: `False positive: expected 0 findings but got ${actualFindings
        .map((a) => `${a.ruleId} (${a.classification}) at ${a.filePath}:${a.line}`)
        .join('; ')}`
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

async function verifyFixturesAgainstBaseline(
  engine: RealityAuditEngine,
  rootDir: string
): Promise<FixtureRegressionCheck[]> {
  const checks: FixtureRegressionCheck[] = [];

  for (const fixtureName of ['suspicious-app', 'legitimate-app']) {
    const fixturePath = path.join(rootDir, 'fixtures', fixtureName);
    const scanResult = await engine.scan({ targetPath: fixturePath });

    const expectedRaw = await fs.readFile(
      path.join(fixturePath, 'expected-findings.json'),
      'utf8'
    );
    const { expectedFindings } = JSON.parse(expectedRaw) as {
      expectedFindings: Array<{
        ruleId: string;
        classification: string;
        filePath: string;
        line: number;
      }>;
    };

    let baselineTotalFindings: number | undefined;
    try {
      const baselineRaw = await fs.readFile(
        path.join(rootDir, 'evaluation/baseline', `${fixtureName}.json`),
        'utf8'
      );
      const baselineParsed = JSON.parse(baselineRaw) as ScanResult;
      baselineTotalFindings = baselineParsed.summary.totalFindings;
    } catch {
      baselineTotalFindings = undefined;
    }

    const missingExpected: string[] = [];
    for (const exp of expectedFindings) {
      const found = scanResult.findings.some(
        (f) =>
          f.ruleId === exp.ruleId &&
          f.classification === exp.classification &&
          f.filePath === exp.filePath &&
          f.line === exp.line
      );
      if (!found) {
        missingExpected.push(`${exp.ruleId} @ ${exp.filePath}:${exp.line}`);
      }
    }

    const unexpectedFindings: string[] = [];
    if (fixtureName === 'legitimate-app' && scanResult.findings.length > 0) {
      for (const f of scanResult.findings) {
        unexpectedFindings.push(`${f.ruleId} @ ${f.filePath}:${f.line}`);
      }
    }

    checks.push({
      fixture: fixtureName,
      passed:
        scanResult.errors.length === 0 &&
        missingExpected.length === 0 &&
        unexpectedFindings.length === 0,
      totalFindings: scanResult.summary.totalFindings,
      baselineTotalFindings,
      missingExpected,
      unexpectedFindings
    });
  }

  return checks;
}

export function formatEvaluationMarkdown(report: EvaluationSummaryReport): string {
  const lines: string[] = [];

  lines.push('# NoPretend Evaluation Benchmark Report');
  lines.push('');
  lines.push(`> **Timestamp:** ${report.timestamp}  `);
  lines.push(`> **Status:** ${report.passed ? 'PASSED' : 'FAILED'}`);
  lines.push('');
  lines.push('## Overall Benchmark Metrics');
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('| --- | ---: |');
  lines.push(`| Total Labeled Cases | ${report.totalCases} (${report.positiveCases} positive, ${report.negativeCases} negative) |`);
  lines.push(`| True Positives (TP) | ${report.truePositives} |`);
  lines.push(`| True Negatives (TN) | ${report.trueNegatives} |`);
  lines.push(`| False Positives (FP) | ${report.falsePositives} |`);
  lines.push(`| False Negatives (FN) | ${report.falseNegatives} |`);
  lines.push(`| Precision | ${(report.precision * 100).toFixed(1)}% |`);
  lines.push(`| Recall | ${(report.recall * 100).toFixed(1)}% |`);
  lines.push('');
  lines.push('## Results Grouped by Detector');
  lines.push('');
  lines.push('| Detector | Cases | TP | TN | FP | FN | Precision | Recall |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const row of report.resultsByDetector) {
    lines.push(
      `| \`${row.detectorGroup}\` | ${row.totalCases} | ${row.truePositives} | ${row.trueNegatives} | ${row.falsePositives} | ${row.falseNegatives} | ${(row.precision * 100).toFixed(1)}% | ${(row.recall * 100).toFixed(1)}% |`
    );
  }
  lines.push('');
  lines.push('## Demo Fixture Regression Checks');
  lines.push('');
  lines.push('| Fixture | Status | Findings | Baseline | Missing Expected | Unexpected |');
  lines.push('| --- | --- | ---: | ---: | ---: | ---: |');
  for (const fc of report.fixtureChecks) {
    lines.push(
      `| \`${fc.fixture}\` | ${fc.passed ? 'PASS' : 'FAIL'} | ${fc.totalFindings} | ${fc.baselineTotalFindings ?? 'N/A'} | ${fc.missingExpected.length} | ${fc.unexpectedFindings.length} |`
    );
  }
  lines.push('');

  if (report.failures.length > 0) {
    lines.push('## Failures & Regressions');
    lines.push('');
    for (const fail of report.failures) {
      lines.push(`- **${fail.id}** (${fail.title}): ${fail.failureReason}`);
    }
    lines.push('');
  }

  lines.push('## Limitations');
  lines.push('');
  for (const lim of report.limitations) {
    lines.push(`- ${lim}`);
  }
  lines.push('');

  return lines.join('\n');
}

function computeRate(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Number((numerator / denominator).toFixed(4));
}
