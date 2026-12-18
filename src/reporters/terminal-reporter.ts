import type { Classification, ScanResult, Severity } from '../types/index.js';

export interface TerminalReportOptions {
  useColor?: boolean;
  writtenReports?: string[];
}

const CLASSIFICATION_ORDER: Classification[] = [
  'MOCKED',
  'HARDCODED',
  'PLACEHOLDER',
  'SUSPICIOUS',
  'CLIENT_ONLY',
  'UNVERIFIED'
];

export function formatTerminalReport(
  result: ScanResult,
  options?: TerminalReportOptions
): string {
  const useColor =
    options?.useColor ?? (!process.env.NO_COLOR && Boolean(process.stdout.isTTY));

  const c = createStyler(useColor);
  const { summary, findings, warnings, errors } = result;
  const lines: string[] = [];

  lines.push('');
  lines.push(c.bold('NoPretend Reality Audit') + c.dim(` v${result.tool.version} (${result.tool.phase})`));
  lines.push(c.dim(`Target: ${result.targetPath}`));
  lines.push(
    c.dim(
      `Files scanned: ${summary.filesScanned} | Ignored tests: ${summary.testFilesIgnored} | Ignored demos: ${summary.demoFilesIgnored} | Duration: ${summary.durationMs}ms`
    )
  );
  lines.push('');

  if (summary.totalFindings === 0) {
    lines.push(c.green('No suspicious mocked, hardcoded, placeholder, or client-only patterns flagged.'));
  } else {
    lines.push(
      c.bold(`Findings: ${summary.totalFindings}`) +
        `  (${severitySummaryLine(summary.bySeverity, c)})`
    );
    lines.push('');

    // Classification bar
    const classParts = CLASSIFICATION_ORDER.filter((cls) => summary.byClassification[cls] > 0).map(
      (cls) => `${cls}: ${summary.byClassification[cls]}`
    );
    lines.push(c.cyan(`By classification: ${classParts.join('  |  ')}`));
    lines.push('');

    for (const f of findings) {
      const sevBadge = formatSeverityBadge(f.severity, c);
      const loc = `${f.filePath}:${f.line}`;
      lines.push(
        `  ${sevBadge} ${c.bold(f.classification)} ${c.dim(`[${f.ruleId}]`)} ${c.underline(loc)} ${c.dim(`(confidence: ${f.confidence})`)}`
      );
      lines.push(`     ${f.explanation}`);
      lines.push(`     ${c.dim('Why:')} ${f.whyItMatters}`);
      lines.push(`     ${c.dim('Severity/Confidence:')} ${f.severityRationale} | ${f.confidenceRationale}`);
      lines.push(`     ${c.dim('Evidence:')} ${c.dim(f.evidence)}`);
      lines.push(`     ${c.dim('Next:')} ${f.suggestedInvestigation}`);
      lines.push('');
    }
  }

  if (warnings.length > 0) {
    for (const w of warnings) {
      lines.push(c.yellow(`Warning: ${w}`));
    }
  }

  if (errors.length > 0) {
    for (const e of errors) {
      lines.push(c.red(`Error (${e.code}): ${e.filePath ? `${e.filePath} - ` : ''}${e.message}`));
    }
  }

  if (options?.writtenReports && options.writtenReports.length > 0) {
    lines.push(c.dim('Reports written:'));
    for (const p of options.writtenReports) {
      lines.push(`  - ${p}`);
    }
    lines.push('');
  }

  lines.push(
    c.dim(
      'Note: Static analysis highlights suspicious patterns and potential client-only behavior; verify findings in source context and at runtime before concluding a feature is broken or live.'
    )
  );
  lines.push('');

  return lines.join('\n');
}

function severitySummaryLine(
  bySev: Record<Severity, number>,
  c: ReturnType<typeof createStyler>
): string {
  const parts: string[] = [];
  if (bySev.critical > 0) parts.push(c.red(`${bySev.critical} critical`));
  if (bySev.high > 0) parts.push(c.red(`${bySev.high} high`));
  if (bySev.medium > 0) parts.push(c.yellow(`${bySev.medium} medium`));
  if (bySev.low > 0) parts.push(c.dim(`${bySev.low} low`));
  return parts.join(', ');
}

function formatSeverityBadge(severity: Severity, c: ReturnType<typeof createStyler>): string {
  const label = `[${severity.toUpperCase()}]`;
  switch (severity) {
    case 'critical':
    case 'high':
      return c.red(c.bold(label));
    case 'medium':
      return c.yellow(label);
    case 'low':
      return c.dim(label);
  }
}

function createStyler(enabled: boolean) {
  const wrap = (code: string, text: string) =>
    enabled ? `\u001b[${code}m${text}\u001b[0m` : text;
  return {
    bold: (t: string) => wrap('1', t),
    dim: (t: string) => wrap('2', t),
    underline: (t: string) => wrap('4', t),
    red: (t: string) => wrap('31', t),
    green: (t: string) => wrap('32', t),
    yellow: (t: string) => wrap('33', t),
    cyan: (t: string) => wrap('36', t)
  };
}
