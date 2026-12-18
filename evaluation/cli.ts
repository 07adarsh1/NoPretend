import fs from 'node:fs/promises';
import path from 'node:path';
import { formatEvaluationMarkdown, runEvaluationBenchmark } from './runner.js';

async function main(): Promise<void> {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const report = await runEvaluationBenchmark(rootDir);

  const resultsDir = path.join(rootDir, 'evaluation', 'results');
  await fs.mkdir(resultsDir, { recursive: true });

  const jsonPath = path.join(resultsDir, 'latest-eval.json');
  const mdPath = path.join(resultsDir, 'latest-eval.md');

  await fs.writeFile(jsonPath, JSON.stringify(report, null, 2), 'utf8');
  await fs.writeFile(mdPath, formatEvaluationMarkdown(report), 'utf8');

  console.log('');
  console.log(`NoPretend Evaluation Benchmark (${report.totalCases} labeled cases)`);
  console.log(`Status: ${report.passed ? 'PASSED' : 'FAILED'}`);
  console.log(
    `TP: ${report.truePositives} | TN: ${report.trueNegatives} | FP: ${report.falsePositives} | FN: ${report.falseNegatives} | Precision: ${(report.precision * 100).toFixed(1)}% | Recall: ${(report.recall * 100).toFixed(1)}%`
  );
  console.log('');
  for (const row of report.resultsByDetector) {
    console.log(
      `  - ${row.detectorGroup.padEnd(20)} cases=${row.totalCases} TP=${row.truePositives} TN=${row.trueNegatives} FP=${row.falsePositives} FN=${row.falseNegatives} P=${(row.precision * 100).toFixed(1)}% R=${(row.recall * 100).toFixed(1)}%`
    );
  }
  console.log('');
  for (const fc of report.fixtureChecks) {
    console.log(
      `  - fixture/${fc.fixture}: ${fc.passed ? 'PASS' : 'FAIL'} (findings=${fc.totalFindings}, baseline=${fc.baselineTotalFindings ?? 'N/A'})`
    );
    if (fc.missingExpected.length > 0) {
      console.error(`    Missing expected: ${fc.missingExpected.join(', ')}`);
    }
    if (fc.unexpectedFindings.length > 0) {
      console.error(`    Unexpected findings: ${fc.unexpectedFindings.join(', ')}`);
    }
  }

  if (report.failures.length > 0) {
    console.error('');
    console.error(`Failed cases (${report.failures.length}):`);
    for (const fail of report.failures) {
      console.error(`  [${fail.id}] ${fail.title}: ${fail.failureReason}`);
    }
  }

  console.log('');
  console.log(`Evaluation JSON written to ${jsonPath}`);
  console.log(`Evaluation Markdown written to ${mdPath}`);
  console.log('');

  if (!report.passed) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`Evaluation runner failed: ${(err as Error).message}`);
  process.exitCode = 1;
});
