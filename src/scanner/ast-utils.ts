import ts from 'typescript';
import type { ProjectIndex } from '../types/index.js';

export interface SourcePosition {
  line: number;
  column: number;
}

export function getPosition(sourceFile: ts.SourceFile, node: ts.Node): SourcePosition {
  const pos = node.getStart(sourceFile);
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(pos);
  return {
    line: line + 1,
    column: character + 1
  };
}

export function getPositionFromOffset(sourceFile: ts.SourceFile, offset: number): SourcePosition {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(offset);
  return {
    line: line + 1,
    column: character + 1
  };
}

export function getEvidenceSnippet(
  sourceFile: ts.SourceFile,
  node: ts.Node,
  maxLength = 140
): string {
  const raw = node.getText(sourceFile).replace(/\s+/g, ' ').trim();
  if (raw.length <= maxLength) {
    return raw;
  }
  return `${raw.slice(0, maxLength - 3)}...`;
}

export function hasIgnoreDirective(sourceFile: ts.SourceFile, node: ts.Node): boolean {
  const fullText = sourceFile.getFullText();
  const nodeStart = node.getStart(sourceFile);
  const leadingTrivia = fullText.slice(Math.max(0, node.getFullStart()), nodeStart);

  if (/nopretend-(ignore|disable-next-line)/i.test(leadingTrivia)) {
    return true;
  }

  // Also check the immediately preceding line for a standalone comment
  const { line } = sourceFile.getLineAndCharacterOfPosition(nodeStart);
  if (line > 0) {
    const lineStarts = sourceFile.getLineStarts();
    const prevLineStart = lineStarts[line - 1] ?? 0;
    const prevLineEnd = lineStarts[line] ?? nodeStart;
    const prevLineText = fullText.slice(prevLineStart, prevLineEnd);
    if (/nopretend-(ignore|disable-next-line)/i.test(prevLineText)) {
      return true;
    }
  }

  return false;
}

export function visitAst(node: ts.Node, visitor: (n: ts.Node) => void): void {
  visitor(node);
  ts.forEachChild(node, (child) => visitAst(child, visitor));
}

export function isInsideConditionalEnvironmentGuard(node: ts.Node, sourceFile: ts.SourceFile): boolean {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (ts.isIfStatement(current)) {
      const condText = current.expression.getText(sourceFile);
      if (
        /NODE_ENV\s*===?\s*['"`](test|development)['"`]/i.test(condText) ||
        /\b(isDemo|demoMode|useMock|useMocks|USE_MOCKS|ENABLE_MOCKS|MOCK_MODE|isTest)\b/i.test(
          condText
        )
      ) {
        return true;
      }
    }
    current = current.parent;
  }
  return false;
}

export type FunctionLikeNode =
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction
  | ts.MethodDeclaration;

export function isFunctionLike(node: ts.Node): node is FunctionLikeNode {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node)
  );
}

export function getFunctionName(node: ts.Node, sourceFile: ts.SourceFile): string | undefined {
  if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) {
    return node.name?.getText(sourceFile);
  }
  if (ts.isFunctionExpression(node) && node.name) {
    return node.name.getText(sourceFile);
  }
  if (node.parent) {
    if (ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) {
      return node.parent.name.text;
    }
    if (ts.isPropertyAssignment(node.parent)) {
      return node.parent.name.getText(sourceFile);
    }
    if (ts.isJsxExpression(node.parent) && ts.isJsxAttribute(node.parent.parent)) {
      return node.parent.parent.name.getText(sourceFile);
    }
  }
  return undefined;
}

export function getEnclosingFunctionName(node: ts.Node, sourceFile: ts.SourceFile): string | undefined {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (isFunctionLike(current)) {
      const name = getFunctionName(current, sourceFile);
      if (name) return name;
    }
    current = current.parent;
  }
  return undefined;
}

export function buildLocalFunctionMap(
  sourceFile: ts.SourceFile
): Map<string, FunctionLikeNode> {
  const map = new Map<string, FunctionLikeNode>();

  visitAst(sourceFile, (node) => {
    if (isFunctionLike(node)) {
      const name = getFunctionName(node, sourceFile);
      if (name && !map.has(name)) {
        map.set(name, node);
      }
    }
  });

  return map;
}

export function extractComponentPropIdentifiers(sourceFile: ts.SourceFile): Set<string> {
  const propNames = new Set<string>();

  for (const stmt of sourceFile.statements) {
    const candidates: FunctionLikeNode[] = [];
    if (ts.isFunctionDeclaration(stmt)) {
      candidates.push(stmt);
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!decl.initializer) continue;
        const unwrapped = unwrapComponentWrapper(decl.initializer);
        if (unwrapped && isFunctionLike(unwrapped)) {
          candidates.push(unwrapped);
        }
      }
    } else if (ts.isExportAssignment(stmt)) {
      const unwrapped = unwrapComponentWrapper(stmt.expression);
      if (unwrapped && isFunctionLike(unwrapped)) {
        candidates.push(unwrapped);
      }
    }

    for (const fn of candidates) {
      const fnName = getFunctionName(fn, sourceFile) ?? getWrappedComponentName(fn, sourceFile) ?? '';
      // Likely a React component (PascalCase or default export taking props)
      const firstParam = fn.parameters[0];
      if (!firstParam) continue;
      if (/^[A-Z]/.test(fnName) || ts.isExportAssignment(fn.parent)) {
        if (ts.isObjectBindingPattern(firstParam.name)) {
          for (const elem of firstParam.name.elements) {
            if (ts.isIdentifier(elem.name)) {
              propNames.add(elem.name.text);
            }
          }
        } else if (ts.isIdentifier(firstParam.name)) {
          propNames.add(firstParam.name.text);
        }
      }
    }
  }

  return propNames;
}

function unwrapComponentWrapper(expr: ts.Expression): ts.Expression | undefined {
  if (isFunctionLike(expr)) return expr;
  if (ts.isCallExpression(expr) && expr.arguments.length >= 1) {
    const callee = expr.expression.getText();
    if (/^(React\.)?(memo|forwardRef)$/.test(callee)) {
      return unwrapComponentWrapper(expr.arguments[0]!);
    }
  }
  return undefined;
}

function getWrappedComponentName(node: ts.Node, sourceFile: ts.SourceFile): string | undefined {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (ts.isVariableDeclaration(current) && ts.isIdentifier(current.name)) {
      return current.name.text;
    }
    if (ts.isExportAssignment(current)) {
      return 'DefaultComponent';
    }
    current = current.parent;
  }
  return getFunctionName(node, sourceFile);
}

const NETWORK_OR_PERSISTENCE_CALLEES = [
  'fetch',
  'axios',
  'ky',
  'got',
  'superagent',
  'request',
  'useMutation',
  'mutate',
  'mutateAsync',
  'signIn',
  'signOut',
  'signUp',
  'setDoc',
  'addDoc',
  'updateDoc',
  'deleteDoc',
  'sendBeacon',
  'confirmPayment',
  'confirmCardPayment',
  'createPaymentMethod',
  'confirmSetup'
];

const NETWORK_OR_PERSISTENCE_RECEIVERS = [
  'axios',
  'api',
  'apiclient',
  'httpclient',
  'client',
  'trpc',
  'supabase',
  'prisma',
  'db',
  'drizzle',
  'firestore',
  'firebase',
  'stripe',
  'storage',
  'localstorage',
  'sessionstorage',
  'indexeddb',
  'cookies',
  'auth',
  'graphql',
  'mutation',
  'router', // wait: router.push alone is navigation, handled separately below!
  'actions',
  'serveractions',
  'fs',
  'promises'
];

const NETWORK_METHOD_NAMES = new Set([
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'request',
  'mutate',
  'mutateasync',
  'query',
  'execute',
  'findmany',
  'findunique',
  'findfirst',
  'create',
  'update',
  'upsert',
  'remove',
  'save',
  'insert',
  'upload',
  'setitem',
  'getitem',
  'removeitem',
  'writefile',
  'from',
  'rpc',
  'invoke',
  'confirmpayment',
  'confirmcardpayment',
  'createpaymentmethod',
  'confirmsetup',
  'redirecttocheckout',
  'signinwithpassword',
  'signinwithoauth',
  'signin',
  'signup',
  'signout'
]);

const API_PATH_HINT_RE = /^['"`](\/api\/|https?:\/\/)/i;

export interface PersistenceAnalysis {
  hasNetworkCall: boolean;
  hasStoragePersistence: boolean;
  hasPropDelegation: boolean;
  matchedSignals: string[];
}

export interface CrossFilePersistenceContext {
  filePath: string;
  project: ProjectIndex;
}

export function analyzePersistenceSignals(
  rootNode: ts.Node,
  sourceFile: ts.SourceFile,
  localFunctions?: Map<string, FunctionLikeNode>,
  propIdentifiers?: Set<string>,
  visitedFunctions = new Set<string>(),
  crossFile?: CrossFilePersistenceContext
): PersistenceAnalysis {
  const result: PersistenceAnalysis = {
    hasNetworkCall: false,
    hasStoragePersistence: false,
    hasPropDelegation: false,
    matchedSignals: []
  };

  const fileImports = crossFile
    ? crossFile.project.importsByFile.get(crossFile.filePath) ?? []
    : [];

  visitAst(rootNode, (node) => {
    // Check string literals like '/api/...' passed to calls
    if (ts.isCallExpression(node)) {
      const expr = node.expression;
      const calleeText = expr.getText(sourceFile);
      const lowerCallee = calleeText.toLowerCase();

      // Skip router.push / router.replace / navigate() - navigation is not persistence
      if (/^(router|navigation)\.(push|replace|back|refresh)$/.test(lowerCallee)) {
        return;
      }

      if (ts.isIdentifier(expr)) {
        const name = expr.text;
        if (NETWORK_OR_PERSISTENCE_CALLEES.includes(name)) {
          result.hasNetworkCall = true;
          result.matchedSignals.push(name);
        }

        // Check if calling a component callback prop like onSave(...) or onSubmit(...)
        if (
          propIdentifiers?.has(name) &&
          /^on[A-Z]|^(save|submit|update|create|delete|upload|remove|mutate)/i.test(name)
        ) {
          result.hasPropDelegation = true;
          result.matchedSignals.push(`prop:${name}`);
        }

        // Cross-file 1-hop helper resolution (API/DB/storage calls hidden behind imported helpers)
        if (crossFile) {
          const importEdge = fileImports.find((edge) => edge.importedNames.includes(name));
          if (importEdge?.resolvedRelativePath) {
            const exportedSet = crossFile.project.exportedPersistenceSymbols.get(
              importEdge.resolvedRelativePath
            );
            if (exportedSet?.has(name) || exportedSet?.has('default')) {
              result.hasNetworkCall = true;
              result.matchedSignals.push(`imported:${importEdge.resolvedRelativePath}#${name}`);
            }
          }
        }

        // Follow local helper function within the same file (bounded recursion)
        if (localFunctions && !visitedFunctions.has(name)) {
          const targetFn = localFunctions.get(name);
          if (targetFn) {
            visitedFunctions.add(name);
            const nested = analyzePersistenceSignals(
              targetFn,
              sourceFile,
              localFunctions,
              propIdentifiers,
              visitedFunctions,
              crossFile
            );
            if (nested.hasNetworkCall) result.hasNetworkCall = true;
            if (nested.hasStoragePersistence) result.hasStoragePersistence = true;
            if (nested.hasPropDelegation) result.hasPropDelegation = true;
            result.matchedSignals.push(...nested.matchedSignals);
          }
        }
      } else if (ts.isPropertyAccessExpression(expr)) {
        const propName = expr.name.text.toLowerCase();
        const receiverRaw = expr.expression.getText(sourceFile);
        const receiverText = receiverRaw.toLowerCase();

        // props.onSubmit(...) or any named prop object (e.g. `handlers.onSave(...)`)
        if (
          propIdentifiers?.has(receiverRaw) &&
          /^on[a-z]+|^(save|submit|update|delete|create|upload)/i.test(expr.name.text)
        ) {
          result.hasPropDelegation = true;
          result.matchedSignals.push(`${receiverRaw}.${expr.name.text}`);
        }

        // Cross-file imported client object (e.g. `paymentApi.charge(...)` where paymentApi comes from a persistence module)
        if (crossFile) {
          const rootIdent = receiverRaw.split('.')[0] ?? '';
          const importEdge = fileImports.find((edge) => edge.importedNames.includes(rootIdent));
          if (
            importEdge?.resolvedRelativePath &&
            crossFile.project.persistenceFiles.has(importEdge.resolvedRelativePath)
          ) {
            result.hasNetworkCall = true;
            result.matchedSignals.push(`imported:${importEdge.resolvedRelativePath}#${calleeText}`);
          }
        }

        if (
          receiverText === 'localstorage' ||
          receiverText === 'sessionstorage' ||
          receiverText.includes('indexeddb') ||
          receiverText.includes('cookies')
        ) {
          if (propName === 'setitem' || propName === 'set' || propName === 'put' || propName === 'add') {
            result.hasStoragePersistence = true;
            result.matchedSignals.push(calleeText);
          }
        }

        if (
          NETWORK_OR_PERSISTENCE_RECEIVERS.some(
            (recv) => receiverText === recv || receiverText.endsWith(`.${recv}`) || receiverText.startsWith(`${recv}.`)
          ) &&
          NETWORK_METHOD_NAMES.has(propName)
        ) {
          if (
            receiverText.includes('prisma') ||
            receiverText.includes('drizzle') ||
            receiverText === 'db' ||
            receiverText.startsWith('db.') ||
            receiverText.includes('storage') ||
            receiverText.includes('fs')
          ) {
            result.hasStoragePersistence = true;
          } else {
            result.hasNetworkCall = true;
          }
          result.matchedSignals.push(calleeText);
        }

        // e.g. userService.updateProfile(...) or api.login(...)
        if (
          /(service|client|api|repo|repository|store|mutation|actions)$/i.test(
            expr.expression.getText(sourceFile)
          ) &&
          !/^console$/i.test(receiverText)
        ) {
          result.hasNetworkCall = true;
          result.matchedSignals.push(calleeText);
        }
      }

      // Argument contains '/api/...' or 'https://...'
      for (const arg of node.arguments) {
        const argText = arg.getText(sourceFile);
        if (API_PATH_HINT_RE.test(argText)) {
          result.hasNetworkCall = true;
          result.matchedSignals.push(argText);
        }
      }
    }

    // Also check JSX <form action={serverAction}> or method="post"
    if (ts.isJsxAttribute(node)) {
      const attrName = node.name.getText(sourceFile);
      if (attrName === 'action' && node.initializer && !ts.isStringLiteral(node.initializer)) {
        result.hasNetworkCall = true;
        result.matchedSignals.push('form:action');
      }
    }
  });

  return result;
}

export function getStatementsInFunction(fn: FunctionLikeNode): ts.Statement[] {
  if (!fn.body) return [];
  if (ts.isBlock(fn.body)) {
    return [...fn.body.statements];
  }
  return [];
}

export function isPreventDefaultCall(stmt: ts.Statement, sourceFile: ts.SourceFile): boolean {
  if (!ts.isExpressionStatement(stmt)) return false;
  const text = stmt.expression.getText(sourceFile).trim();
  return /^[a-zA-Z_$][\w$]*\.preventDefault\(\)$/.test(text);
}

export function isStopPropagationCall(stmt: ts.Statement, sourceFile: ts.SourceFile): boolean {
  if (!ts.isExpressionStatement(stmt)) return false;
  const text = stmt.expression.getText(sourceFile).trim();
  return /^[a-zA-Z_$][\w$]*\.stopPropagation\(\)$/.test(text);
}

export function isConsoleCallStatement(stmt: ts.Statement, sourceFile: ts.SourceFile): boolean {
  if (!ts.isExpressionStatement(stmt)) return false;
  return isConsoleCallExpression(stmt.expression, sourceFile);
}

export function isConsoleCallExpression(expr: ts.Expression, sourceFile: ts.SourceFile): boolean {
  if (!ts.isCallExpression(expr)) return false;
  const callee = expr.expression.getText(sourceFile);
  return /^console\.(log|info|debug|warn|trace)$/i.test(callee);
}

export function hasTodoCommentInsideNode(node: ts.Node, sourceFile: ts.SourceFile): string | undefined {
  const text = node.getText(sourceFile);
  const match = text.match(/\/\/\s*(TODO|FIXME|PLACEHOLDER|STUB)\b[:\s-]*(.*)/i);
  if (match) {
    return match[0].trim();
  }
  const blockMatch = text.match(/\/\*\s*(TODO|FIXME|PLACEHOLDER|STUB)\b[\s\S]*?\*\//i);
  if (blockMatch) {
    return blockMatch[0].replace(/\s+/g, ' ').trim();
  }
  return undefined;
}
