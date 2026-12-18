import { FeatureRealityEngine } from '../graph/engine.js';
import { RuntimeRealityEngine } from '../runtime/runtime-engine.js';
import type { FeatureRealityEntry, FeatureRealityMapResult } from '../types/feature-map.js';
import type { RuntimeVerifyOptions } from '../types/runtime.js';
import type {
  RepairProposal,
  RepairVerificationComparison,
  RepairVerificationStatus
} from './repair-schema.js';

export interface RepairVerificationOptions {
  proposal: RepairProposal;
  beforeMap: FeatureRealityMapResult;
  isolatedPath: string;
  filesChanged: string[];
  runtimeVerifyOptions?: Omit<RuntimeVerifyOptions, 'targetPath'>;
  testVerifier?: (isolatedPath: string) => Promise<boolean>;
}

export class RepairVerifier {
  private readonly featureEngine: FeatureRealityEngine;
  private readonly runtimeEngine: RuntimeRealityEngine;

  constructor(
    featureEngine?: FeatureRealityEngine,
    runtimeEngine?: RuntimeRealityEngine
  ) {
    this.featureEngine = featureEngine ?? new FeatureRealityEngine();
    this.runtimeEngine = runtimeEngine ?? new RuntimeRealityEngine(this.featureEngine);
  }

  async verifyRepair(opts: RepairVerificationOptions): Promise<RepairVerificationComparison> {
    const { proposal, beforeMap, isolatedPath, filesChanged, runtimeVerifyOptions, testVerifier } =
      opts;

    const afterMap = await this.featureEngine.analyze({ targetPath: isolatedPath });

    // Locate before and after feature slices
    const beforeFeature = beforeMap.features.find((f) => f.id === proposal.affectedFeature.id);
    const afterFeature = afterMap.features.find(
      (f) => f.id === proposal.affectedFeature.id || f.slug === proposal.affectedFeature.slug
    );

    const beforeFindings = collectFeatureFindingKeys(beforeMap, beforeFeature);
    const afterFindings = collectFeatureFindingKeys(afterMap, afterFeature);

    const beforeSet = new Set(beforeFindings.map((x) => x.key));
    const afterSet = new Set(afterFindings.map((x) => x.key));

    // Identify resolved vs remaining vs newly introduced findings across the isolated workspace
    const resolvedFindingIds = proposal.relatedFindingIds.filter((id) => !afterSet.has(id));
    const remainingFindingIds = proposal.relatedFindingIds.filter((id) => afterSet.has(id));

    const allBeforeGlobalKeys = new Set([
      ...beforeMap.features.flatMap((f) => f.findings.map((x) => `${x.ruleId}@${x.filePath}:${x.line}`)),
      ...beforeMap.unassignedFindings.map((x) => `${x.ruleId}@${x.filePath}:${x.line}`)
    ]);

    const allAfterFindings = [
      ...afterMap.features.flatMap((f) => f.findings),
      ...afterMap.unassignedFindings
    ];

    const changedSet = new Set(filesChanged);
    const newlyIntroducedFindings = allAfterFindings
      .filter((f) => {
        const key = `${f.ruleId}@${f.filePath}:${f.line}`;
        return !allBeforeGlobalKeys.has(key) && (changedSet.has(f.filePath) || proposal.filesPotentiallyAffected.includes(f.filePath));
      })
      .map((f) => ({
        ruleId: f.ruleId,
        filePath: f.filePath,
        line: f.line,
        explanation: f.explanation
      }));

    const beforeMissingCount = beforeFeature?.missingEvidence.length ?? proposal.evidence.missingGraphLinks.length;
    const afterMissingCount = afterFeature?.missingEvidence.length ?? 0;

    // Targeted tests (if provided)
    let testsPassed: boolean | null = null;
    if (testVerifier) {
      try {
        testsPassed = await testVerifier(isolatedPath);
      } catch {
        testsPassed = false;
      }
    }

    // Targeted runtime verification (if configured)
    let afterRuntimeClassification: string | undefined;
    if (runtimeVerifyOptions) {
      const rt = await this.runtimeEngine.verify({
        ...runtimeVerifyOptions,
        targetPath: isolatedPath,
        featureFilter: runtimeVerifyOptions.featureFilter ?? proposal.affectedFeature.name
      });
      afterRuntimeClassification = rt.report.results[0]?.classification;
    }

    const beforeRuntimeClassification = proposal.evidence.runtimeObservations[0]?.classification;

    const { status, reason } = determineVerificationStatus({
      newlyIntroducedCount: newlyIntroducedFindings.length,
      remainingCount: remainingFindingIds.length,
      afterMissingCount,
      testsPassed,
      afterRuntimeClassification,
      hadRuntimeAttempt: Boolean(runtimeVerifyOptions)
    });

    return {
      status,
      reason,
      before: {
        findingCount: proposal.relatedFindingIds.length,
        missingEvidenceCount: beforeMissingCount,
        runtimeClassification: beforeRuntimeClassification
      },
      after: {
        findingCount: remainingFindingIds.length,
        missingEvidenceCount: afterMissingCount,
        runtimeClassification: afterRuntimeClassification,
        testsPassed
      },
      resolvedFindingIds,
      remainingFindingIds,
      newlyIntroducedFindings,
      filesChanged
    };
  }
}

function collectFeatureFindingKeys(
  map: FeatureRealityMapResult,
  feature: FeatureRealityEntry | undefined
): Array<{ key: string }> {
  if (!feature) {
    return map.unassignedFindings.map((f) => ({
      key: `${f.ruleId}@${f.filePath}:${f.line}`
    }));
  }
  return feature.findings.map((f) => ({
    key: `${f.ruleId}@${f.filePath}:${f.line}`
  }));
}

function determineVerificationStatus(input: {
  newlyIntroducedCount: number;
  remainingCount: number;
  afterMissingCount: number;
  testsPassed: boolean | null;
  afterRuntimeClassification?: string;
  hadRuntimeAttempt: boolean;
}): { status: RepairVerificationStatus; reason: string } {
  if (input.newlyIntroducedCount > 0) {
    return {
      status: 'REGRESSION_INTRODUCED',
      reason: `Repair introduced ${input.newlyIntroducedCount} new static finding(s) in affected files.`
    };
  }

  if (input.testsPassed === false) {
    return {
      status: 'REGRESSION_INTRODUCED',
      reason: 'Targeted regression tests failed after applying the repair.'
    };
  }

  if (input.afterRuntimeClassification === 'RUNTIME_BLOCKED') {
    return {
      status: 'VERIFICATION_BLOCKED',
      reason:
        'Required runtime verification was blocked; cannot mark finding RESOLVED from static disappearance alone.'
    };
  }

  if (input.afterRuntimeClassification === 'RUNTIME_FAIL') {
    return {
      status: 'UNRESOLVED',
      reason: 'Runtime verification continued to fail after applying the repair.'
    };
  }

  if (input.remainingCount > 0 || input.afterMissingCount > 0) {
    return {
      status: 'UNRESOLVED',
      reason: `${input.remainingCount} static finding(s) and ${input.afterMissingCount} missing graph link(s) remain unresolved.`
    };
  }

  // Static findings & missing graph links are gone — require runtime or test confirmation for RESOLVED!
  if (input.afterRuntimeClassification === 'RUNTIME_PASS') {
    return {
      status: 'RESOLVED',
      reason:
        'Static findings resolved, missing feature graph links connected, and runtime verification passed.'
    };
  }

  if (!input.hadRuntimeAttempt) {
    return {
      status: 'PARTIALLY_RESOLVED',
      reason:
        'Static findings and graph gaps disappeared, but runtime verification was not executed. Disappearance of static findings alone does not confirm runtime resolution.'
    };
  }

  if (input.afterRuntimeClassification === 'RUNTIME_UNVERIFIED') {
    return {
      status: 'PARTIALLY_RESOLVED',
      reason:
        'Static findings cleared, but runtime outcome remained RUNTIME_UNVERIFIED.'
    };
  }

  return {
    status: 'PARTIALLY_RESOLVED',
    reason: 'Static findings cleared; runtime confirmation remains incomplete.'
  };
}
