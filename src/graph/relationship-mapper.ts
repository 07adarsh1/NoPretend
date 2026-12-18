import ts from 'typescript';
import { getPosition, visitAst } from '../scanner/ast-utils.js';
import type { Confidence, FileEntry, ProjectIndex } from '../types/index.js';
import type {
  FeatureEdge,
  FeatureNode,
  FeatureRelationshipType,
  GraphTraversalLimits,
  MissingEvidenceItem,
  ResolutionStatus,
  SourceLocation
} from '../types/feature-map.js';
import type { NodeExtractionResult } from './node-extractor.js';

export interface RelationshipMappingResult {
  edges: FeatureEdge[];
  missingEvidence: MissingEvidenceItem[];
  truncated: boolean;
  truncationReasons: string[];
}

export function mapRelationships(
  extraction: NodeExtractionResult,
  files: FileEntry[],
  project: ProjectIndex,
  limits: GraphTraversalLimits
): RelationshipMappingResult {
  const edgeMap = new Map<string, FeatureEdge>();
  const truncationReasons = [...extraction.truncationReasons];
  let truncated = extraction.truncated;

  const fileByPath = new Map<string, FileEntry>();
  for (const f of files) {
    fileByPath.set(f.relativePath, f);
  }

  const addEdge = (
    source: string,
    target: string,
    relationship: FeatureRelationshipType,
    evidenceLocation: SourceLocation,
    confidence: Confidence,
    resolutionStatus: ResolutionStatus,
    explanation?: string
  ): void => {
    if (source === target) return; // Prevent self-loops
    const id = `${source}--${relationship}-->${target}`;
    if (edgeMap.has(id)) return;

    if (edgeMap.size >= limits.maxEdges) {
      if (!truncated) {
        truncated = true;
        truncationReasons.push(`Reached maxEdges limit (${limits.maxEdges}).`);
      }
      return;
    }

    edgeMap.set(id, {
      id,
      source,
      target,
      relationship,
      evidenceLocation,
      confidence,
      resolutionStatus,
      explanation
    });
  };

  // Pre-index API_ROUTE nodes by routePath
  const apiRoutesByPath = new Map<string, FeatureNode[]>();
  for (const node of extraction.nodes) {
    if (node.type === 'API_ROUTE') {
      const rp = String(node.metadata.routePath ?? '');
      if (rp) {
        const list = apiRoutesByPath.get(rp) ?? [];
        list.push(node);
        apiRoutesByPath.set(rp, list);
      }
    }
  }

  // Helper to resolve imported target symbol -> FeatureNode
  const resolveImportedNode = (
    fromFile: string,
    localIdentName: string,
    preferredTypes?: FeatureNode['type'][]
  ): FeatureNode | undefined => {
    const edges = project.importsByFile.get(fromFile) ?? [];
    for (const edge of edges) {
      if (!edge.resolvedRelativePath) continue;
      if (!edge.importedNames.includes(localIdentName)) continue;

      const targetNodes = extraction.nodesByFile.get(edge.resolvedRelativePath) ?? [];
      const exactMatch = targetNodes.find(
        (n) =>
          n.symbolName === localIdentName &&
          (!preferredTypes || preferredTypes.includes(n.type))
      );
      if (exactMatch) return exactMatch;

      // Default export fallback
      const defaultMatch = targetNodes.find(
        (n) => !preferredTypes || preferredTypes.includes(n.type)
      );
      if (defaultMatch) return defaultMatch;
    }
    return undefined;
  };

  // 1. Connect PAGE/COMPONENT -> rendered COMPONENTs, FORMs, and DATA_SOURCEs
  for (const node of extraction.nodes) {
    const fileEntry = fileByPath.get(node.filePath);
    const sf = fileEntry?.sourceFile;
    const astNode = extraction.astNodeById.get(node.id);
    if (!sf || !astNode) continue;

    const fileNodes = extraction.nodesByFile.get(node.filePath) ?? [];

    if (node.type === 'PAGE' || node.type === 'COMPONENT') {
      // Connect <form> nodes in same enclosing component
      for (const candidate of fileNodes) {
        if (
          candidate.type === 'FORM' &&
          candidate.startLine >= node.startLine &&
          candidate.endLine <= node.endLine
        ) {
          addEdge(
            node.id,
            candidate.id,
            'RENDERS',
            { filePath: node.filePath, line: candidate.startLine },
            'high',
            'CONFIRMED_STATIC',
            `${node.symbolName} renders form ${candidate.symbolName}.`
          );
        }

        // Connect same-file handlers invoked via JSX attributes inside this component
        if (
          candidate.type === 'HANDLER' &&
          candidate.startLine >= node.startLine &&
          candidate.endLine <= node.endLine &&
          !candidate.metadata.triggerKind?.toString().includes('onSubmit')
        ) {
          addEdge(
            node.id,
            candidate.id,
            'TRIGGERS',
            { filePath: node.filePath, line: candidate.startLine },
            'high',
            'CONFIRMED_STATIC',
            `${node.symbolName} wires UI event to handler ${candidate.symbolName}.`
          );
        }
      }

      // Connect rendered child components (<ChildComponent />) & imported mock/JSON DATA_SOURCEs
      visitAst(astNode, (inner) => {
        if (ts.isJsxOpeningElement(inner) || ts.isJsxSelfClosingElement(inner)) {
          const tag = inner.tagName.getText(sf);
          if (/^[A-Z]/.test(tag)) {
            const localComp = fileNodes.find(
              (n) => (n.type === 'COMPONENT' || n.type === 'PAGE') && n.symbolName === tag
            );
            const importedComp =
              localComp ?? resolveImportedNode(node.filePath, tag, ['COMPONENT', 'PAGE']);

            if (importedComp) {
              const pos = getPosition(sf, inner);
              addEdge(
                node.id,
                importedComp.id,
                'RENDERS',
                { filePath: node.filePath, line: pos.line, column: pos.column },
                'high',
                'CONFIRMED_STATIC',
                `${node.symbolName} renders <${tag} />.`
              );
            }
          }
        }

        // Data source reads inside component (hardcoded arrays, imported mock arrays, JSON datasets)
        if (ts.isIdentifier(inner)) {
          const identName = inner.text;
          const localDs = fileNodes.find(
            (n) => n.type === 'DATA_SOURCE' && n.symbolName === identName
          );
          const importedDs =
            localDs ?? resolveImportedNode(node.filePath, identName, ['DATA_SOURCE']);
          if (importedDs && !isDeclarationIdentifier(inner)) {
            const pos = getPosition(sf, inner);
            addEdge(
              node.id,
              importedDs.id,
              'READS_FROM',
              { filePath: node.filePath, line: pos.line, column: pos.column },
              'high',
              'CONFIRMED_STATIC',
              `${node.symbolName} reads static/mock data from ${importedDs.symbolName}.`
            );
          }
        }

        // Direct fetch('/api/...') inside useEffect / component body
        if (ts.isCallExpression(inner) && inner.expression.getText(sf) === 'fetch') {
          const urlInfo = extractFetchTarget(inner, sf);
          if (urlInfo) {
            const pos = getPosition(sf, inner);
            linkUrlToApiRoute(
              node,
              urlInfo.url,
              urlInfo.method,
              urlInfo.isDynamic,
              { filePath: node.filePath, line: pos.line, column: pos.column },
              apiRoutesByPath,
              addEdge
            );
          }
        }
      });

      // Also check file-level imported JSON / mock DATA_SOURCEs used inside component
      const fileImports = project.importsByFile.get(node.filePath) ?? [];
      for (const imp of fileImports) {
        if (!imp.resolvedRelativePath) continue;
        const targetNodes = extraction.nodesByFile.get(imp.resolvedRelativePath) ?? [];
        for (const ds of targetNodes.filter((n) => n.type === 'DATA_SOURCE')) {
          addEdge(
            node.id,
            ds.id,
            'READS_FROM',
            { filePath: node.filePath, line: imp.line },
            'high',
            'CONFIRMED_STATIC',
            `${node.symbolName} imports data source ${ds.symbolName}.`
          );
        }
      }
    }

    // 2. Connect FORM -> HANDLER (onSubmit={handleSave}) or ACTION
    if (node.type === 'FORM') {
      const submitTarget = String(node.metadata.submitTarget ?? '');
      const actionTarget = String(node.metadata.actionTarget ?? '');

      const matchedHandler = fileNodes.find(
        (n) =>
          n.type === 'HANDLER' &&
          ((submitTarget && n.symbolName === submitTarget) ||
            (n.startLine >= node.startLine && n.endLine <= node.endLine))
      );

      if (matchedHandler) {
        addEdge(
          node.id,
          matchedHandler.id,
          'TRIGGERS',
          { filePath: node.filePath, line: node.startLine },
          'high',
          'CONFIRMED_STATIC',
          `Form submission triggers handler ${matchedHandler.symbolName}.`
        );
      } else if (actionTarget) {
        const actionNode =
          fileNodes.find((n) => n.symbolName === actionTarget) ??
          resolveImportedNode(node.filePath, actionTarget, ['SERVICE', 'API_CLIENT', 'HANDLER']);
        if (actionNode) {
          addEdge(
            node.id,
            actionNode.id,
            'TRIGGERS',
            { filePath: node.filePath, line: node.startLine },
            'high',
            'CONFIRMED_STATIC',
            `Form action triggers ${actionNode.symbolName}.`
          );
        }
      }
    }

    // 3. Connect HANDLER, API_CLIENT, API_ROUTE, SERVICE -> downstream CALLS, SENDS_TO, VALIDATES_WITH, TRANSFORMS, READS_FROM, WRITES_TO, RETURNS_TO
    if (
      node.type === 'HANDLER' ||
      node.type === 'API_CLIENT' ||
      node.type === 'API_ROUTE' ||
      node.type === 'SERVICE'
    ) {
      // Connect same-file DB operations / models / external integrations / browser data sources inside this function
      for (const candidate of fileNodes) {
        if (candidate.startLine < node.startLine || candidate.endLine > node.endLine) continue;

        if (candidate.type === 'DATABASE_OPERATION') {
          const rel: FeatureRelationshipType =
            candidate.metadata.kind === 'write' ? 'WRITES_TO' : 'READS_FROM';
          addEdge(
            node.id,
            candidate.id,
            rel,
            { filePath: node.filePath, line: candidate.startLine },
            'high',
            'CONFIRMED_STATIC',
            `${node.symbolName} executes ${candidate.symbolName}.`
          );

          const modelName = String(candidate.metadata.model ?? '');
          const modelNode = fileNodes.find(
            (n) => n.type === 'DATABASE_MODEL' && n.symbolName === modelName
          );
          if (modelNode) {
            addEdge(
              candidate.id,
              modelNode.id,
              rel,
              { filePath: node.filePath, line: candidate.startLine },
              'high',
              'CONFIRMED_STATIC',
              `${candidate.symbolName} targets model ${modelNode.symbolName}.`
            );
          }
        } else if (candidate.type === 'EXTERNAL_INTEGRATION') {
          addEdge(
            node.id,
            candidate.id,
            'SENDS_TO',
            { filePath: node.filePath, line: candidate.startLine },
            'high',
            'RUNTIME_UNVERIFIED',
            `${node.symbolName} invokes external integration ${candidate.symbolName} (runtime behavior unverified).`
          );
        } else if (candidate.type === 'DATA_SOURCE') {
          const sourceKind = String(candidate.metadata.sourceKind ?? '');
          const rel: FeatureRelationshipType =
            sourceKind === 'browser-storage' || sourceKind === 'browser-preview'
              ? 'WRITES_TO'
              : 'READS_FROM';
          addEdge(
            node.id,
            candidate.id,
            rel,
            { filePath: node.filePath, line: candidate.startLine },
            'high',
            'CONFIRMED_STATIC',
            `${node.symbolName} ${rel === 'WRITES_TO' ? 'creates/writes' : 'reads'} ${candidate.symbolName}.`
          );
        }
      }

      // Inspect AST inside function for calls, fetch, validation, transformations, and data source references
      visitAst(astNode, (inner) => {
        // FormData transformation
        if (ts.isNewExpression(inner) && inner.expression.getText(sf) === 'FormData') {
          const pos = getPosition(sf, inner);
          const target = fileNodes.find(
            (n) => n.type === 'API_CLIENT' || n.type === 'HANDLER'
          );
          if (target && target.id !== node.id) {
            addEdge(
              node.id,
              target.id,
              'TRANSFORMS',
              { filePath: node.filePath, line: pos.line },
              'medium',
              'CONFIRMED_STATIC',
              `${node.symbolName} transforms payload into FormData.`
            );
          }
        }

        if (ts.isCallExpression(inner)) {
          const pos = getPosition(sf, inner);
          const calleeText = inner.expression.getText(sf);

          // Zod / schema validation detection
          if (/\.(safeParse|parse|validate)\b/.test(calleeText)) {
            const schemaName = calleeText.split('.')[0] ?? 'Schema';
            // Link validation edge if a service/route/handler exists, or record metadata
            const targetNode =
              fileNodes.find((n) => n.type === 'SERVICE' && n.id !== node.id) ?? node;
            if (targetNode.id !== node.id) {
              addEdge(
                node.id,
                targetNode.id,
                'VALIDATES_WITH',
                { filePath: node.filePath, line: pos.line },
                'high',
                'CONFIRMED_STATIC',
                `${node.symbolName} validates input using ${schemaName}.`
              );
            } else {
              node.metadata.validatesWith = schemaName;
            }
          }

          // fetch('/api/...') or axios.post('/api/...')
          if (
            calleeText === 'fetch' ||
            /^axios\.(get|post|put|patch|delete)$/i.test(calleeText)
          ) {
            const urlInfo = extractFetchTarget(inner, sf);
            if (urlInfo) {
              linkUrlToApiRoute(
                node,
                urlInfo.url,
                urlInfo.method,
                urlInfo.isDynamic,
                { filePath: node.filePath, line: pos.line, column: pos.column },
                apiRoutesByPath,
                addEdge
              );
            }
            return;
          }

          // Function calls to same-file or cross-file API_CLIENT / SERVICE / HANDLER
          if (ts.isIdentifier(inner.expression)) {
            const calledName = inner.expression.text;
            const localTarget = fileNodes.find(
              (n) =>
                n.id !== node.id &&
                n.symbolName === calledName &&
                (n.type === 'SERVICE' || n.type === 'API_CLIENT' || n.type === 'HANDLER')
            );
            const targetNode =
              localTarget ??
              resolveImportedNode(node.filePath, calledName, [
                'API_CLIENT',
                'SERVICE',
                'HANDLER',
                'EXTERNAL_INTEGRATION'
              ]);

            if (targetNode) {
              const rel: FeatureRelationshipType =
                targetNode.type === 'EXTERNAL_INTEGRATION' ? 'SENDS_TO' : 'CALLS';
              const status: ResolutionStatus =
                targetNode.type === 'EXTERNAL_INTEGRATION'
                  ? 'RUNTIME_UNVERIFIED'
                  : 'CONFIRMED_STATIC';
              addEdge(
                node.id,
                targetNode.id,
                rel,
                { filePath: node.filePath, line: pos.line, column: pos.column },
                'high',
                status,
                `${node.symbolName} calls ${targetNode.symbolName}.`
              );
            }
          } else if (ts.isPropertyAccessExpression(inner.expression)) {
            const rootObj = inner.expression.expression.getText(sf);
            const method = inner.expression.name.text;
            const targetNode =
              resolveImportedNode(node.filePath, method, ['SERVICE', 'API_CLIENT']) ??
              resolveImportedNode(node.filePath, rootObj, ['SERVICE', 'API_CLIENT']);
            if (targetNode && targetNode.id !== node.id) {
              addEdge(
                node.id,
                targetNode.id,
                'CALLS',
                { filePath: node.filePath, line: pos.line, column: pos.column },
                'medium',
                'INFERRED_STATIC',
                `${node.symbolName} invokes ${rootObj}.${method}().`
              );
            }
          }
        }

        // References to hardcoded/mock DATA_SOURCE identifiers inside service/handler
        if (ts.isIdentifier(inner) && !isDeclarationIdentifier(inner)) {
          const ident = inner.text;
          const ds =
            fileNodes.find((n) => n.type === 'DATA_SOURCE' && n.symbolName === ident) ??
            resolveImportedNode(node.filePath, ident, ['DATA_SOURCE']);
          if (ds) {
            const pos = getPosition(sf, inner);
            addEdge(
              node.id,
              ds.id,
              'READS_FROM',
              { filePath: node.filePath, line: pos.line, column: pos.column },
              'high',
              'CONFIRMED_STATIC',
              `${node.symbolName} reads from ${ds.symbolName}.`
            );
          }
        }
      });
    }
  }

  // 4. Add RETURNS_TO edges for API_ROUTE nodes back to callers (API_CLIENT / HANDLER / COMPONENT)
  for (const edge of [...edgeMap.values()]) {
    if (edge.relationship === 'SENDS_TO') {
      const targetNode = extraction.nodesById.get(edge.target);
      const sourceNode = extraction.nodesById.get(edge.source);
      if (targetNode?.type === 'API_ROUTE' && sourceNode) {
        addEdge(
          targetNode.id,
          sourceNode.id,
          'RETURNS_TO',
          { filePath: targetNode.filePath, line: targetNode.startLine },
          'medium',
          'RUNTIME_UNVERIFIED',
          `${targetNode.symbolName} returns HTTP response to ${sourceNode.symbolName} (payload contract requires runtime verification).`
        );
      }
    }
  }

  // 5. Identify MISSING_EVIDENCE breaks in expected feature chains
  const missingEvidence = collectMissingEvidence(
    extraction.nodes,
    [...edgeMap.values()]
  );

  return {
    edges: [...edgeMap.values()],
    missingEvidence,
    truncated,
    truncationReasons
  };
}

function linkUrlToApiRoute(
  sourceNode: FeatureNode,
  url: string,
  method: string | undefined,
  isDynamic: boolean,
  location: SourceLocation,
  apiRoutesByPath: Map<string, FeatureNode[]>,
  addEdge: (
    source: string,
    target: string,
    relationship: FeatureRelationshipType,
    evidenceLocation: SourceLocation,
    confidence: Confidence,
    resolutionStatus: ResolutionStatus,
    explanation?: string
  ) => void
): void {
  const normalizedUrl = url.split('?')[0] ?? url;
  const candidates = apiRoutesByPath.get(normalizedUrl) ?? [];

  if (candidates.length > 0) {
    const methodMatch = method
      ? candidates.find(
          (c) =>
            String(c.metadata.httpMethod ?? '').toUpperCase() === method.toUpperCase() ||
            c.metadata.httpMethod === 'ALL'
        )
      : undefined;
    const chosen = methodMatch ?? candidates[0]!;
    addEdge(
      sourceNode.id,
      chosen.id,
      'SENDS_TO',
      location,
      isDynamic || !methodMatch ? 'medium' : 'high',
      isDynamic || !methodMatch ? 'INFERRED_STATIC' : 'CONFIRMED_STATIC',
      `${sourceNode.symbolName} sends ${method ?? 'HTTP'} request to ${chosen.symbolName}.`
    );
    return;
  }

  // Dynamic template URL or unmatched path prefix check
  if (isDynamic) {
    for (const [routePath, routes] of apiRoutesByPath.entries()) {
      const staticPrefix = normalizedUrl.split('${')[0] ?? '';
      if (staticPrefix && routePath.startsWith(staticPrefix.replace(/\/$/, ''))) {
        const chosen = routes[0]!;
        addEdge(
          sourceNode.id,
          chosen.id,
          'SENDS_TO',
          location,
          'medium',
          'INFERRED_STATIC',
          `${sourceNode.symbolName} sends request to dynamic URL matching ${chosen.symbolName}.`
        );
        return;
      }
    }
  }

  sourceNode.metadata.unresolvedEndpoint = normalizedUrl;
}

function collectMissingEvidence(
  nodes: FeatureNode[],
  edges: FeatureEdge[]
): MissingEvidenceItem[] {
  const items: MissingEvidenceItem[] = [];
  const outgoingByNode = new Map<string, FeatureEdge[]>();
  for (const e of edges) {
    const list = outgoingByNode.get(e.source) ?? [];
    list.push(e);
    outgoingByNode.set(e.source, list);
  }

  for (const node of nodes) {
    const outgoing = outgoingByNode.get(node.id) ?? [];

    if (node.type === 'COMPONENT') {
      const dsReads = outgoing.filter(
        (e) => e.relationship === 'READS_FROM' && e.target.startsWith('DATA_SOURCE::')
      );
      const hasBackendOrHandler = outgoing.some(
        (e) =>
          e.relationship === 'SENDS_TO' ||
          e.relationship === 'CALLS' ||
          e.relationship === 'TRIGGERS' ||
          (e.relationship === 'RENDERS' && e.target.startsWith('FORM::'))
      );
      if (dsReads.length > 0 && !hasBackendOrHandler) {
        items.push({
          nodeId: node.id,
          nodeLabel: node.symbolName,
          expectedRelationship: 'SENDS_TO',
          expectedTargetType: 'API_ROUTE',
          reason: `Component "${node.symbolName}" reads static/mock data sources without any linked API client, API route, or database source.`,
          location: { filePath: node.filePath, line: node.startLine }
        });
      }
    }

    if (node.type === 'FORM') {
      const hasTrigger = outgoing.some((e) => e.relationship === 'TRIGGERS');
      if (!hasTrigger) {
        items.push({
          nodeId: node.id,
          nodeLabel: node.symbolName,
          expectedRelationship: 'TRIGGERS',
          expectedTargetType: 'HANDLER',
          reason: 'Form element has no statically linked submission handler or server action.',
          location: { filePath: node.filePath, line: node.startLine }
        });
      }
    }

    if (node.type === 'HANDLER') {
      const unresolvedEndpoint = node.metadata.unresolvedEndpoint as string | undefined;
      if (unresolvedEndpoint) {
        items.push({
          nodeId: node.id,
          nodeLabel: node.symbolName,
          expectedRelationship: 'SENDS_TO',
          expectedTargetType: 'API_ROUTE',
          reason: `Handler calls "${unresolvedEndpoint}", but no matching API route definition was found in this repository.`,
          location: { filePath: node.filePath, line: node.startLine }
        });
        continue;
      }

      const isActionableHandler =
        /(submit|save|update|create|delete|upload|pay|checkout|login|signin|signup|register|invite|export|sync)/i.test(
          node.symbolName
        ) || String(node.metadata.triggerKind ?? '') === 'onSubmit';

      const hasDownstreamAction = outgoing.some(
        (e) =>
          e.relationship === 'SENDS_TO' ||
          e.relationship === 'CALLS' ||
          (e.relationship === 'WRITES_TO' &&
            !e.target.startsWith('DATA_SOURCE::') &&
            !e.explanation?.includes('URL.createObjectURL'))
      );

      if (isActionableHandler && !hasDownstreamAction) {
        items.push({
          nodeId: node.id,
          nodeLabel: node.symbolName,
          expectedRelationship: 'SENDS_TO',
          expectedTargetType: 'API_ROUTE',
          reason: `Handler "${node.symbolName}" has no statically resolved API client, backend route, service, or database persistence target.`,
          location: { filePath: node.filePath, line: node.startLine }
        });
      }
    }

    if (node.type === 'API_CLIENT') {
      const unresolvedEndpoint = node.metadata.unresolvedEndpoint as string | undefined;
      const hasRouteEdge = outgoing.some((e) => e.relationship === 'SENDS_TO');
      if (!hasRouteEdge) {
        items.push({
          nodeId: node.id,
          nodeLabel: node.symbolName,
          expectedRelationship: 'SENDS_TO',
          expectedTargetType: 'API_ROUTE',
          reason: unresolvedEndpoint
            ? `API client "${node.symbolName}" targets "${unresolvedEndpoint}", which was not found among scanned API routes.`
            : `API client "${node.symbolName}" could not be statically linked to a backend API route.`,
          location: { filePath: node.filePath, line: node.startLine }
        });
      }
    }

    if (node.type === 'API_ROUTE') {
      const hasBackendWork = outgoing.some(
        (e) =>
          e.relationship === 'CALLS' ||
          e.relationship === 'SENDS_TO' ||
          e.relationship === 'READS_FROM' ||
          e.relationship === 'WRITES_TO'
      );
      if (!hasBackendWork) {
        items.push({
          nodeId: node.id,
          nodeLabel: node.symbolName,
          expectedRelationship: 'WRITES_TO',
          expectedTargetType: 'DATABASE_OPERATION',
          reason: `API route "${node.symbolName}" has no statically linked service, database operation, or external integration.`,
          location: { filePath: node.filePath, line: node.startLine }
        });
      }
    }

    if (node.type === 'SERVICE') {
      const onlyReadsStaticData =
        outgoing.length > 0 &&
        outgoing.every(
          (e) => e.relationship === 'READS_FROM' && e.target.startsWith('DATA_SOURCE::')
        );
      if (onlyReadsStaticData || outgoing.length === 0) {
        items.push({
          nodeId: node.id,
          nodeLabel: node.symbolName,
          expectedRelationship: 'READS_FROM',
          expectedTargetType: 'DATABASE_OPERATION',
          reason: onlyReadsStaticData
            ? `Service "${node.symbolName}" reads only from static/hardcoded data sources with no database or external call.`
            : `Service "${node.symbolName}" has no statically detected downstream persistence or integration target.`,
          location: { filePath: node.filePath, line: node.startLine }
        });
      }
    }
  }

  return items;
}

function extractFetchTarget(
  call: ts.CallExpression,
  sf: ts.SourceFile
): { url: string; method?: string; isDynamic: boolean } | undefined {
  const arg0 = call.arguments[0];
  if (!arg0) return undefined;

  let url = '';
  let isDynamic = false;
  if (ts.isStringLiteral(arg0) || ts.isNoSubstitutionTemplateLiteral(arg0)) {
    url = arg0.text;
  } else if (ts.isTemplateExpression(arg0)) {
    url = arg0.getText(sf).slice(1, -1);
    isDynamic = true;
  } else {
    return undefined;
  }

  if (!url.startsWith('/api/') && !/^https?:\/\//.test(url)) {
    return undefined;
  }

  let method: string | undefined;
  const callee = call.expression.getText(sf);
  const axiosMethod = callee.match(/^axios\.(get|post|put|patch|delete)$/i);
  if (axiosMethod) {
    method = axiosMethod[1]!.toUpperCase();
  } else if (call.arguments[1] && ts.isObjectLiteralExpression(call.arguments[1])) {
    for (const prop of call.arguments[1].properties) {
      if (
        ts.isPropertyAssignment(prop) &&
        prop.name.getText(sf) === 'method' &&
        ts.isStringLiteral(prop.initializer)
      ) {
        method = prop.initializer.text.toUpperCase();
      }
    }
  } else if (callee === 'fetch') {
    method = 'GET';
  }

  return { url, method, isDynamic };
}

function isDeclarationIdentifier(node: ts.Identifier): boolean {
  const p = node.parent;
  return (
    (ts.isVariableDeclaration(p) && p.name === node) ||
    (ts.isFunctionDeclaration(p) && p.name === node) ||
    (ts.isImportSpecifier(p) && p.name === node) ||
    (ts.isImportClause(p) && p.name === node)
  );
}
