import path from 'node:path';
import { FeatureRealityEngine } from '../graph/engine.js';
import { RepairPlanner } from '../repair/repair-planner.js';
import type { RepairPlanBundle, RepairProposal } from '../repair/repair-schema.js';
import { runEnvironmentPreflight } from '../runtime/environment-preflight.js';
import { planRuntimeScenarios } from '../runtime/scenario-planner.js';
import { RealityAuditEngine, TOOL_VERSION } from '../scanner/engine.js';
import type { FeatureRealityEntry } from '../types/feature-map.js';
import type { Finding } from '../types/index.js';
import type { PreflightResult, RuntimeScenario } from '../types/runtime.js';

export interface DoctorOptions {
  targetPath: string;
  staticOnly?: boolean;
  dryRun?: boolean;
  noRuntime?: boolean;
  baseUrl?: string;
}

export interface DoctorScenarioStatus {
  id: string;
  featureId: string;
  featureName: string;
  type: string;
  title: string;
  routePath: string;
  riskLevel: string;
  isDestructive: boolean;
  status: 'BLOCKED' | 'UNVERIFIED_PLAN_ONLY';
  reason: string;
}

export interface DoctorFeatureEntry {
  featureId: string;
  featureName: string;
  slug: string;
  pages: string[];
  apiRoutes: string[];
  confirmedEdges: number;
  inferredEdges: number;
  missingEvidenceCount: number;
  findings: Finding[];
  scenarios: DoctorScenarioStatus[];
  repairProposal?: {
    repairId: string;
    approvalStatus: string;
    riskLevel: string;
    sensitiveDomains: string[];
    rootCauseStatus: string;
    rootCauseSummary: string;
  };
}

export interface DoctorReport {
  schemaVersion: '1.0.0';
  tool: {
    name: 'nopretend';
    version: string;
    phase: 'phase-5-doctor';
  };
  targetPath: string;
  timestamp: string;
  mode: 'default-non-destructive' | 'dry-run' | 'static-only' | 'no-runtime';
  staticSummary: {
    filesScanned: number;
    totalFindings: number;
    byClassification: Record<string, number>;
    bySeverity: Record<string, number>;
  };
  featureMapSummary: {
    totalFeatures: number;
    totalNodes: number;
    totalEdges: number;
    confirmedEdges: number;
    inferredEdges: number;
    missingEvidenceCount: number;
  };
  runtimePreflight: PreflightResult | null;
  scenarios: DoctorScenarioStatus[];
  repairSummary: {
    defaultBehavior: 'PLAN_ONLY';
    totalProposals: number;
    sensitiveProposalsCount: number;
  };
  features: DoctorFeatureEntry[];
  unassignedFindings: Finding[];
  durationMs: number;
  limitations: string[];
}

export class DoctorEngine {
  private readonly auditEngine = new RealityAuditEngine();
  private readonly featureEngine = new FeatureRealityEngine(this.auditEngine);
  private readonly repairPlanner = new RepairPlanner(this.featureEngine);

  async diagnose(options: DoctorOptions): Promise<DoctorReport> {
    const startMs = performance.now();
    const resolvedTarget = path.resolve(options.targetPath);

    const includeRuntime = !options.staticOnly && !options.noRuntime;
    const mode: DoctorReport['mode'] = options.staticOnly
      ? 'static-only'
      : options.noRuntime
        ? 'no-runtime'
        : options.dryRun
          ? 'dry-run'
          : 'default-non-destructive';

    // 1. Static audit & Feature Reality Map
    const staticAudit = await this.auditEngine.scan({ targetPath: resolvedTarget });
    const featureMap = await this.featureEngine.analyze({ targetPath: resolvedTarget });

    // 2. Runtime preflight & scenario planning (non-destructive: never launches browser or modifies target)
    let runtimePreflight: PreflightResult | null = null;
    let scenarioStatuses: DoctorScenarioStatus[] = [];

    if (includeRuntime) {
      const plannedScenarios = await planRuntimeScenarios(resolvedTarget, featureMap);
      runtimePreflight = await runEnvironmentPreflight(
        {
          targetPath: resolvedTarget,
          dryRun: true, // Always non-destructive in doctor
          baseUrl: options.baseUrl
        },
        featureMap,
        plannedScenarios
      );
      scenarioStatuses = evaluateScenarioDoctorStatuses(plannedScenarios, runtimePreflight);
    }

    // 3. Repair Plan availability (always PLAN_ONLY — never executes repairs)
    const repairBundle: RepairPlanBundle = await this.repairPlanner.createPlan({
      targetPath: resolvedTarget,
      featureMap
    });

    const proposalByFeature = new Map<string, RepairProposal>();
    for (const p of repairBundle.proposals) {
      proposalByFeature.set(p.affectedFeature.id, p);
    }

    const scenariosByFeature = new Map<string, DoctorScenarioStatus[]>();
    for (const s of scenarioStatuses) {
      const list = scenariosByFeature.get(s.featureId) ?? [];
      list.push(s);
      scenariosByFeature.set(s.featureId, list);
    }

    const features: DoctorFeatureEntry[] = featureMap.features.map((f: FeatureRealityEntry) => {
      const proposal = proposalByFeature.get(f.id);
      return {
        featureId: f.id,
        featureName: f.name,
        slug: f.slug,
        pages: f.relatedPages.map((p) => `${p.symbolName} (${String(p.metadata.routePath ?? '/')})`),
        apiRoutes: f.apiRoutes.map((r) => r.symbolName),
        confirmedEdges: f.confirmedRelationships.length,
        inferredEdges: f.inferredRelationships.length,
        missingEvidenceCount: f.missingEvidence.length,
        findings: f.findings,
        scenarios: scenariosByFeature.get(f.id) ?? [],
        repairProposal: proposal
          ? {
              repairId: proposal.repairId,
              approvalStatus: proposal.approvalStatus,
              riskLevel: proposal.riskLevel,
              sensitiveDomains: proposal.sensitiveDomains,
              rootCauseStatus: proposal.rootCause.status,
              rootCauseSummary: proposal.rootCause.summary
            }
          : undefined
      };
    });

    return {
      schemaVersion: '1.0.0',
      tool: {
        name: 'nopretend',
        version: TOOL_VERSION,
        phase: 'phase-5-doctor'
      },
      targetPath: resolvedTarget,
      timestamp: new Date().toISOString(),
      mode,
      staticSummary: {
        filesScanned: staticAudit.summary.filesScanned,
        totalFindings: staticAudit.summary.totalFindings,
        byClassification: staticAudit.summary.byClassification,
        bySeverity: staticAudit.summary.bySeverity
      },
      featureMapSummary: {
        totalFeatures: featureMap.summary.totalFeatures,
        totalNodes: featureMap.summary.totalNodes,
        totalEdges: featureMap.summary.totalEdges,
        confirmedEdges: featureMap.summary.confirmedEdges,
        inferredEdges: featureMap.summary.inferredEdges,
        missingEvidenceCount: featureMap.summary.missingEvidenceCount
      },
      runtimePreflight,
      scenarios: scenarioStatuses,
      repairSummary: {
        defaultBehavior: 'PLAN_ONLY',
        totalProposals: repairBundle.summary.totalProposals,
        sensitiveProposalsCount: repairBundle.summary.sensitiveProposalsCount
      },
      features,
      unassignedFindings: featureMap.unassignedFindings,
      durationMs: Math.round(performance.now() - startMs),
      limitations: [
        'Doctor runs in non-destructive diagnostic mode: it does not launch browsers against live targets or modify repository code.',
        'Blocked and unverified runtime scenarios are explicitly surfaced so incomplete verification is never hidden.',
        'Run `nopretend verify <target> --base-url <url>` to execute authorized non-destructive runtime checks, and `nopretend repair <target> --plan` to inspect full repair diffs.'
      ]
    };
  }
}

function evaluateScenarioDoctorStatuses(
  scenarios: RuntimeScenario[],
  preflight: PreflightResult
): DoctorScenarioStatus[] {
  return scenarios.map((scen) => {
    const reasons: string[] = [];

    if (!preflight.playwrightAvailable || !preflight.browserAvailable) {
      reasons.push('Playwright/Chromium browser binary unavailable.');
    }
    if (!preflight.baseUrl || !preflight.baseUrlValid) {
      reasons.push('No authorized base URL configured (--base-url).');
    }
    if (preflight.environment === 'production') {
      reasons.push('Production environment blocks mutation and destructive checks.');
    } else if (preflight.environment === 'unknown' && scen.isMutation) {
      reasons.push('Unknown environment restricts mutation scenarios by default.');
    }
    if (scen.isDestructive) {
      reasons.push(scen.destructiveReason ?? 'Destructive operation blocked by default.');
    }
    if (scen.type === 'AUTHENTICATION' && !preflight.testCredentialsProvided) {
      reasons.push('Synthetic test credentials not configured.');
    }

    const blocked = reasons.length > 0;
    return {
      id: scen.id,
      featureId: scen.featureId,
      featureName: scen.featureName,
      type: scen.type,
      title: scen.title,
      routePath: scen.routePath,
      riskLevel: scen.riskLevel,
      isDestructive: scen.isDestructive,
      status: blocked ? 'BLOCKED' : 'UNVERIFIED_PLAN_ONLY',
      reason: blocked
        ? reasons.join(' ')
        : 'Scenario planned; requires explicit `nopretend verify` run to test at runtime.'
    };
  });
}
