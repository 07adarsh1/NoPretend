import type { RuntimeReport } from '../types/runtime.js';

export interface RuntimeTerminalOptions {
  writtenReports?: { jsonPath: string; mdPath: string };
}

export function formatRuntimeTerminalReport(
  report: RuntimeReport,
  options?: RuntimeTerminalOptions
): string {
  const { preflight, proposedPlan, results, summary } = report;
  const lines: string[] = [];

  lines.push('');
  lines.push(
    `NoPretend Runtime Reality Engine v${report.tool.version} (${report.dryRun ? 'DRY-RUN' : 'LIVE'})`
  );
  lines.push(`Target: ${report.targetPath}`);
  lines.push(
    `Environment: ${preflight.environment} | Framework: ${preflight.framework} | Base URL: ${preflight.baseUrl ?? 'not set'} | Playwright: ${preflight.playwrightAvailable && preflight.browserAvailable ? 'ready' : 'unavailable'}`
  );
  lines.push('');

  if (preflight.warnings.length > 0) {
    for (const w of preflight.warnings) {
      lines.push(`Warning: ${w}`);
    }
  }
  if (preflight.blockReasons.length > 0) {
    for (const b of preflight.blockReasons) {
      lines.push(`Blocked: ${b}`);
    }
  }
  if (preflight.warnings.length > 0 || preflight.blockReasons.length > 0) {
    lines.push('');
  }

  if (report.dryRun) {
    lines.push(`Proposed Execution Plan (${proposedPlan.length} scenario(s)):`);
    lines.push('');
    for (const scen of proposedPlan) {
      lines.push(
        `  - [${scen.type}] ${scen.id} (risk: ${scen.riskLevel}${scen.isDestructive ? ', BLOCKED BY DEFAULT' : ''})`
      );
      lines.push(`    Feature: ${scen.featureName} | Route: ${scen.routePath}`);
      lines.push(`    Steps: ${scen.userActions.map((s) => s.description).join(' -> ')}`);
      lines.push(`    Expected: ${scen.expectedOutcome}`);
    }
    lines.push('');
  } else {
    lines.push(
      `Summary (${summary.totalScenarios} scenario(s) in ${summary.durationMs}ms): PASS=${summary.byClassification.RUNTIME_PASS} FAIL=${summary.byClassification.RUNTIME_FAIL} BLOCKED=${summary.byClassification.RUNTIME_BLOCKED} UNVERIFIED=${summary.byClassification.RUNTIME_UNVERIFIED} SKIPPED=${summary.byClassification.RUNTIME_SKIPPED}`
    );
    lines.push('');
    for (const res of results) {
      lines.push(`  [${res.classification}] ${res.scenarioId} (${res.featureName})`);
      lines.push(`    Result: ${res.actualResult}`);
      if (res.networkEvents.length > 0) {
        const apiSummary = res.networkEvents
          .filter((e) => e.url.includes('/api/') || e.backendEvidence === 'MOCKED_RESPONSE')
          .map((e) => `${e.method} ${e.url} -> ${e.status ?? 'err'} (${e.backendEvidence})`)
          .join('; ');
        if (apiSummary) {
          lines.push(`    Network: ${apiSummary}`);
        }
      }
    }
    lines.push('');
  }

  if (options?.writtenReports) {
    lines.push('Runtime artifacts written:');
    lines.push(`  - ${options.writtenReports.mdPath}`);
    lines.push(`  - ${options.writtenReports.jsonPath}`);
    lines.push('');
  }

  lines.push(
    'Note: Runtime results reflect observed behavior in this environment only; a pass does not prove universal bug-freedom, and a failure does not automatically identify root cause.'
  );
  lines.push('');

  return lines.join('\n');
}
