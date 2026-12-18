import type { Finding } from '../types/index.js';
import type {
  FeatureEdge,
  FeatureNode,
  FeatureRealityEntry,
  GraphTraversalLimits,
  MissingEvidenceItem
} from '../types/feature-map.js';

export interface FeatureDiscoveryResult {
  features: FeatureRealityEntry[];
  unassignedFindings: Finding[];
}

export function discoverFeatures(
  nodes: FeatureNode[],
  edges: FeatureEdge[],
  missingEvidence: MissingEvidenceItem[],
  findings: Finding[],
  limits: GraphTraversalLimits
): FeatureDiscoveryResult {
  const nodesById = new Map<string, FeatureNode>();
  for (const n of nodes) {
    nodesById.set(n.id, n);
  }

  // Build undirected adjacency list (skip generic ui-primitive nodes so unrelated features don't merge)
  const adjacency = new Map<string, Set<string>>();
  for (const n of nodes) {
    adjacency.set(n.id, new Set());
  }

  for (const e of edges) {
    const src = nodesById.get(e.source);
    const dst = nodesById.get(e.target);
    if (!src || !dst) continue;
    if (src.metadata.isUiPrimitive === true || dst.metadata.isUiPrimitive === true) {
      continue;
    }
    adjacency.get(src.id)?.add(dst.id);
    adjacency.get(dst.id)?.add(src.id);
  }

  // Order candidate seeds so PAGEs and top-level COMPONENTs anchor clusters before inner nodes
  const seedPriority: Record<FeatureNode['type'], number> = {
    PAGE: 1,
    COMPONENT: 2,
    API_ROUTE: 3,
    FORM: 4,
    SERVICE: 5,
    API_CLIENT: 6,
    HANDLER: 7,
    DATABASE_OPERATION: 8,
    DATABASE_MODEL: 9,
    EXTERNAL_INTEGRATION: 10,
    DATA_SOURCE: 11
  };

  const sortedSeeds = [...nodes]
    .filter((n) => n.metadata.isUiPrimitive !== true)
    .sort((a, b) => {
      const pDiff = seedPriority[a.type] - seedPriority[b.type];
      if (pDiff !== 0) return pDiff;
      return a.id.localeCompare(b.id);
    });

  const visitedGlobal = new Set<string>();
  const clusters: FeatureNode[][] = [];

  for (const seed of sortedSeeds) {
    if (visitedGlobal.has(seed.id)) continue;

    // Ignore orphan DATA_SOURCE / DATABASE_MODEL nodes unless they have no parent at all
    const clusterNodes: FeatureNode[] = [];
    const queue: Array<{ id: string; depth: number }> = [{ id: seed.id, depth: 0 }];
    visitedGlobal.add(seed.id);

    while (queue.length > 0) {
      const current = queue.shift()!;
      const node = nodesById.get(current.id);
      if (!node) continue;
      clusterNodes.push(node);

      if (current.depth >= limits.maxDepth) continue;

      const neighbors = [...(adjacency.get(current.id) ?? [])].sort();
      for (const nextId of neighbors) {
        if (!visitedGlobal.has(nextId)) {
          visitedGlobal.add(nextId);
          queue.push({ id: nextId, depth: current.depth + 1 });
        }
      }
    }

    // Skip isolated UI-less DATA_SOURCE nodes that aren't referenced by any feature node
    if (
      clusterNodes.length === 1 &&
      (clusterNodes[0]!.type === 'DATA_SOURCE' || clusterNodes[0]!.type === 'DATABASE_MODEL')
    ) {
      continue;
    }

    clusters.push(clusterNodes);
  }

  // Assign each finding to at most ONE feature (preventing duplicate findings during aggregation)
  const assignedFindingIndices = new Set<number>();
  const usedSlugs = new Map<string, number>();

  const features: FeatureRealityEntry[] = clusters.map((clusterNodes) => {
    const clusterNodeIds = new Set(clusterNodes.map((n) => n.id));
    const clusterEdges = edges.filter(
      (e) => clusterNodeIds.has(e.source) && clusterNodeIds.has(e.target)
    );
    const clusterMissing = missingEvidence.filter((m) => clusterNodeIds.has(m.nodeId));

    const { name, baseSlug } = deriveFeatureName(clusterNodes);
    const slugCount = usedSlugs.get(baseSlug) ?? 0;
    usedSlugs.set(baseSlug, slugCount + 1);
    const slug = slugCount === 0 ? baseSlug : `${baseSlug}-${slugCount + 1}`;
    const id = `feature:${slug}`;

    // Match findings by line overlap with cluster nodes first, then by cluster filePaths
    const clusterFiles = new Set(clusterNodes.map((n) => n.filePath));
    const clusterFindings: Finding[] = [];

    findings.forEach((finding, idx) => {
      if (assignedFindingIndices.has(idx)) return;

      const exactNodeMatch = clusterNodes.some(
        (n) =>
          n.filePath === finding.filePath &&
          finding.line >= n.startLine &&
          finding.line <= n.endLine
      );

      if (exactNodeMatch || clusterFiles.has(finding.filePath)) {
        assignedFindingIndices.add(idx);
        clusterFindings.push(finding);
      }
    });

    const entryPointNodeIds = clusterNodes
      .filter((n) => n.type === 'PAGE' || n.type === 'COMPONENT' || n.type === 'API_ROUTE')
      .map((n) => n.id);

    const confirmedRelationships = clusterEdges.filter(
      (e) => e.resolutionStatus === 'CONFIRMED_STATIC'
    );
    const inferredRelationships = clusterEdges.filter(
      (e) => e.resolutionStatus === 'INFERRED_STATIC'
    );
    const runtimeUnverifiedRelationships = clusterEdges.filter(
      (e) => e.resolutionStatus === 'RUNTIME_UNVERIFIED'
    );

    const runtimeVerificationRequirements = buildRuntimeRequirements(
      clusterNodes,
      clusterEdges,
      clusterMissing,
      clusterFindings
    );

    const chainSummary = buildChainSummary(clusterNodes, clusterEdges);

    return {
      id,
      name,
      slug,
      entryPointNodeIds,
      nodeIds: clusterNodes.map((n) => n.id).sort(),
      edgeIds: clusterEdges.map((e) => e.id).sort(),
      relatedPages: clusterNodes.filter((n) => n.type === 'PAGE'),
      relatedComponents: clusterNodes.filter((n) => n.type === 'COMPONENT'),
      forms: clusterNodes.filter((n) => n.type === 'FORM'),
      handlers: clusterNodes.filter((n) => n.type === 'HANDLER'),
      apiClients: clusterNodes.filter((n) => n.type === 'API_CLIENT'),
      apiRoutes: clusterNodes.filter((n) => n.type === 'API_ROUTE'),
      services: clusterNodes.filter((n) => n.type === 'SERVICE'),
      databaseModels: clusterNodes.filter((n) => n.type === 'DATABASE_MODEL'),
      databaseOperations: clusterNodes.filter((n) => n.type === 'DATABASE_OPERATION'),
      externalIntegrations: clusterNodes.filter((n) => n.type === 'EXTERNAL_INTEGRATION'),
      dataSources: clusterNodes.filter((n) => n.type === 'DATA_SOURCE'),
      findings: clusterFindings,
      confirmedRelationships,
      inferredRelationships,
      runtimeUnverifiedRelationships,
      missingEvidence: clusterMissing,
      runtimeVerificationRequirements,
      chainSummary
    };
  });

  const unassignedFindings = findings.filter((_, idx) => !assignedFindingIndices.has(idx));

  features.sort((a, b) => a.name.localeCompare(b.name));

  return {
    features,
    unassignedFindings
  };
}

function deriveFeatureName(nodes: FeatureNode[]): { name: string; baseSlug: string } {
  const anchor =
    nodes.find((n) => n.type === 'PAGE') ??
    nodes.find((n) => n.type === 'COMPONENT') ??
    nodes.find((n) => n.type === 'API_ROUTE') ??
    nodes.find((n) => n.type === 'SERVICE') ??
    nodes[0]!;

  const combinedHints = nodes
    .map((n) => `${n.symbolName} ${n.filePath}`)
    .join(' ')
    .toLowerCase();

  if (/\b(auth|login|signin|signup|register)\b/.test(combinedHints)) {
    const rawLabel = humanizeSymbol(anchor.symbolName);
    if (nodes.some((n) => n.type === 'PAGE' || n.type === 'API_ROUTE')) {
      return { name: rawLabel === 'POST /api/auth/login' ? 'Authentication' : normalizeDomainName(rawLabel, 'Authentication'), baseSlug: slugify(rawLabel === 'POST /api/auth/login' ? 'authentication' : rawLabel) };
    }
  }

  let label = anchor.symbolName;
  if (anchor.type === 'API_ROUTE') {
    const routePath = String(anchor.metadata.routePath ?? anchor.symbolName);
    const segments = routePath.split('/').filter((s) => s && s !== 'api');
    label = segments.map(capitalize).join(' ') || anchor.symbolName;
  } else {
    label = humanizeSymbol(anchor.symbolName);
  }

  return {
    name: label,
    baseSlug: slugify(label)
  };
}

function normalizeDomainName(raw: string, fallback: string): string {
  if (!raw || raw.length < 3) return fallback;
  return raw;
}

function humanizeSymbol(symbol: string): string {
  return symbol
    .replace(/\.(form|handler)$/i, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\w/, (c) => c.toUpperCase());
}

function capitalize(word: string): string {
  if (!word) return word;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'feature'
  );
}

function buildRuntimeRequirements(
  nodes: FeatureNode[],
  edges: FeatureEdge[],
  missing: MissingEvidenceItem[],
  findings: Finding[]
): string[] {
  const reqs = new Set<string>();

  if (nodes.some((n) => n.type === 'API_ROUTE') || edges.some((e) => e.relationship === 'SENDS_TO')) {
    reqs.add(
      'Verify live HTTP request/response payload, status codes, and error handling against a running server.'
    );
  }

  if (nodes.some((n) => n.type === 'DATABASE_OPERATION')) {
    reqs.add(
      'Confirm database reads/writes persist across page reloads and affect real database rows.'
    );
  }

  if (nodes.some((n) => n.type === 'EXTERNAL_INTEGRATION')) {
    reqs.add(
      'Test external SDK/provider calls (e.g., Stripe, cloud storage, email) in sandbox mode and verify webhook/callback completion.'
    );
  }

  if (missing.length > 0) {
    reqs.add(
      'Investigate missing static links to confirm whether behavior is wired via external state/context or genuinely unimplemented.'
    );
  }

  if (findings.some((f) => f.classification === 'CLIENT_ONLY')) {
    reqs.add(
      'Test submitting/updating state and refreshing the browser to confirm whether changes persist beyond client memory.'
    );
  }

  if (reqs.size === 0) {
    reqs.add('Verify end-to-end user interaction and state transitions at runtime.');
  }

  return [...reqs];
}

function buildChainSummary(nodes: FeatureNode[], edges: FeatureEdge[]): string[] {
  const layerOrder: Record<FeatureNode['type'], number> = {
    PAGE: 1,
    COMPONENT: 2,
    FORM: 3,
    HANDLER: 4,
    API_CLIENT: 5,
    API_ROUTE: 6,
    SERVICE: 7,
    DATABASE_OPERATION: 8,
    DATABASE_MODEL: 9,
    EXTERNAL_INTEGRATION: 10,
    DATA_SOURCE: 11
  };

  const ordered = [...nodes].sort((a, b) => {
    const diff = layerOrder[a.type] - layerOrder[b.type];
    if (diff !== 0) return diff;
    return a.startLine - b.startLine;
  });

  const summary: string[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const node = ordered[i]!;
    summary.push(`${node.symbolName} (${node.type})`);
    if (i < ordered.length - 1) {
      const next = ordered[i + 1]!;
      const directEdge = edges.find((e) => e.source === node.id && e.target === next.id);
      if (directEdge) {
        summary.push(`--[${directEdge.relationship} | ${directEdge.resolutionStatus}]-->`);
      }
    }
  }
  return summary;
}
