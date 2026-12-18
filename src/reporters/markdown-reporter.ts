import type { Classification, Finding, ScanResult } from '../types/index.js';

const CLASSIFICATION_ORDER: Classification[] = [
  'MOCKED',
  'HARDCODED',
  'PLACEHOLDER',
  'SUSPICIOUS',
  'CLIENT_ONLY',
  'UNVERIFIED'
];

const CLASSIFICATION_DESCRIPTIONS: Record<Classification, string> = {
  MOCKED:
    'Features or endpoints backed by synthetic generators, imported mock/fixture modules, static JSON datasets, or hardcoded auth/payment stubs.',
  HARDCODED:
    'Dashboards, charts, user profiles, or entity collections populated with fixed in-code data instead of live persistence.',
  PLACEHOLDER:
    'Interactive controls or handlers that are empty, console-only, alert-only, permanently disabled, or marked with unimplemented TODOs.',
  SUSPICIOUS:
    'Patterns such as setTimeout()-simulated async delays or success transitions with no detectable backend or storage action.',
  CLIENT_ONLY:
    'Potential client-only mutations (forms, profile saves, local file previews, or in-memory state updates) where no persistence operation was statically detected. Treat as potential issues requiring verification, not proven defects.',
  UNVERIFIED:
    'Findings requiring runtime or external context verification before concluding whether real functionality is wired.'
};

export function formatMarkdownReport(result: ScanResult): string {
  const { summary, findings, errors, warnings } = result;
  const lines: string[] = [];

  lines.push('# NoPretend Reality Audit Report');
  lines.push('');
  lines.push(`> **Target:** \`${result.targetPath}\`  `);
  lines.push(`> **Scanned:** ${result.timestamp}  `);
  lines.push(`> **Engine:** NoPretend v${result.tool.version} (${result.tool.phase})`);
  lines.push('');

  // 1. Executive Summary
  lines.push('## 1. Executive Summary');
  lines.push('');
  lines.push(
    `NoPretend scanned **${summary.filesScanned}** application source file(s) (discovered ${summary.totalFilesDiscovered} total; ignored ${summary.testFilesIgnored} test file(s) and ${summary.demoFilesIgnored} demo/seed file(s)) in **${summary.durationMs}ms**.`
  );
  lines.push('');

  if (summary.totalFindings === 0) {
    lines.push(
      'No suspicious mocked, hardcoded, placeholder, or client-only implementation patterns were flagged under the active rules and severity threshold.'
    );
  } else {
    lines.push(
      `Static analysis identified **${summary.totalFindings}** finding(s) that warrant inspection to verify whether the corresponding user-facing features perform real operations.`
    );
  }
  lines.push('');
  lines.push(
    '> **Important:** Static analysis alone never proves a feature is `LIVE` or `BROKEN`. Findings below represent suspicious code patterns and potential gaps that should be reviewed in context and, where noted, verified at runtime.'
  );
  lines.push('');

  lines.push('### Breakdown by Classification');
  lines.push('');
  lines.push('| Classification | Count |');
  lines.push('| --- | ---: |');
  for (const cls of CLASSIFICATION_ORDER) {
    lines.push(`| \`${cls}\` | ${summary.byClassification[cls]} |`);
  }
  lines.push('');

  lines.push('### Breakdown by Severity & Confidence');
  lines.push('');
  lines.push('| Severity | Count | | Confidence | Count |');
  lines.push('| --- | ---: | --- | --- | ---: |');
  lines.push(
    `| \`critical\` | ${summary.bySeverity.critical} | | \`high\` | ${summary.byConfidence.high} |`
  );
  lines.push(
    `| \`high\` | ${summary.bySeverity.high} | | \`medium\` | ${summary.byConfidence.medium} |`
  );
  lines.push(
    `| \`medium\` | ${summary.bySeverity.medium} | | \`low\` | ${summary.byConfidence.low} |`
  );
  lines.push(`| \`low\` | ${summary.bySeverity.low} | | | |`);
  lines.push('');

  // 2. Findings Grouped by Classification
  lines.push('## 2. Findings by Classification');
  lines.push('');

  if (findings.length === 0) {
    lines.push('_No findings to report._');
    lines.push('');
  } else {
    const grouped = groupByClassification(findings);
    for (const cls of CLASSIFICATION_ORDER) {
      const items = grouped.get(cls);
      if (!items || items.length === 0) continue;

      lines.push(`### ${cls} (${items.length})`);
      lines.push('');
      lines.push(CLASSIFICATION_DESCRIPTIONS[cls]);
      lines.push('');

      for (const f of items) {
        const location = f.column ? `${f.filePath}:${f.line}:${f.column}` : `${f.filePath}:${f.line}`;
        lines.push(`#### [\`${f.ruleId}\`] \`${location}\``);
        lines.push('');
        lines.push(
          `- **Classification:** \`${f.classification}\` | **Severity:** \`${f.severity}\` | **Confidence:** \`${f.confidence}\``
        );
        lines.push(`- **Severity Rationale:** ${f.severityRationale}`);
        lines.push(`- **Confidence Rationale:** ${f.confidenceRationale}`);
        lines.push(`- **Source Location:** \`${location}\``);
        lines.push(`- **Detection Explanation:** ${f.explanation}`);
        lines.push(`- **Why This Matters:** ${f.whyItMatters}`);
        lines.push(`- **Recommended Next Investigation:** ${f.suggestedInvestigation}`);
        lines.push(`- **Limitations / Verification Status:** \`${f.verificationHint}\``);
        lines.push('');
        lines.push('**Source Evidence:**');
        lines.push('');
        lines.push('```tsx');
        lines.push(f.evidence);
        lines.push('```');
        lines.push('');
      }
    }
  }

  // Warnings & Errors (if any)
  if (warnings.length > 0 || errors.length > 0) {
    lines.push('## 3. Scan Warnings & File Access Errors');
    lines.push('');
    for (const w of warnings) {
      lines.push(`- **Warning:** ${w}`);
    }
    for (const e of errors) {
      lines.push(
        `- **Error (${e.code}):** ${e.filePath ? `\`${e.filePath}\` — ` : ''}${e.message}`
      );
    }
    lines.push('');
  }

  // False-positive limitations
  const limitationsSectionNum = warnings.length > 0 || errors.length > 0 ? '4' : '3';
  lines.push(`## ${limitationsSectionNum}. Static Analysis & False-Positive Limitations`);
  lines.push('');
  lines.push(
    '- **No runtime execution:** Phase 1 performs local AST-based static analysis only. It does not start a dev server, execute network requests, or inspect live database state.'
  );
  lines.push(
    '- **Cross-file abstraction indirection:** Persistence or API calls encapsulated in deeply nested custom hooks, Redux/Zustand store middleware, or external context providers may cause a component handler to appear `CLIENT_ONLY` or `SUSPICIOUS` until traced across modules.'
  );
  lines.push(
    '- **Intentional client-side features:** Local previews (`URL.createObjectURL`), client-side drafts, calculators, or local-only widgets may legitimately mutate only browser memory. Review `CLIENT_ONLY` findings as potential gaps rather than confirmed bugs.'
  );
  lines.push(
    '- **Legitimate static domain content:** Product catalogs or reference datasets in JSON/TS may be intentionally static in marketing sites or brochureware apps.'
  );
  lines.push(
    '- **Suppression & configuration:** Use `nopretend.config.json` (`exclude`, `demoPaths`, `disabledRules`) or inline `// nopretend-ignore` comments for confirmed false positives.'
  );
  lines.push('');

  return lines.join('\n');
}

function groupByClassification(findings: Finding[]): Map<Classification, Finding[]> {
  const map = new Map<Classification, Finding[]>();
  for (const f of findings) {
    const list = map.get(f.classification) ?? [];
    list.push(f);
    map.set(f.classification, list);
  }
  return map;
}
