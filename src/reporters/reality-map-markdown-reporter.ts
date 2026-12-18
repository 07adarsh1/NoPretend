import type {
  FeatureEdge,
  FeatureNode,
  FeatureRealityEntry,
  FeatureRealityMapResult
} from '../types/feature-map.js';

export function formatRealityMapMarkdown(result: FeatureRealityMapResult): string {
  const lines: string[] = [];
  const { summary, features, unassignedFindings, limitations } = result;

  lines.push('# NoPretend Feature Reality Map Report');
  lines.push('');
  lines.push(`> **Target:** \`${result.targetPath}\`  `);
  lines.push(`> **Schema Version:** \`${result.schemaVersion}\`  `);
  lines.push(`> **Generated:** ${result.timestamp}  `);
  lines.push(`> **Engine:** NoPretend v${result.tool.version} (${result.tool.phase})`);
  lines.push('');

  lines.push('## 1. Executive Summary');
  lines.push('');
  lines.push(
    `Discovered **${summary.totalFeatures}** feature candidate(s) across **${summary.totalNodes}** graph node(s) and **${summary.totalEdges}** relationship edge(s) in **${summary.durationMs}ms**.`
  );
  lines.push('');
  lines.push('| Metric | Count |');
  lines.push('| --- | ---: |');
  lines.push(`| Feature Candidates | ${summary.totalFeatures} |`);
  lines.push(`| Graph Nodes | ${summary.totalNodes} |`);
  lines.push(`| Graph Edges | ${summary.totalEdges} |`);
  lines.push(`| Confirmed Static Relationships | ${summary.confirmedEdges} |`);
  lines.push(`| Inferred Static Relationships | ${summary.inferredEdges} |`);
  lines.push(`| Runtime-Unverified Relationships | ${summary.runtimeUnverifiedEdges} |`);
  lines.push(`| Missing Evidence Gaps | ${summary.missingEvidenceCount} |`);
  lines.push(`| Static Detector Findings | ${summary.totalFindings} |`);
  lines.push('');
  lines.push(
    '> **Important:** This report reconstructs static source-code evidence only. It does **not** assign arbitrary trust scores or declare any feature production-ready.'
  );
  lines.push('');

  lines.push('## 2. Discovered Features');
  lines.push('');

  if (features.length === 0) {
    lines.push('_No feature candidates were discovered in the target repository._');
    lines.push('');
  } else {
    for (const feature of features) {
      lines.push(...formatSingleFeatureMarkdown(feature, result.graph.nodes));
    }
  }

  if (unassignedFindings.length > 0) {
    lines.push('## 3. Unassigned Detector Findings');
    lines.push('');
    for (const f of unassignedFindings) {
      lines.push(
        `- **[\`${f.ruleId}\`]** \`${f.classification}\` (\`${f.severity}\` / \`${f.confidence}\`) at \`${f.filePath}:${f.line}\` — ${f.explanation}`
      );
    }
    lines.push('');
  }

  const limSection = unassignedFindings.length > 0 ? '4' : '3';
  lines.push(`## ${limSection}. Limitations & Verification Scope`);
  lines.push('');
  for (const lim of limitations) {
    lines.push(`- ${lim}`);
  }
  lines.push('');

  return lines.join('\n');
}

export function formatSingleFeatureMarkdown(
  feature: FeatureRealityEntry,
  allNodes: FeatureNode[]
): string[] {
  const nodeById = new Map(allNodes.map((n) => [n.id, n]));
  const lines: string[] = [];

  lines.push(`### ${feature.name} (\`${feature.id}\`)`);
  lines.push('');

  if (feature.chainSummary.length > 0) {
    lines.push('**Reconstructed Implementation Flow:**');
    lines.push('');
    lines.push(`\`${feature.chainSummary.join(' ')}\``);
    lines.push('');
  }

  lines.push(...renderNodeSection('Related Pages & Components', [...feature.relatedPages, ...feature.relatedComponents, ...feature.forms]));
  lines.push(...renderNodeSection('Event Handlers', feature.handlers));
  lines.push(...renderNodeSection('API Clients & Routes', [...feature.apiClients, ...feature.apiRoutes]));
  lines.push(...renderNodeSection('Backend Services', feature.services));
  lines.push(
    ...renderNodeSection('Data Sources & Persistence Operations', [
      ...feature.databaseOperations,
      ...feature.databaseModels,
      ...feature.externalIntegrations,
      ...feature.dataSources
    ])
  );

  lines.push('**Confirmed Relationships (`CONFIRMED_STATIC`):**');
  lines.push('');
  if (feature.confirmedRelationships.length === 0) {
    lines.push('- _None detected._');
  } else {
    for (const e of feature.confirmedRelationships) {
      lines.push(`- ${formatEdgeLine(e, nodeById)}`);
    }
  }
  lines.push('');

  lines.push('**Inferred Relationships (`INFERRED_STATIC`):**');
  lines.push('');
  if (feature.inferredRelationships.length === 0) {
    lines.push('- _None._');
  } else {
    for (const e of feature.inferredRelationships) {
      lines.push(`- ${formatEdgeLine(e, nodeById)}`);
    }
  }
  lines.push('');

  lines.push('**Missing Evidence (`MISSING_EVIDENCE`):**');
  lines.push('');
  if (feature.missingEvidence.length === 0) {
    lines.push('- _No static chain breaks identified._');
  } else {
    for (const m of feature.missingEvidence) {
      lines.push(
        `- \`${m.nodeLabel}\` expected \`${m.expectedRelationship} -> ${m.expectedTargetType}\` (\`${m.location.filePath}:${m.location.line}\`): ${m.reason}`
      );
    }
  }
  lines.push('');

  lines.push('**Existing Detector Findings:**');
  lines.push('');
  if (feature.findings.length === 0) {
    lines.push('- _No static detector findings linked to this feature._');
  } else {
    for (const f of feature.findings) {
      lines.push(
        `- **[\`${f.ruleId}\`]** \`${f.classification}\` | Severity: \`${f.severity}\` | Confidence: \`${f.confidence}\` at \`${f.filePath}:${f.line}\``
      );
      lines.push(`  - ${f.explanation}`);
      lines.push(`  - Evidence: \`${f.evidence}\``);
    }
  }
  lines.push('');

  lines.push('**Runtime Verification Requirements (`RUNTIME_UNVERIFIED`):**');
  lines.push('');
  for (const req of feature.runtimeVerificationRequirements) {
    lines.push(`- ${req}`);
  }
  lines.push('');

  return lines;
}

function renderNodeSection(title: string, nodes: FeatureNode[]): string[] {
  const lines: string[] = [];
  lines.push(`**${title}:**`);
  lines.push('');
  if (nodes.length === 0) {
    lines.push('- _None detected._');
  } else {
    for (const n of nodes) {
      lines.push(
        `- \`${n.symbolName}\` (\`${n.type}\`) — \`${n.filePath}:${n.startLine}-${n.endLine}\``
      );
    }
  }
  lines.push('');
  return lines;
}

function formatEdgeLine(edge: FeatureEdge, nodeById: Map<string, FeatureNode>): string {
  const src = nodeById.get(edge.source)?.symbolName ?? edge.source;
  const dst = nodeById.get(edge.target)?.symbolName ?? edge.target;
  return `\`${src}\` --\`${edge.relationship}\`--> \`${dst}\` (\`${edge.resolutionStatus}\`, confidence: \`${edge.confidence}\`, at \`${edge.evidenceLocation.filePath}:${edge.evidenceLocation.line}\`)`;
}
