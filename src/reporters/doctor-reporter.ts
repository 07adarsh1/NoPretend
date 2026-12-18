import type { DoctorReport } from '../doctor/doctor-engine.js';

export function formatDoctorTerminal(report: DoctorReport): string {
  const lines: string[] = [];

  lines.push('');
  lines.push(`NoPretend Doctor v${report.tool.version} (${report.mode})`);
  lines.push(`Target: ${report.targetPath}`);
  lines.push(
    `Static: ${report.staticSummary.totalFindings} finding(s) across ${report.staticSummary.filesScanned} file(s) | Features: ${report.featureMapSummary.totalFeatures} (confirmed=${report.featureMapSummary.confirmedEdges}, inferred=${report.featureMapSummary.inferredEdges}, missing=${report.featureMapSummary.missingEvidenceCount}) | Repair Plans: ${report.repairSummary.totalProposals} (PLAN_ONLY)`
  );

  if (report.runtimePreflight) {
    const pf = report.runtimePreflight;
    lines.push(
      `Runtime Preflight: env=${pf.environment}, framework=${pf.framework}, playwright=${pf.playwrightAvailable && pf.browserAvailable ? 'ready' : 'unavailable'}, baseUrl=${pf.baseUrl ?? 'unset'}`
    );
    if (pf.blockReasons.length > 0) {
      lines.push(`Preflight Blockers: ${pf.blockReasons.join(' | ')}`);
    }
  } else {
    lines.push('Runtime Preflight: skipped (--static-only / --no-runtime)');
  }
  lines.push('');

  for (const feat of report.features) {
    lines.push(
      `Feature: ${feat.featureName} [${feat.featureId}] (confirmed=${feat.confirmedEdges}, missing=${feat.missingEvidenceCount}, findings=${feat.findings.length})`
    );
    if (feat.findings.length > 0) {
      for (const f of feat.findings) {
        lines.push(
          `  - [${f.severity.toUpperCase()} ${f.classification}] ${f.ruleId} at ${f.filePath}:${f.line} — ${f.explanation}`
        );
      }
    }
    if (feat.scenarios.length > 0) {
      for (const s of feat.scenarios) {
        lines.push(`  - [SCENARIO ${s.status}] ${s.id} (${s.type}, risk=${s.riskLevel}) — ${s.reason}`);
      }
    }
    if (feat.repairProposal) {
      lines.push(
        `  - [REPAIR ${feat.repairProposal.approvalStatus}] ${feat.repairProposal.repairId} (risk=${feat.repairProposal.riskLevel}, cause=${feat.repairProposal.rootCauseStatus})`
      );
    }
    lines.push('');
  }

  if (report.unassignedFindings.length > 0) {
    lines.push(`Unassigned Findings (${report.unassignedFindings.length}):`);
    for (const f of report.unassignedFindings) {
      lines.push(`  - [${f.severity.toUpperCase()} ${f.classification}] ${f.ruleId} at ${f.filePath}:${f.line}`);
    }
    lines.push('');
  }

  lines.push(`Completed in ${report.durationMs}ms (non-destructive diagnostic only; no files modified).`);
  lines.push('');
  return lines.join('\n');
}

export function formatDoctorMarkdown(report: DoctorReport): string {
  const lines: string[] = [];

  lines.push('# NoPretend Doctor Diagnostic Report');
  lines.push('');
  lines.push(`> **Target:** \`${report.targetPath}\`  `);
  lines.push(`> **Mode:** \`${report.mode}\`  `);
  lines.push(`> **Generated:** ${report.timestamp}  `);
  lines.push(`> **Duration:** ${report.durationMs}ms`);
  lines.push('');

  lines.push('## 1. Overview');
  lines.push('');
  lines.push('| Dimension | Summary |');
  lines.push('| --- | --- |');
  lines.push(
    `| Static Audit | ${report.staticSummary.totalFindings} finding(s) across ${report.staticSummary.filesScanned} file(s) |`
  );
  lines.push(
    `| Feature Reality Map | ${report.featureMapSummary.totalFeatures} feature(s), ${report.featureMapSummary.confirmedEdges} confirmed edge(s), ${report.featureMapSummary.missingEvidenceCount} missing link(s) |`
  );
  lines.push(
    `| Runtime Preflight | ${report.runtimePreflight ? `env=${report.runtimePreflight.environment}, playwright=${report.runtimePreflight.playwrightAvailable && report.runtimePreflight.browserAvailable ? 'ready' : 'unavailable'}` : 'Skipped'} |`
  );
  lines.push(
    `| Repair Plans | ${report.repairSummary.totalProposals} proposal(s) (\`${report.repairSummary.defaultBehavior}\`, ${report.repairSummary.sensitiveProposalsCount} sensitive) |`
  );
  lines.push('');

  lines.push('## 2. Findings & Scenarios Grouped by Feature');
  lines.push('');
  for (const feat of report.features) {
    lines.push(`### ${feat.featureName} (\`${feat.featureId}\`)`);
    lines.push('');
    lines.push(
      `- **Graph Evidence:** confirmed=\`${feat.confirmedEdges}\`, inferred=\`${feat.inferredEdges}\`, missing=\`${feat.missingEvidenceCount}\``
    );
    if (feat.findings.length > 0) {
      lines.push('- **Static Findings:**');
      for (const f of feat.findings) {
        lines.push(
          `  - [\`${f.ruleId}\`] \`${f.classification}\` (\`${f.severity}\`/\`${f.confidence}\`) at \`${f.filePath}:${f.line}\` — ${f.explanation}`
        );
      }
    } else {
      lines.push('- **Static Findings:** _None._');
    }
    if (feat.scenarios.length > 0) {
      lines.push('- **Verification Scenarios:**');
      for (const s of feat.scenarios) {
        lines.push(`  - \`${s.status}\` [\`${s.id}\`] (${s.type}, risk=\`${s.riskLevel}\`): ${s.reason}`);
      }
    }
    if (feat.repairProposal) {
      lines.push(
        `- **Repair Plan:** \`${feat.repairProposal.repairId}\` (\`${feat.repairProposal.approvalStatus}\`, risk=\`${feat.repairProposal.riskLevel}\`, rootCause=\`${feat.repairProposal.rootCauseStatus}\`)`
      );
    }
    lines.push('');
  }

  lines.push('## 3. Limitations');
  lines.push('');
  for (const lim of report.limitations) {
    lines.push(`- ${lim}`);
  }
  lines.push('');

  return lines.join('\n');
}
