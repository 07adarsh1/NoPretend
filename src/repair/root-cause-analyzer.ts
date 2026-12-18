import type { FeatureRealityEntry } from '../types/feature-map.js';
import type { ScenarioExecutionResult } from '../types/runtime.js';
import type { RootCauseStatus, SensitiveDomainFlag } from './repair-schema.js';

export interface RootCauseAnalysis {
  status: RootCauseStatus;
  summary: string;
  reasoning: string;
  sensitiveDomains: SensitiveDomainFlag[];
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
}

export function analyzeFeatureRootCause(
  feature: FeatureRealityEntry,
  runtimeResults: ScenarioExecutionResult[]
): RootCauseAnalysis {
  const staticCount = feature.findings.length;
  const missingCount = feature.missingEvidence.length;
  const failedRuntime = runtimeResults.filter((r) => r.classification === 'RUNTIME_FAIL');
  const blockedRuntime = runtimeResults.filter((r) => r.classification === 'RUNTIME_BLOCKED');

  const combinedText = [
    feature.name,
    ...feature.apiRoutes.map((r) => r.symbolName),
    ...feature.externalIntegrations.map((e) => `${e.symbolName} ${String(e.metadata.provider ?? '')}`),
    ...feature.databaseOperations.map((d) => d.symbolName),
    ...feature.findings.map((f) => `${f.ruleId} ${f.explanation}`)
  ]
    .join(' ')
    .toLowerCase();

  const sensitiveDomains = detectSensitiveDomains(feature, combinedText);

  const hasCorroboratingRuntime =
    failedRuntime.length > 0 && (staticCount > 0 || missingCount > 0);

  const status: RootCauseStatus = hasCorroboratingRuntime
    ? 'CORROBORATED_STATIC_AND_RUNTIME'
    : 'HYPOTHESIS';

  const summary = buildRootCauseSummary(feature, status, failedRuntime, blockedRuntime);
  const reasoning = buildRootCauseReasoning(feature, status, failedRuntime, blockedRuntime);

  const hasCriticalFinding = feature.findings.some((f) => f.severity === 'critical');
  const riskLevel: RootCauseAnalysis['riskLevel'] =
    sensitiveDomains.length > 0 || hasCriticalFinding
      ? 'critical'
      : feature.findings.some((f) => f.severity === 'high') || failedRuntime.length > 0
        ? 'high'
        : 'medium';

  return {
    status,
    summary,
    reasoning,
    sensitiveDomains,
    riskLevel
  };
}

function detectSensitiveDomains(
  feature: FeatureRealityEntry,
  combinedText: string
): SensitiveDomainFlag[] {
  const flags = new Set<SensitiveDomainFlag>();

  if (
    /\b(auth|login|signin|signup|password|jwt|token|session|oauth)\b/.test(combinedText) ||
    feature.findings.some((f) => f.ruleId === 'NP-MOCK-004' || f.ruleId === 'NP-SIM-004')
  ) {
    flags.add('AUTH_MODIFICATION');
    flags.add('SECURITY_SENSITIVE');
  }

  if (
    /\b(payment|checkout|stripe|billing|charge|purchase|subscription|txn)\b/.test(combinedText) ||
    feature.findings.some((f) => f.ruleId === 'NP-SIM-003')
  ) {
    flags.add('PAYMENT_INTEGRATION');
    flags.add('EXTERNAL_SERVICE');
  }

  if (
    feature.databaseOperations.length > 0 ||
    /\b(migration|schema|prisma|drizzle|alter table|database)\b/.test(combinedText)
  ) {
    if (/\b(migration|schema|alter table)\b/.test(combinedText)) {
      flags.add('DATABASE_MIGRATION');
    }
  }

  if (
    feature.externalIntegrations.length > 0 ||
    /\b(s3|resend|sendgrid|webhook|twilio)\b/.test(combinedText)
  ) {
    flags.add('EXTERNAL_SERVICE');
  }

  if (/\b(delete|remove.?account|destroy|purge|drop)\b/.test(combinedText)) {
    flags.add('DESTRUCTIVE_OPERATION');
  }

  return [...flags];
}

function buildRootCauseSummary(
  feature: FeatureRealityEntry,
  status: RootCauseStatus,
  failedRuntime: ScenarioExecutionResult[],
  blockedRuntime: ScenarioExecutionResult[]
): string {
  const ruleIds = [...new Set(feature.findings.map((f) => f.ruleId))];

  if (status === 'CORROBORATED_STATIC_AND_RUNTIME') {
    const rt = failedRuntime[0]!;
    return `Corroborated gap in ${feature.name}: static findings (${ruleIds.join(', ') || 'none'}) and missing graph links (${feature.missingEvidence.length}) align with observed runtime failure (${rt.actualResult}).`;
  }

  if (blockedRuntime.length > 0) {
    return `Hypothesis for ${feature.name}: static findings (${ruleIds.join(', ') || 'none'}) and missing graph links (${feature.missingEvidence.length}) suggest disconnected or simulated behavior, while live runtime verification was blocked.`;
  }

  return `Static hypothesis for ${feature.name}: ${feature.findings.length} static finding(s) (${ruleIds.join(', ') || 'none'}) and ${feature.missingEvidence.length} missing graph link(s) suggest the feature may lack real backend wiring; inspect source context before editing.`;
}

function buildRootCauseReasoning(
  feature: FeatureRealityEntry,
  status: RootCauseStatus,
  failedRuntime: ScenarioExecutionResult[],
  blockedRuntime: ScenarioExecutionResult[]
): string {
  const parts: string[] = [];

  if (feature.findings.length > 0) {
    parts.push(
      `Static detectors flagged: ${feature.findings
        .map((f) => `${f.ruleId} (${f.classification}) at ${f.filePath}:${f.line}`)
        .join('; ')}.`
    );
  }

  if (feature.missingEvidence.length > 0) {
    parts.push(
      `Feature graph identified missing links: ${feature.missingEvidence
        .map((m) => `${m.nodeLabel} missing ${m.expectedRelationship} -> ${m.expectedTargetType}`)
        .join('; ')}.`
    );
  }

  if (status === 'CORROBORATED_STATIC_AND_RUNTIME') {
    parts.push(
      `Runtime verification independently observed: ${failedRuntime
        .map((r) => `${r.scenarioId} -> ${r.classification} (${r.actualResult})`)
        .join('; ')}.`
    );
  } else if (blockedRuntime.length > 0) {
    parts.push(
      `Runtime checks were blocked (${blockedRuntime.map((b) => b.classificationReason).join('; ')}), so root cause remains a static hypothesis.`
    );
  } else {
    parts.push(
      'No runtime failure observation was attached; static evidence alone does not prove root cause without inspecting surrounding context or running runtime verification.'
    );
  }

  return parts.join(' ');
}
