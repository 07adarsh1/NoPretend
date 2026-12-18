import type {
  FeatureRealityEntry,
  FeatureRealityMapResult
} from '../types/feature-map.js';

export interface RealityMapTerminalOptions {
  writtenReports?: string[];
}

export function formatRealityMapTerminal(
  result: FeatureRealityMapResult,
  options?: RealityMapTerminalOptions
): string {
  const { summary, features } = result;
  const lines: string[] = [];

  lines.push('');
  lines.push(`NoPretend Feature Reality Map v${result.tool.version} (schema ${result.schemaVersion})`);
  lines.push(`Target: ${result.targetPath}`);
  lines.push(
    `Features: ${summary.totalFeatures} | Nodes: ${summary.totalNodes} | Edges: ${summary.totalEdges} | Confirmed: ${summary.confirmedEdges} | Inferred: ${summary.inferredEdges} | Missing Evidence: ${summary.missingEvidenceCount} | Findings: ${summary.totalFindings} (${summary.durationMs}ms)`
  );
  lines.push('');

  if (features.length === 0) {
    lines.push('No feature candidates discovered.');
  } else {
    for (const feature of features) {
      lines.push(...formatFeatureTerminalBlock(feature));
    }
  }

  if (options?.writtenReports && options.writtenReports.length > 0) {
    lines.push('Reports written:');
    for (const p of options.writtenReports) {
      lines.push(`  - ${p}`);
    }
    lines.push('');
  }

  lines.push(
    'Note: Static feature mapping shows source-code evidence only. Confirmed static links still require runtime verification before concluding a feature works end-to-end.'
  );
  lines.push('');

  return lines.join('\n');
}

export function formatFeatureTerminalBlock(feature: FeatureRealityEntry): string[] {
  const lines: string[] = [];
  lines.push(`Feature: ${feature.name} [${feature.id}]`);
  if (feature.chainSummary.length > 0) {
    lines.push(`  Flow: ${feature.chainSummary.join(' ')}`);
  }
  lines.push(
    `  Confirmed: ${feature.confirmedRelationships.length} | Inferred: ${feature.inferredRelationships.length} | Runtime Unverified: ${feature.runtimeUnverifiedRelationships.length} | Missing Evidence: ${feature.missingEvidence.length} | Findings: ${feature.findings.length}`
  );
  if (feature.missingEvidence.length > 0) {
    for (const m of feature.missingEvidence) {
      lines.push(`  [MISSING_EVIDENCE] ${m.location.filePath}:${m.location.line} — ${m.reason}`);
    }
  }
  if (feature.findings.length > 0) {
    for (const f of feature.findings) {
      lines.push(
        `  [${f.severity.toUpperCase()} ${f.classification}] ${f.ruleId} at ${f.filePath}:${f.line} — ${f.explanation}`
      );
    }
  }
  lines.push('');
  return lines;
}
