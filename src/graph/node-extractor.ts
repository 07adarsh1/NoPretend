import path from 'node:path';
import ts from 'typescript';
import {
  getFunctionName,
  getPosition,
  getPositionFromOffset,
  isFunctionLike,
  visitAst
} from '../scanner/ast-utils.js';
import type {
  FileEntry,
  ProjectIndex
} from '../types/index.js';
import type {
  FeatureNode,
  FeatureNodeType,
  GraphTraversalLimits
} from '../types/feature-map.js';

export interface NodeExtractionResult {
  nodes: FeatureNode[];
  nodesById: Map<string, FeatureNode>;
  nodesByFile: Map<string, FeatureNode[]>;
  astNodeById: Map<string, ts.Node>;
  truncated: boolean;
  truncationReasons: string[];
}

const NEXT_APP_PAGE_RE = /(?:^|\/)app\/(?:(.*)\/)?(page|layout)\.(tsx|jsx|ts|js)$/i;
const NEXT_PAGES_PAGE_RE = /(?:^|\/)pages\/(?!api\/|_app\.|_document\.|_error\.)(.*)\.(tsx|jsx|ts|js)$/i;
const HTTP_ROUTE_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

const DB_METHODS_READ = new Set([
  'findUnique',
  'findFirst',
  'findMany',
  'find',
  'findOne',
  'findById',
  'select',
  'count',
  'aggregate',
  'get'
]);
const DB_METHODS_WRITE = new Set([
  'create',
  'createMany',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
  'insert',
  'save',
  'remove',
  'findByIdAndUpdate',
  'findOneAndUpdate'
]);

const HANDLER_NAME_RE =
  /^(handle[A-Z][A-Za-z0-9]*|on(Click|Submit|Save|Update|Delete|Create|Upload|Checkout|Pay|Login|SignIn|SignUp|Register|Send|Invite|Export))$/;

export function extractGraphNodes(
  files: FileEntry[],
  project: ProjectIndex,
  limits: GraphTraversalLimits
): NodeExtractionResult {
  const nodes: FeatureNode[] = [];
  const nodesById = new Map<string, FeatureNode>();
  const nodesByFile = new Map<string, FeatureNode[]>();
  const astNodeById = new Map<string, ts.Node>();
  const idOccurrenceCount = new Map<string, number>();
  const truncationReasons: string[] = [];
  let truncated = false;

  const addNode = (
    type: FeatureNodeType,
    filePath: string,
    symbolName: string,
    sf: ts.SourceFile,
    astNode: ts.Node,
    metadata: Record<string, unknown>
  ): FeatureNode | undefined => {
    if (nodes.length >= limits.maxNodes) {
      if (!truncated) {
        truncated = true;
        truncationReasons.push(`Reached maxNodes limit (${limits.maxNodes}).`);
      }
      return undefined;
    }

    const baseKey = `${type}::${filePath}::${symbolName}`;
    const count = idOccurrenceCount.get(baseKey) ?? 0;
    idOccurrenceCount.set(baseKey, count + 1);
    const id = count === 0 ? baseKey : `${baseKey}#${count + 1}`;

    const startPos = getPosition(sf, astNode);
    const endPos = getPositionFromOffset(sf, astNode.getEnd());

    const node: FeatureNode = {
      id,
      type,
      filePath,
      symbolName,
      startLine: startPos.line,
      endLine: Math.max(startPos.line, endPos.line),
      metadata
    };

    nodes.push(node);
    nodesById.set(id, node);
    const list = nodesByFile.get(filePath) ?? [];
    list.push(node);
    nodesByFile.set(filePath, list);
    astNodeById.set(id, astNode);
    return node;
  };

  let processedFiles = 0;

  for (const file of files) {
    if (file.role === 'test' || file.role === 'demo' || file.role === 'config') {
      continue;
    }

    if (processedFiles >= limits.maxFiles) {
      truncated = true;
      truncationReasons.push(`Reached maxFiles limit (${limits.maxFiles}).`);
      break;
    }

    // Track JSON data files as DATA_SOURCE nodes if imported by app/api files
    if (file.extension === '.json') {
      const importers = project.importersByTarget.get(file.relativePath) ?? [];
      if (importers.length > 0 && nodes.length < limits.maxNodes) {
        const lineCount = Math.max(1, file.content.split(/\r?\n/).length);
        const id = `DATA_SOURCE::${file.relativePath}::${path.posix.basename(file.relativePath)}`;
        if (!nodesById.has(id)) {
          const jsonNode: FeatureNode = {
            id,
            type: 'DATA_SOURCE',
            filePath: file.relativePath,
            symbolName: path.posix.basename(file.relativePath),
            startLine: 1,
            endLine: lineCount,
            metadata: { sourceKind: 'json-dataset' }
          };
          nodes.push(jsonNode);
          nodesById.set(id, jsonNode);
          nodesByFile.set(file.relativePath, [jsonNode]);
        }
      }
      continue;
    }

    if (!file.sourceFile) continue;
    processedFiles += 1;

    const sf = file.sourceFile;
    const isPageFile =
      NEXT_APP_PAGE_RE.test(file.relativePath) || NEXT_PAGES_PAGE_RE.test(file.relativePath);
    const inferredPageRoute = inferPageRoutePath(file.relativePath);
    const inferredApiRoute = inferApiRoutePath(file.relativePath);

    // Track database models created in this file to avoid duplicates per model name
    const localDbModels = new Set<string>();
    const localExtIntegrations = new Set<string>();

    // First pass: Top-level / component / route / service / client functions
    visitAst(sf, (astNode) => {
      // 1. Function-like symbols
      if (isFunctionLike(astNode) && !ts.isParameter(astNode.parent)) {
        const fnName = getFunctionName(astNode, sf) ?? '';
        const fnText = astNode.getText(sf);

        // API Route handler (Next.js App Router GET/POST/etc., or Pages API default handler)
        if (
          file.role === 'api' &&
          (HTTP_ROUTE_METHODS.has(fnName) ||
            ts.isExportAssignment(astNode.parent) ||
            /^(handler|default)$/i.test(fnName))
        ) {
          const method = HTTP_ROUTE_METHODS.has(fnName) ? fnName : 'ALL';
          addNode('API_ROUTE', file.relativePath, `${method} ${inferredApiRoute}`, sf, astNode, {
            httpMethod: method,
            routePath: inferredApiRoute,
            exportedName: fnName || 'default'
          });
          return;
        }

        // Page component
        if (
          isPageFile &&
          (/^[A-Z]/.test(fnName) || ts.isExportAssignment(astNode.parent) || isDefaultExportedFn(astNode))
        ) {
          const pageSym = fnName || path.posix.basename(file.relativePath, file.extension);
          addNode('PAGE', file.relativePath, pageSym, sf, astNode, {
            routePath: inferredPageRoute,
            routerKind: NEXT_APP_PAGE_RE.test(file.relativePath) ? 'nextjs-app' : 'nextjs-pages'
          });
          return;
        }

        // React Component (PascalCase returning JSX)
        if (/^[A-Z]/.test(fnName) && containsJsx(astNode)) {
          addNode('COMPONENT', file.relativePath, fnName, sf, astNode, {
            isUiPrimitive: file.role === 'ui-primitive'
          });
          return;
        }

        // Event Handler (skip simple inline controlled-input onChange callbacks)
        if (
          HANDLER_NAME_RE.test(fnName) ||
          (ts.isJsxExpression(astNode.parent) &&
            ts.isJsxAttribute(astNode.parent.parent) &&
            /^on(Click|Submit|Save|Upload)$/i.test(astNode.parent.parent.name.getText(sf)))
        ) {
          const attrName =
            ts.isJsxExpression(astNode.parent) && ts.isJsxAttribute(astNode.parent.parent)
              ? astNode.parent.parent.name.getText(sf)
              : undefined;
          const enclosingComp = findEnclosingComponentName(astNode, sf);
          const symName = fnName || `${enclosingComp ?? 'Component'}.${attrName ?? 'handler'}`;
          addNode('HANDLER', file.relativePath, symName, sf, astNode, {
            triggerKind: attrName ?? 'named-handler',
            enclosingSymbol: enclosingComp
          });
          return;
        }

        // API Client vs Service function
        if (fnName && !/^use[A-Z]/.test(fnName)) {
          const isApiClientFile =
            /(^|\/)(clients?|api|lib)\//i.test(file.relativePath) &&
            /\b(fetch|axios|trpc|apiClient|httpClient)\b/i.test(fnText) &&
            !/\b(db|prisma|drizzle|findUnique|findMany|create|update)\b/.test(fnText);

          const isServiceFile =
            /(^|\/)(services?|server|domain|repositories?|actions?)\//i.test(file.relativePath) ||
            (/\b(db|prisma|drizzle|stripe|s3|resend)\b/i.test(fnText) && file.role !== 'api');

          if (isApiClientFile) {
            addNode('API_CLIENT', file.relativePath, fnName, sf, astNode, {
              targetUrls: extractApiUrls(fnText)
            });
            return;
          }

          if (isServiceFile) {
            addNode('SERVICE', file.relativePath, fnName, sf, astNode, {
              exported: isExportedFunction(astNode)
            });
            return;
          }
        }
      }

      // 2. JSX <form> / <Form> elements
      if (ts.isJsxOpeningElement(astNode) || ts.isJsxSelfClosingElement(astNode)) {
        const tag = astNode.tagName.getText(sf);
        if (tag === 'form' || tag === 'Form') {
          const enclosingComp = findEnclosingComponentName(astNode, sf) ?? 'Form';
          const submitAttr = getJsxAttributeText(astNode, 'onSubmit', sf);
          const actionAttr = getJsxAttributeText(astNode, 'action', sf);
          addNode('FORM', file.relativePath, `${enclosingComp}.form`, sf, astNode, {
            enclosingSymbol: enclosingComp,
            submitTarget: submitAttr,
            actionTarget: actionAttr
          });
        }
      }

      // 3. Express / Fastify / Hono route definitions: app.post('/api/...', ...)
      if (
        ts.isCallExpression(astNode) &&
        ts.isPropertyAccessExpression(astNode.expression) &&
        /^(get|post|put|patch|delete)$/i.test(astNode.expression.name.text) &&
        astNode.arguments.length >= 2 &&
        ts.isStringLiteral(astNode.arguments[0]!) &&
        astNode.arguments[0].text.startsWith('/')
      ) {
        const receiver = astNode.expression.expression.getText(sf);
        if (/^(app|router|server)$/i.test(receiver)) {
          const method = astNode.expression.name.text.toUpperCase();
          const routePath = astNode.arguments[0].text;
          addNode('API_ROUTE', file.relativePath, `${method} ${routePath}`, sf, astNode, {
            httpMethod: method,
            routePath
          });
        }
      }

      // 4. Database operations & models (db.users.findUnique, prisma.order.create, supabase.from('profiles').update)
      if (ts.isCallExpression(astNode) && ts.isPropertyAccessExpression(astNode.expression)) {
        const exprText = astNode.expression.getText(sf);
        const methodName = astNode.expression.name.text;

        const dbMatch = exprText.match(
          /^(db|prisma|drizzle)\.([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+)$/
        );
        if (dbMatch && (DB_METHODS_READ.has(methodName) || DB_METHODS_WRITE.has(methodName))) {
          const [, orm, model, op] = dbMatch;
          const kind = DB_METHODS_WRITE.has(methodName) ? 'write' : 'read';
          addNode(
            'DATABASE_OPERATION',
            file.relativePath,
            `${orm}.${model}.${op}`,
            sf,
            astNode,
            { orm, model, operation: op, kind }
          );

          if (model && !localDbModels.has(model)) {
            localDbModels.add(model);
            addNode('DATABASE_MODEL', file.relativePath, model, sf, astNode, {
              modelName: model,
              orm
            });
          }
          return;
        }

        // Supabase: supabase.from('profiles').update(...)
        const supaMatch = exprText.match(/supabase\.from\(['"`]([a-zA-Z0-9_]+)['"`]\)\.([a-zA-Z0-9_]+)$/);
        if (supaMatch) {
          const [, model, op] = supaMatch;
          const kind = /^(insert|update|upsert|delete)$/i.test(op ?? '') ? 'write' : 'read';
          addNode(
            'DATABASE_OPERATION',
            file.relativePath,
            `supabase.${model}.${op}`,
            sf,
            astNode,
            { orm: 'supabase', model, operation: op, kind }
          );
          if (model && !localDbModels.has(model)) {
            localDbModels.add(model);
            addNode('DATABASE_MODEL', file.relativePath, model, sf, astNode, {
              modelName: model,
              orm: 'supabase'
            });
          }
          return;
        }

        // External integrations: stripe.*, s3.*, resend.*, auth/signIn, URL.createObjectURL, localStorage.setItem
        if (/^stripe\./i.test(exprText)) {
          const key = `Stripe:${exprText}`;
          if (!localExtIntegrations.has(key)) {
            localExtIntegrations.add(key);
            addNode('EXTERNAL_INTEGRATION', file.relativePath, exprText, sf, astNode, {
              provider: 'stripe',
              operation: methodName
            });
          }
        } else if (/^(s3|storage|bucket)\.(putObject|upload|uploadBytes)/i.test(exprText)) {
          const key = `Storage:${exprText}`;
          if (!localExtIntegrations.has(key)) {
            localExtIntegrations.add(key);
            addNode('EXTERNAL_INTEGRATION', file.relativePath, exprText, sf, astNode, {
              provider: 'cloud-storage',
              operation: methodName
            });
          }
        } else if (/^(resend|mailer|sendgrid)\./i.test(exprText)) {
          const key = `Email:${exprText}`;
          if (!localExtIntegrations.has(key)) {
            localExtIntegrations.add(key);
            addNode('EXTERNAL_INTEGRATION', file.relativePath, exprText, sf, astNode, {
              provider: 'email',
              operation: methodName
            });
          }
        } else if (exprText === 'URL.createObjectURL' || exprText === 'window.URL.createObjectURL') {
          addNode('DATA_SOURCE', file.relativePath, 'URL.createObjectURL', sf, astNode, {
            sourceKind: 'browser-preview'
          });
        } else if (/^(localStorage|sessionStorage)\.(setItem|getItem)$/.test(exprText)) {
          addNode('DATA_SOURCE', file.relativePath, exprText, sf, astNode, {
            sourceKind: 'browser-storage'
          });
        }
      }

      // 5. Mock modules / fixture arrays / static data sources
      if (file.role === 'fixture-module' && ts.isVariableDeclaration(astNode) && astNode.initializer) {
        if (ts.isIdentifier(astNode.name) && ts.isArrayLiteralExpression(astNode.initializer)) {
          addNode('DATA_SOURCE', file.relativePath, astNode.name.text, sf, astNode, {
            sourceKind: 'mock-module'
          });
        }
      }

      // Hardcoded arrays inside components/services (e.g. dashboardMetrics, revenueChartData, staticOrders)
      if (
        file.role !== 'fixture-module' &&
        ts.isVariableDeclaration(astNode) &&
        ts.isIdentifier(astNode.name) &&
        astNode.initializer &&
        ts.isArrayLiteralExpression(astNode.initializer) &&
        astNode.initializer.elements.length >= 2 &&
        /(metrics|stats|chart|series|orders|notifications|users|products|analytics)/i.test(
          astNode.name.text
        )
      ) {
        addNode('DATA_SOURCE', file.relativePath, astNode.name.text, sf, astNode, {
          sourceKind: 'hardcoded-array'
        });
      }
    });
  }

  return {
    nodes,
    nodesById,
    nodesByFile,
    astNodeById,
    truncated,
    truncationReasons
  };
}

function inferPageRoutePath(relativePath: string): string {
  const appMatch = relativePath.match(NEXT_APP_PAGE_RE);
  if (appMatch) {
    const seg = appMatch[1] ?? '';
    const cleaned = seg
      .split('/')
      .filter((s) => s && !s.startsWith('('))
      .join('/');
    return cleaned ? `/${cleaned}` : '/';
  }
  const pagesMatch = relativePath.match(NEXT_PAGES_PAGE_RE);
  if (pagesMatch) {
    const seg = (pagesMatch[1] ?? '').replace(/\/index$/i, '').replace(/^index$/i, '');
    return seg ? `/${seg}` : '/';
  }
  return '/';
}

function inferApiRoutePath(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/');
  const appApi = normalized.match(/(?:^|\/)app(\/api\/.*)\/route\.(ts|tsx|js|jsx)$/i);
  if (appApi) {
    return appApi[1]!;
  }
  const pagesApi = normalized.match(/(?:^|\/)pages(\/api\/.*)\.(ts|tsx|js|jsx)$/i);
  if (pagesApi) {
    return pagesApi[1]!.replace(/\/index$/i, '');
  }
  return `/${path.posix.basename(normalized, path.posix.extname(normalized))}`;
}

function containsJsx(node: ts.Node): boolean {
  let found = false;
  visitAst(node, (inner) => {
    if (
      ts.isJsxElement(inner) ||
      ts.isJsxSelfClosingElement(inner) ||
      ts.isJsxFragment(inner)
    ) {
      found = true;
    }
  });
  return found;
}

function findEnclosingComponentName(node: ts.Node, sf: ts.SourceFile): string | undefined {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (isFunctionLike(current)) {
      const name = getFunctionName(current, sf);
      if (name && /^[A-Z]/.test(name)) {
        return name;
      }
    }
    current = current.parent;
  }
  return undefined;
}

function isDefaultExportedFn(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const mods = ts.getModifiers(node);
  return Boolean(mods?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword));
}

function isExportedFunction(node: ts.Node): boolean {
  if (ts.canHaveModifiers(node)) {
    const mods = ts.getModifiers(node);
    if (mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      return true;
    }
  }
  if (node.parent && ts.isVariableDeclaration(node.parent)) {
    const stmt = node.parent.parent?.parent;
    if (stmt && ts.canHaveModifiers(stmt)) {
      const mods = ts.getModifiers(stmt);
      return Boolean(mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
    }
  }
  return false;
}

function getJsxAttributeText(
  el: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
  attrName: string,
  sf: ts.SourceFile
): string | undefined {
  for (const prop of el.attributes.properties) {
    if (!ts.isJsxAttribute(prop)) continue;
    if (prop.name.getText(sf) !== attrName || !prop.initializer) continue;
    if (ts.isStringLiteral(prop.initializer)) {
      return prop.initializer.text;
    }
    if (ts.isJsxExpression(prop.initializer) && prop.initializer.expression) {
      return prop.initializer.expression.getText(sf);
    }
  }
  return undefined;
}

function extractApiUrls(text: string): string[] {
  const matches = text.match(/['"`](\/api\/[^'"`\s)]+)['"`]/g) ?? [];
  return [...new Set(matches.map((m) => m.slice(1, -1)))];
}
