import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LABELED_EVALUATION_CASES } from '../../evaluation/cases/labeled-cases.js';
import { runEvaluationBenchmark } from '../../evaluation/runner.js';

const ROOT_DIR = path.resolve(import.meta.dirname, '../..');

describe('Evaluation Benchmark Suite', () => {
  it('contains at least 50 independently labeled cases covering all 5 detectors', () => {
    expect(LABELED_EVALUATION_CASES.length).toBeGreaterThanOrEqual(50);

    const groups = new Set(LABELED_EVALUATION_CASES.map((c) => c.detectorGroup));
    expect(groups.has('mock-data')).toBe(true);
    expect(groups.has('hardcoded-data')).toBe(true);
    expect(groups.has('placeholder-action')).toBe(true);
    expect(groups.has('simulated-success')).toBe(true);
    expect(groups.has('client-only-state')).toBe(true);

    // Every case must explicitly document expected labels and whether it should be reported
    for (const c of LABELED_EVALUATION_CASES) {
      expect(typeof c.shouldReport).toBe('boolean');
      if (c.shouldReport) {
        expect(c.expectedClassification).toBeTruthy();
        expect(c.expectedRuleId).toBeTruthy();
        expect(c.expectedSeverity).toBeTruthy();
        expect(c.expectedConfidence).toBeTruthy();
      } else {
        expect(c.expectedClassification).toBeNull();
        expect(c.expectedRuleId).toBeNull();
        expect(c.expectedSeverity).toBeNull();
        expect(c.expectedConfidence).toBeNull();
      }
    }
  });

  it('passes all evaluation assertions with zero false positives and zero regressions', async () => {
    const report = await runEvaluationBenchmark(ROOT_DIR);

    expect(report.failures).toHaveLength(0);
    expect(report.falsePositives).toBe(0);
    expect(report.falseNegatives).toBe(0);
    expect(report.passed).toBe(true);
    expect(report.fixtureChecks.every((fc) => fc.passed)).toBe(true);
  });
});
