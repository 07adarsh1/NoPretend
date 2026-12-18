import { SEVERITY_RANK } from '../config/defaults.js';
import type { Finding, ResolvedScanConfig } from '../types/index.js';

export function filterAndDeduplicateFindings(
  rawFindings: Finding[],
  config: ResolvedScanConfig
): Finding[] {
  const disabledSet = new Set(config.disabledRules);
  const minRank = SEVERITY_RANK[config.minSeverity];

  // Enforce separation rule: critical severity requires strong (high) confidence evidence
  const normalized = rawFindings.map((f) => {
    if (f.severity === 'critical' && f.confidence !== 'high') {
      return {
        ...f,
        severity: 'high' as const,
        severityRationale: `${f.severityRationale} Downgraded from critical because static evidence confidence is ${f.confidence}.`
      };
    }
    return f;
  });

  // 1. Filter by disabled rules & minimum severity
  const filtered = normalized.filter(
    (f) => !disabledSet.has(f.ruleId) && SEVERITY_RANK[f.severity] >= minRank
  );

  // 2. Deduplicate exact same ruleId + filePath + line
  const byExactKey = new Map<string, Finding>();
  for (const finding of filtered) {
    const key = `${finding.filePath}::${finding.line}::${finding.ruleId}`;
    if (!byExactKey.has(key)) {
      byExactKey.set(key, finding);
    }
  }

  // 3. Enforce maxFindingsPerRulePerFile to avoid flooding
  const perFileRuleCount = new Map<string, number>();
  const capped: Finding[] = [];

  // Sort before capping so higher severity/confidence items are kept first
  const sortedCandidates = [...byExactKey.values()].sort(compareFindings);

  for (const finding of sortedCandidates) {
    const fileRuleKey = `${finding.filePath}::${finding.ruleId}`;
    const current = perFileRuleCount.get(fileRuleKey) ?? 0;
    if (current >= config.maxFindingsPerRulePerFile) {
      continue;
    }
    perFileRuleCount.set(fileRuleKey, current + 1);
    capped.push(finding);
  }

  return capped.sort(compareFindings);
}

export function compareFindings(a: Finding, b: Finding): number {
  const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
  if (sevDiff !== 0) return sevDiff;

  const fileDiff = a.filePath.localeCompare(b.filePath);
  if (fileDiff !== 0) return fileDiff;

  const lineDiff = a.line - b.line;
  if (lineDiff !== 0) return lineDiff;

  return a.ruleId.localeCompare(b.ruleId);
}
