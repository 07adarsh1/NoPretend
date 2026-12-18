import type { RepairExecutionReport, RepairPlanBundle } from '../repair/repair-schema.js';

export function formatRepairPlanMarkdown(bundle: RepairPlanBundle): string {
  const lines: string[] = [];

  lines.push('# NoPretend Repair Plan Report');
  lines.push('');
  lines.push(`> **Target:** \`${bundle.targetPath}\`  `);
  lines.push(`> **Schema Version:** \`${bundle.schemaVersion}\`  `);
  lines.push(`> **Default Mode:** \`${bundle.defaultBehavior}\` (no code modified)  `);
  lines.push(`> **Generated:** ${bundle.timestamp}`);
  lines.push('');

  lines.push('## 1. Plan Summary');
  lines.push('');
  lines.push(`- **Total Proposed Repair Tasks:** ${bundle.summary.totalProposals}`);
  lines.push(`- **Sensitive-Domain Tasks:** ${bundle.summary.sensitiveProposalsCount}`);
  lines.push(
    `- **By Approval Status:** PLAN_ONLY=${bundle.summary.byApprovalStatus.PLAN_ONLY}, APPROVAL_REQUIRED=${bundle.summary.byApprovalStatus.APPROVAL_REQUIRED}, APPROVED=${bundle.summary.byApprovalStatus.APPROVED}, REJECTED=${bundle.summary.byApprovalStatus.REJECTED}, CANCELLED=${bundle.summary.byApprovalStatus.CANCELLED}`
  );
  lines.push('');

  lines.push('## 2. Proposed Repairs');
  lines.push('');
  if (bundle.proposals.length === 0) {
    lines.push('_No repair proposals generated._');
  } else {
    for (const p of bundle.proposals) {
      lines.push(`### [\`${p.repairId}\`] ${p.affectedFeature.name}`);
      lines.push('');
      lines.push(
        `- **Approval Status:** \`${p.approvalStatus}\` | **Risk:** \`${p.riskLevel}\` | **Root Cause Status:** \`${p.rootCause.status}\``
      );
      lines.push(
        `- **Related Findings:** ${p.relatedFindingIds.length > 0 ? p.relatedFindingIds.map((id) => `\`${id}\``).join(', ') : '_None_'}`
      );
      lines.push(
        `- **Sensitive Domains:** ${p.sensitiveDomains.length > 0 ? p.sensitiveDomains.map((d) => `\`${d}\``).join(', ') : '_None_'}`
      );
      lines.push(`- **Root-Cause Summary:** ${p.rootCause.summary}`);
      lines.push(`- **Root-Cause Reasoning:** ${p.rootCause.reasoning}`);
      lines.push(`- **Expected Result:** ${p.expectedResult}`);
      lines.push(`- **Files Potentially Affected:** ${p.filesPotentiallyAffected.map((f) => `\`${f}\``).join(', ')}`);
      lines.push('');
      lines.push('**Proposed Changes:**');
      for (const ch of p.proposedChanges) {
        lines.push(`- \`${ch.filePath}\` (\`${ch.changeType}\`): ${ch.description}`);
      }
      lines.push('');
      lines.push('**Required Approvals:**');
      for (const req of p.requiredApprovals) {
        lines.push(`- ${req}`);
      }
      lines.push('');
      lines.push('**Verification Scenarios:**');
      for (const v of p.verificationScenarios) {
        lines.push(`- \`${v}\``);
      }
      lines.push('');
      lines.push('**Potential Regressions:**');
      for (const r of p.potentialRegressions) {
        lines.push(`- ${r}`);
      }
      lines.push('');
    }
  }

  lines.push('## 3. Limitations & Safety Boundaries');
  lines.push('');
  for (const lim of bundle.limitations) {
    lines.push(`- ${lim}`);
  }
  lines.push('');

  return lines.join('\n');
}

export function formatRepairExecutionMarkdown(report: RepairExecutionReport): string {
  const lines: string[] = [];

  lines.push('# NoPretend Repair Execution Report');
  lines.push('');
  lines.push(`> **Target:** \`${report.targetPath}\`  `);
  lines.push(`> **Repair ID:** \`${report.repairId}\`  `);
  lines.push(`> **Approval Status:** \`${report.approvalStatus}\`  `);
  lines.push(`> **Applied:** \`${report.applied}\` | **Rolled Back:** \`${report.rolledBack}\`  `);
  lines.push(`> **Generated:** ${report.timestamp}`);
  lines.push('');

  if (report.gitState) {
    lines.push('## 1. Change Isolation & Git State');
    lines.push('');
    lines.push(`- **Git Repo:** \`${report.gitState.isGitRepo}\``);
    if (report.gitState.originalBranch) {
      lines.push(`- **Original Branch:** \`${report.gitState.originalBranch}\``);
    }
    if (report.gitState.originalCommit) {
      lines.push(`- **Original Commit:** \`${report.gitState.originalCommit}\``);
    }
    lines.push(`- **Uncommitted Changes Present:** \`${report.gitState.hasUncommittedChanges}\``);
    lines.push(`- **Isolation Kind:** \`${report.isolationKind ?? 'none'}\``);
    lines.push('');
  }

  if (report.error) {
    lines.push('## Execution Notice / Error');
    lines.push('');
    lines.push(report.error);
    lines.push('');
  }

  if (report.verification) {
    const v = report.verification;
    lines.push('## 2. Before & After Verification');
    lines.push('');
    lines.push(`- **Verification Status:** \`${v.status}\``);
    lines.push(`- **Summary:** ${v.reason}`);
    lines.push(
      `- **Static Findings:** ${v.before.findingCount} -> ${v.after.findingCount} (resolved: ${v.resolvedFindingIds.length}, remaining: ${v.remainingFindingIds.length}, newly introduced: ${v.newlyIntroducedFindings.length})`
    );
    lines.push(
      `- **Missing Graph Links:** ${v.before.missingEvidenceCount} -> ${v.after.missingEvidenceCount}`
    );
    lines.push(
      `- **Runtime Classification:** \`${v.before.runtimeClassification ?? 'N/A'}\` -> \`${v.after.runtimeClassification ?? 'not-run'}\``
    );
    lines.push(`- **Files Changed:** ${v.filesChanged.map((f) => `\`${f}\``).join(', ') || '_None_'}`);
    lines.push('');
    if (v.newlyIntroducedFindings.length > 0) {
      lines.push('**Newly Introduced Regressions:**');
      for (const nf of v.newlyIntroducedFindings) {
        lines.push(`- [\`${nf.ruleId}\`] \`${nf.filePath}:${nf.line}\` — ${nf.explanation}`);
      }
      lines.push('');
    }
  }

  lines.push('## 3. Limitations');
  lines.push('');
  for (const lim of report.limitations) {
    lines.push(`- ${lim}`);
  }
  lines.push('');

  return lines.join('\n');
}
