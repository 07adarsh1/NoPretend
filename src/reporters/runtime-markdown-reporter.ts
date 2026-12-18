import type { RuntimeClassification, RuntimeReport } from '../types/runtime.js';

const STATUS_ORDER: RuntimeClassification[] = [
  'RUNTIME_PASS',
  'RUNTIME_FAIL',
  'RUNTIME_BLOCKED',
  'RUNTIME_UNVERIFIED',
  'RUNTIME_SKIPPED'
];

export function formatRuntimeMarkdownReport(report: RuntimeReport): string {
  const lines: string[] = [];
  const { preflight, proposedPlan, results, summary } = report;

  lines.push('# NoPretend Runtime Reality Verification Report');
  lines.push('');
  lines.push(`> **Target:** \`${report.targetPath}\`  `);
  lines.push(`> **Schema Version:** \`${report.schemaVersion}\`  `);
  lines.push(`> **Mode:** ${report.dryRun ? 'Dry-Run (Plan Only — No Browser Launched)' : 'Live Runtime Verification'}  `);
  lines.push(`> **Generated:** ${report.timestamp}  `);
  lines.push(`> **Engine:** NoPretend v${report.tool.version} (${report.tool.phase})`);
  lines.push('');

  lines.push('## 1. Environment Safety Preflight');
  lines.push('');
  lines.push(`- **Framework:** \`${preflight.framework}\``);
  lines.push(`- **Environment Classification:** \`${preflight.environment}\``);
  lines.push(
    `- **Base URL:** ${preflight.baseUrl ? `\`${preflight.baseUrl}\` (valid: \`${preflight.baseUrlValid}\`)` : '_Not configured_'}`
  );
  lines.push(`- **Mutation Allowed:** \`${preflight.mutationAllowed}\``);
  lines.push(
    `- **Detected Start Command:** ${preflight.startCommand ? `\`${preflight.startCommand}\` (authorized: \`${preflight.startCommandAuthorized}\`)` : '_None_'}`
  );
  lines.push(
    `- **Playwright / Browser Available:** \`${preflight.playwrightAvailable}\` / \`${preflight.browserAvailable}\``
  );
  lines.push(`- **Synthetic Test Credentials:** \`${preflight.testCredentialsProvided}\``);
  lines.push(
    `- **External Integrations:** ${preflight.externalIntegrationsDetected.length > 0 ? preflight.externalIntegrationsDetected.join(', ') : '_None detected_'}`
  );
  lines.push(
    `- **Destructive Scenarios Blocked by Default:** ${preflight.destructiveScenariosDetected.length > 0 ? preflight.destructiveScenariosDetected.join('; ') : '_None_'}`
  );

  if (preflight.blockReasons.length > 0) {
    lines.push('');
    lines.push('**Preflight Blockers:**');
    for (const b of preflight.blockReasons) {
      lines.push(`- ${b}`);
    }
  }
  if (preflight.warnings.length > 0) {
    lines.push('');
    lines.push('**Preflight Warnings:**');
    for (const w of preflight.warnings) {
      lines.push(`- ${w}`);
    }
  }
  lines.push('');
  lines.push('### Artifact Security & Trace Disclosure');
  lines.push('');
  lines.push(`- **Local-Only Storage:** \`${report.artifactSecurity.localOnlyStorage}\` (never automatically uploaded)`);
  lines.push(`- **Screenshots Enabled:** \`${report.artifactSecurity.screenshotsEnabled}\``);
  lines.push(`- **Traces Enabled:** \`${report.artifactSecurity.tracesEnabled}\` | **Traces Sanitized:** \`${report.artifactSecurity.tracesSanitized}\``);
  lines.push(`- **Notice:** ${report.artifactSecurity.traceDisclosure}`);
  lines.push('');

  lines.push('## 2. Runtime Summary');
  lines.push('');
  lines.push('| Runtime Status | Count |');
  lines.push('| --- | ---: |');
  for (const status of STATUS_ORDER) {
    lines.push(`| \`${status}\` | ${summary.byClassification[status]} |`);
  }
  lines.push(`| **Total Scenarios** | **${summary.totalScenarios}** |`);
  lines.push('');

  lines.push('## 3. Proposed Scenario Execution Plan');
  lines.push('');
  if (proposedPlan.length === 0) {
    lines.push('_No runtime scenarios were generated from the feature reality graph._');
  } else {
    for (const scen of proposedPlan) {
      lines.push(`### [\`${scen.id}\`] ${scen.title}`);
      lines.push('');
      lines.push(
        `- **Feature:** ${scen.featureName} (\`${scen.featureId}\`) | **Type:** \`${scen.type}\` | **Risk:** \`${scen.riskLevel}\`${scen.isDestructive ? ' (**DESTRUCTIVE — BLOCKED BY DEFAULT**)' : ''}`
      );
      lines.push(`- **Route:** \`${scen.routePath}\``);
      lines.push(`- **Expected Outcome:** ${scen.expectedOutcome}`);
      lines.push(`- **Steps:** ${scen.userActions.map((a) => a.description).join(' -> ')}`);
      lines.push('');
    }
  }

  lines.push('## 4. Scenario Execution Results & Evidence');
  lines.push('');
  if (results.length === 0) {
    lines.push('_No scenarios executed._');
  } else {
    for (const res of results) {
      lines.push(`### [\`${res.classification}\`] ${res.title} (\`${res.scenarioId}\`)`);
      lines.push('');
      lines.push(`- **Feature:** ${res.featureName} | **Type:** \`${res.type}\` | **Duration:** ${res.durationMs}ms`);
      lines.push(`- **Expected Result:** ${res.expectedResult}`);
      lines.push(`- **Actual Result:** ${res.actualResult}`);

      if (res.stepsExecuted.length > 0) {
        lines.push(`- **Steps Executed:** ${res.stepsExecuted.join(' -> ')}`);
      }
      if (res.assertionsChecked.length > 0) {
        lines.push('- **Assertions:**');
        for (const a of res.assertionsChecked) {
          lines.push(`  - [${a.passed ? 'PASS' : 'FAIL'}] ${a.assertion} — ${a.detail}`);
        }
      }
      if (res.persistenceResult) {
        lines.push(
          `- **Persistence Verification:** level=\`${res.persistenceResult.evidenceLevel}\` | persisted=\`${res.persistenceResult.persisted}\` | apiReadback=\`${res.persistenceResult.apiReadbackObserved}\` | dbReadback=\`${res.persistenceResult.databaseReadbackObserved}\` — ${res.persistenceResult.notes}`
        );
      }
      if (res.networkEvents.length > 0) {
        lines.push('- **Observed Network Events (Redacted):**');
        for (const ev of res.networkEvents) {
          lines.push(
            `  - \`${ev.method} ${ev.url}\` -> status \`${ev.status ?? 'failed'}\` (${ev.timingMs}ms, evidence: \`${ev.backendEvidence}\`, mechanism: \`${ev.interceptionMechanism}\`)`
          );
        }
      }
      if (res.consoleErrors.length > 0) {
        lines.push(`- **Console Errors:** ${res.consoleErrors.join('; ')}`);
      }
      if (res.screenshotPaths.length > 0) {
        lines.push(`- **Screenshots:** ${res.screenshotPaths.map((p) => `\`${p}\``).join(', ')}`);
      }
      if (res.tracePath) {
        lines.push(`- **Playwright Trace:** \`${res.tracePath}\``);
      }
      if (res.networkLogPath) {
        lines.push(`- **Network Log:** \`${res.networkLogPath}\``);
      }
      lines.push('');
    }
  }

  lines.push('## 5. Limitations & Interpretation Notes');
  lines.push('');
  for (const lim of report.limitations) {
    lines.push(`- ${lim}`);
  }
  lines.push('');

  return lines.join('\n');
}
