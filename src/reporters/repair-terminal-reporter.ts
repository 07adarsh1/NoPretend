import type { RepairExecutionReport, RepairPlanBundle } from '../repair/repair-schema.js';

export function formatRepairPlanTerminal(bundle: RepairPlanBundle): string {
  const lines: string[] = [];
  lines.push('');
  lines.push(`NoPretend Repair Planner v${bundle.tool.version} (${bundle.defaultBehavior})`);
  lines.push(`Target: ${bundle.targetPath}`);
  lines.push(
    `Proposals: ${bundle.summary.totalProposals} | Sensitive: ${bundle.summary.sensitiveProposalsCount}`
  );
  lines.push('');

  for (const p of bundle.proposals) {
    lines.push(
      `  [${p.approvalStatus}] ${p.repairId} (${p.affectedFeature.name}) — risk: ${p.riskLevel}, rootCause: ${p.rootCause.status}`
    );
    lines.push(`    Summary: ${p.rootCause.summary}`);
    lines.push(
      `    Findings: ${p.relatedFindingIds.join(', ') || 'none'} | Files: ${p.filesPotentiallyAffected.join(', ')}`
    );
    if (p.sensitiveDomains.length > 0) {
      lines.push(`    Sensitive confirmation required: ${p.sensitiveDomains.join(', ')}`);
    }
  }
  lines.push('');
  lines.push('Note: Default mode is PLAN_ONLY. No application files were modified.');
  lines.push('');
  return lines.join('\n');
}

export function formatRepairExecutionTerminal(report: RepairExecutionReport): string {
  const lines: string[] = [];
  lines.push('');
  lines.push(`NoPretend Repair Execution (${report.repairId})`);
  lines.push(`Status: ${report.approvalStatus} | Applied: ${report.applied} | RolledBack: ${report.rolledBack}`);
  if (report.error) {
    lines.push(`Error: ${report.error}`);
  }
  if (report.verification) {
    lines.push(`Verification: ${report.verification.status} — ${report.verification.reason}`);
    lines.push(`Files changed: ${report.verification.filesChanged.join(', ') || 'none'}`);
  }
  lines.push('');
  return lines.join('\n');
}
