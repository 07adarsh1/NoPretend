import { evaluateExternalRepositories } from './runner.js';

async function main(): Promise<void> {
  const summary = await evaluateExternalRepositories({ writeReports: true });
  const agg = summary.aggregateMetrics;

  console.log('\nNoPretend External Repository Evaluation');
  console.log(`Repositories Evaluated: ${summary.repositoriesEvaluated}`);
  console.log(`Total Files Scanned:    ${agg.totalFilesScanned}`);
  console.log(
    `Static Precision:       ${agg.overallPrecision !== null ? `${(agg.overallPrecision * 100).toFixed(1)}%` : 'N/A'} (TP=${agg.truePositives}, FP=${agg.falsePositives}, FN=${agg.falseNegatives})`,
  );
  console.log(
    `False-Positive Rate:    ${agg.overallFalsePositiveRatePerFinding !== null ? `${(agg.overallFalsePositiveRatePerFinding * 100).toFixed(1)}%` : 'N/A'} per finding | ${(agg.overallFalsePositiveRatePerFile * 100).toFixed(2)}% per file`,
  );
  console.log(
    `Graph Accuracy:         ${(agg.featureGraphRelationshipAccuracy * 100).toFixed(1)}%`,
  );
  console.log(
    `Runtime Accuracy:       ${agg.runtimeClassificationAccuracy !== null ? `${(agg.runtimeClassificationAccuracy * 100).toFixed(1)}%` : 'N/A'}`,
  );
  console.log(
    `Persistence Accuracy:   ${agg.persistenceClassificationAccuracy !== null ? `${(agg.persistenceClassificationAccuracy * 100).toFixed(1)}%` : 'N/A'}`,
  );
  console.log(`Repair Outcome Acc.:    ${(agg.repairOutcomeAccuracy * 100).toFixed(1)}%`);
  console.log(`Total Scan Duration:    ${agg.totalScanDurationMs}ms | Peak RSS: ${agg.maxRssMb} MB`);
  console.log('Per-Detector Precision:');
  for (const dm of summary.perDetectorMetrics) {
    const pStr = dm.precision !== null ? `${(dm.precision * 100).toFixed(1)}%` : 'N/A';
    console.log(`  - ${dm.detector.padEnd(18)} detected=${dm.detected} TP=${dm.truePositives} FP=${dm.falsePositives} precision=${pStr}`);
  }

  if (!summary.allAssertionsPassed) {
    console.error('\nExternal evaluation assertion failures:');
    for (const f of summary.failures) {
      console.error(`  - ${f}`);
    }
    process.exitCode = 1;
  } else {
    console.log('\nAll external repository evaluation assertions passed.');
  }
}

void main();
