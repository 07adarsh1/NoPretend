import type { FeatureRealityMapResult } from '../types/feature-map.js';

export function formatGraphJsonReport(
  result: FeatureRealityMapResult,
  graphOnly = false
): string {
  if (graphOnly) {
    return JSON.stringify(
      {
        schemaVersion: result.schemaVersion,
        tool: result.tool,
        targetPath: result.targetPath,
        timestamp: result.timestamp,
        graph: result.graph
      },
      null,
      2
    );
  }
  return JSON.stringify(result, null, 2);
}
