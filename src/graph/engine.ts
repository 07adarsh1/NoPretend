import path from 'node:path';
import { loadScanConfig } from '../config/loader.js';
import { RealityAuditEngine, TOOL_VERSION } from '../scanner/engine.js';
import { discoverAndLoadFiles } from '../scanner/file-discovery.js';
import { buildProjectIndex } from '../scanner/project-index.js';
import {
  GRAPH_SCHEMA_VERSION,
  type FeatureGraphIR,
  type FeatureMapOptions,
  type FeatureRealityMapResult,
  type GraphTraversalLimits
} from '../types/feature-map.js';
import { discoverFeatures } from './feature-discoverer.js';
import { extractGraphNodes } from './node-extractor.js';
import { mapRelationships } from './relationship-mapper.js';

const DEFAULT_LIMITS: GraphTraversalLimits = {
  maxFiles: 1000,
  maxNodes: 2000,
  maxEdges: 5000,
  maxDepth: 12
};

export class FeatureRealityEngine {
  private readonly auditEngine: RealityAuditEngine;

  constructor(auditEngine?: RealityAuditEngine) {
    this.auditEngine = auditEngine ?? new RealityAuditEngine();
  }

  async analyze(options: FeatureMapOptions): Promise<FeatureRealityMapResult> {
    const startTime = performance.now();
    const resolvedTarget = path.resolve(options.targetPath);

    const { config, warnings } = await loadScanConfig(resolvedTarget, {
      targetPath: resolvedTarget,
      exclude: options.exclude,
      disabledRules: options.disabledRules,
      configPath: options.configPath
    });

    const limits: GraphTraversalLimits = {
      maxFiles: options.limits?.maxFiles ?? DEFAULT_LIMITS.maxFiles,
      maxNodes: options.limits?.maxNodes ?? DEFAULT_LIMITS.maxNodes,
      maxEdges: options.limits?.maxEdges ?? DEFAULT_LIMITS.maxEdges,
      maxDepth: options.limits?.maxDepth ?? DEFAULT_LIMITS.maxDepth
    };

    // 1. Reuse existing Phase 1/1.1 static analysis engine without modification
    const auditResult = await this.auditEngine.scan({
      targetPath: resolvedTarget,
      exclude: options.exclude,
      disabledRules: options.disabledRules,
      configPath: options.configPath
    });

    // 2. Load files & project index for graph extraction
    const discovery = await discoverAndLoadFiles(resolvedTarget, config);
    const projectIndex = buildProjectIndex(resolvedTarget, discovery.files);

    // 3. Extract nodes & map relationships
    const extraction = extractGraphNodes(discovery.files, projectIndex, limits);
    const mapping = mapRelationships(extraction, discovery.files, projectIndex, limits);

    // 4. Discover features & aggregate findings without duplicates
    const { features, unassignedFindings } = discoverFeatures(
      extraction.nodes,
      mapping.edges,
      mapping.missingEvidence,
      auditResult.findings,
      limits
    );

    const graph = buildGraphIR(
      extraction.nodes,
      mapping.edges,
      limits,
      mapping.truncated,
      mapping.truncationReasons
    );

    const durationMs = Math.round(performance.now() - startTime);

    return {
      schemaVersion: GRAPH_SCHEMA_VERSION,
      tool: {
        name: 'nopretend',
        version: TOOL_VERSION,
        phase: 'phase-2-feature-reality-map'
      },
      targetPath: resolvedTarget,
      timestamp: new Date().toISOString(),
      graph,
      features,
      unassignedFindings,
      summary: {
        totalFeatures: features.length,
        totalNodes: graph.stats.nodeCount,
        totalEdges: graph.stats.edgeCount,
        totalFindings: auditResult.findings.length,
        confirmedEdges: graph.stats.byResolutionStatus.CONFIRMED_STATIC ?? 0,
        inferredEdges: graph.stats.byResolutionStatus.INFERRED_STATIC ?? 0,
        missingEvidenceCount: mapping.missingEvidence.length,
        runtimeUnverifiedEdges: graph.stats.byResolutionStatus.RUNTIME_UNVERIFIED ?? 0,
        durationMs
      },
      limitations: [
        'Static feature mapping traces direct AST symbols, JSX rendering, URL strings, and 1-hop imported helpers; dynamic dependency injection, Redux/Zustand store middleware, or computed API URLs may appear as INFERRED_STATIC or MISSING_EVIDENCE.',
        'CONFIRMED_STATIC means source-code linkage exists — it never proves a feature works at runtime or persists data in production.',
        'RUNTIME_UNVERIFIED relationships (such as HTTP calls, database writes, and external SDK integrations) require live runtime or end-to-end verification.'
      ],
      errors: auditResult.errors,
      warnings: [...new Set([...warnings, ...auditResult.warnings])]
    };
  }
}

function buildGraphIR(
  nodes: FeatureGraphIR['nodes'],
  edges: FeatureGraphIR['edges'],
  limits: GraphTraversalLimits,
  truncated: boolean,
  truncationReasons: string[]
): FeatureGraphIR {
  const byNodeType: Record<string, number> = {};
  for (const n of nodes) {
    byNodeType[n.type] = (byNodeType[n.type] ?? 0) + 1;
  }

  const byRelationship: Record<string, number> = {};
  const byResolutionStatus: Record<string, number> = {
    CONFIRMED_STATIC: 0,
    INFERRED_STATIC: 0,
    MISSING_EVIDENCE: 0,
    RUNTIME_UNVERIFIED: 0
  };

  for (const e of edges) {
    byRelationship[e.relationship] = (byRelationship[e.relationship] ?? 0) + 1;
    byResolutionStatus[e.resolutionStatus] =
      (byResolutionStatus[e.resolutionStatus] ?? 0) + 1;
  }

  return {
    schemaVersion: GRAPH_SCHEMA_VERSION,
    nodes,
    edges,
    limits,
    truncated,
    truncationReasons,
    stats: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      byNodeType,
      byRelationship,
      byResolutionStatus
    }
  };
}
