import ts from 'typescript';
import type { Detector, DetectorContext, Finding } from '../types/index.js';
import {
  analyzePersistenceSignals,
  buildLocalFunctionMap,
  type CrossFilePersistenceContext,
  extractComponentPropIdentifiers,
  type FunctionLikeNode,
  getEvidenceSnippet,
  getFunctionName,
  getPosition,
  hasIgnoreDirective,
  isFunctionLike,
  isInsideConditionalEnvironmentGuard,
  visitAst
} from '../scanner/ast-utils.js';

const PAYMENT_HANDLER_RE =
  /(pay|payment|checkout|purchase|charge|billing|subscribe|placeOrder|submitOrder|createOrder)/i;
const AUTH_HANDLER_RE =
  /^(handle|on)?(login|signin|signUp|signup|register|authenticate|forgotPassword|resetPassword)/i;
const ACTION_HANDLER_RE =
  /^(handle|on)(Submit|Save|Update|Create|Upload|Send|Confirm|Verify|Checkout|Pay|Payment|Subscribe|Login|SignIn|SignUp|Register|Export|Book|Reserve|Apply)/i;

const SUCCESS_SETTER_RE =
  /^set(Success|IsSuccess|Submitted|IsSubmitted|Paid|IsPaid|Completed|IsCompleted|OrderComplete|PaymentSuccess|Uploaded|IsUploaded|Sent|IsSent|Authenticated|IsAuthenticated|LoggedIn|IsLoggedIn|Confirmed|Booked|Subscribed|Status|Step)$/i;

const DISMISS_RESET_SETTER_RE =
  /^set(Copied|ShowToast|Toast|Visible|Open|IsOpen|Banner|Alert|Highlight|Flash)$/i;

const SUCCESS_TOAST_RE = /\b(toast|notify|notification|message)\.(success)\b/i;

export class SimulatedSuccessDetector implements Detector {
  readonly id = 'simulated-success';
  readonly name = 'Simulated Success Detector';
  readonly description =
    'Detects simulated async loading delays, fake payment/auth confirmations, and success states triggered without any real backend or storage operation.';

  detect(context: DetectorContext): Finding[] {
    const { file, project } = context;

    if (
      file.role === 'test' ||
      file.role === 'demo' ||
      file.role === 'config' ||
      file.role === 'fixture-module' ||
      file.role === 'ui-primitive' ||
      !file.sourceFile
    ) {
      return [];
    }

    const sf = file.sourceFile;
    const localFunctions = buildLocalFunctionMap(sf);
    const propIdentifiers = extractComponentPropIdentifiers(sf);
    const crossFile: CrossFilePersistenceContext = { filePath: file.relativePath, project };
    const findings: Finding[] = [];
    const flaggedFunctions = new Set<number>();

    visitAst(sf, (node) => {
      if (hasIgnoreDirective(sf, node)) return;
      if (isInsideConditionalEnvironmentGuard(node, sf)) return;

      // 1. Inspect `new Promise(resolve => setTimeout(...))` artificial API delays
      if (ts.isNewExpression(node) && node.expression.getText(sf) === 'Promise') {
        const promiseText = node.getText(sf);
        if (/setTimeout\s*\(/.test(promiseText)) {
          if (isInsidePromiseRace(node, sf)) return;
          const enclosingFn = findEnclosingFunction(node);
          if (enclosingFn) {
            const fnText = enclosingFn.getText(sf);
            if (/\b(window\.)?clearTimeout\s*\(/.test(fnText)) return;

            const persistence = analyzePersistenceSignals(
              enclosingFn,
              sf,
              localFunctions,
              propIdentifiers,
              new Set(),
              crossFile
            );
            if (!persistence.hasNetworkCall && !persistence.hasStoragePersistence) {
              const fnName = getFunctionName(enclosingFn, sf) ?? 'async operation';
              const fnSignals = inspectHandlerSignals(enclosingFn, sf);
              const hasHardcodedReturn = hasStaticArrayOrObjectReturn(enclosingFn, sf);
              // Avoid flagging debounce/throttle/sleep/rate-limit/heartbeat helpers unless they emit success or static data
              if (
                (/debounce|throttle|sleep|delay|wait|pace|ratelimit|backoff|retry|heartbeat/i.test(fnName) ||
                  /heartbeat\s*\(/.test(fnText)) &&
                !fnSignals.hasSuccessSignal &&
                !fnSignals.hasSyntheticId &&
                !hasHardcodedReturn
              ) {
                return;
              }

              const hasStrongContext =
                fnSignals.hasSuccessSignal ||
                fnSignals.hasSyntheticId ||
                hasHardcodedReturn ||
                ACTION_HANDLER_RE.test(fnName) ||
                PAYMENT_HANDLER_RE.test(fnName) ||
                AUTH_HANDLER_RE.test(fnName) ||
                /^(fetch|load|mock|fake|simulate)/i.test(fnName);

              const confidence = hasStrongContext ? 'high' : 'medium';
              const pos = getPosition(sf, node);
              flaggedFunctions.add(enclosingFn.getStart(sf));
              findings.push({
                ruleId: 'NP-SIM-001',
                classification: 'SUSPICIOUS',
                severity: 'high',
                confidence,
                severityRationale:
                  'High impact: artificial async delay mimics a live backend call where none was detected.',
                confidenceRationale:
                  confidence === 'high'
                    ? 'High confidence: Promise-wrapped setTimeout() appears inside an action/load operation returning static data or setting success state without a network/storage call.'
                    : 'Medium confidence: Promise-wrapped setTimeout() appears without a detected network call, though background timing or external orchestration is possible.',
                filePath: file.relativePath,
                line: pos.line,
                column: pos.column,
                evidence: getEvidenceSnippet(sf, node),
                explanation: `Function "${fnName}" uses a Promise-wrapped setTimeout() delay without any underlying network request or database call, simulating asynchronous API latency.`,
                whyItMatters:
                  'Artificial delays make mocked workflows feel real during demos while silently skipping server persistence.',
                suggestedInvestigation:
                  'Verify whether this artificial delay stands in for a missing backend API integration.',
                detector: this.id,
                verificationHint: 'REQUIRES_RUNTIME_CHECK'
              });
            }
          }
        }
      }

      // 2. Inspect action/payment/auth functions & JSX event handlers
      if (isFunctionLike(node) && !ts.isParameter(node.parent)) {
        if (flaggedFunctions.has(node.getStart(sf))) return;

        const fnName = getFunctionName(node, sf) ?? '';
        // Skip PascalCase React component functions; inspect their inner handlers instead
        if (/^[A-Z]/.test(fnName) && !/^(GET|POST|PUT|PATCH|DELETE)$/.test(fnName)) {
          return;
        }
        const isRelevantHandler =
          ACTION_HANDLER_RE.test(fnName) ||
          PAYMENT_HANDLER_RE.test(fnName) ||
          AUTH_HANDLER_RE.test(fnName) ||
          fnName === 'onSubmit';

        if (!isRelevantHandler) return;

        const persistence = analyzePersistenceSignals(
          node,
          sf,
          localFunctions,
          propIdentifiers,
          new Set(),
          crossFile
        );
        if (
          persistence.hasNetworkCall ||
          persistence.hasStoragePersistence ||
          persistence.hasPropDelegation
        ) {
          return;
        }

        const analysis = inspectHandlerSignals(node, sf);

        // Skip legitimate UI timers (debounce with clearTimeout, or resetting copied/toast to false)
        if (analysis.hasClearTimeout || analysis.isPureDismissReset) {
          return;
        }

        // NP-SIM-003: Fake payment / checkout confirmation
        if (
          PAYMENT_HANDLER_RE.test(fnName) &&
          (analysis.hasSuccessSignal || analysis.hasSyntheticId || analysis.hasSuspiciousTimeout)
        ) {
          const targetNode = analysis.primarySignalNode ?? node;
          const pos = getPosition(sf, targetNode);
          flaggedFunctions.add(node.getStart(sf));
          const hasStrongMockEvidence = analysis.hasSyntheticId || analysis.hasSuspiciousTimeout;
          const confidence = hasStrongMockEvidence ? 'high' : 'medium';
          findings.push({
            ruleId: 'NP-SIM-003',
            classification: 'MOCKED',
            severity: confidence === 'high' ? 'critical' : 'high',
            confidence,
            severityRationale:
              confidence === 'high'
                ? 'Critical impact: payment/checkout flow confirms purchase without invoking a payment processor or backend endpoint.'
                : 'High impact: payment handler transitions to success state without a directly observed payment call.',
            confidenceRationale: hasStrongMockEvidence
              ? 'High confidence: handler simulates payment via setTimeout() and/or locally generated transaction IDs with no payment SDK/API call.'
              : 'Medium confidence: handler sets payment success state without a direct fetch/SDK call, though external context/store handling is possible.',
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence: getEvidenceSnippet(sf, targetNode),
            explanation: `Payment/checkout handler "${fnName}" simulates payment completion${analysis.hasSyntheticId ? ' with a locally generated transaction/order ID' : ''} without calling Stripe, a payment SDK, or a backend checkout endpoint.`,
            whyItMatters:
              'Users receive order/payment confirmation receipts even though no charge or payment intent was ever created.',
            suggestedInvestigation:
              'Inspect checkout integration end-to-end and verify whether any payment intent or server charge is created.',
            detector: this.id,
            verificationHint: 'REQUIRES_RUNTIME_CHECK'
          });
          return;
        }

        // NP-SIM-004: Fake authentication success
        if (
          AUTH_HANDLER_RE.test(fnName) &&
          (analysis.hasSuccessSignal || analysis.hasSuspiciousTimeout)
        ) {
          const targetNode = analysis.primarySignalNode ?? node;
          const pos = getPosition(sf, targetNode);
          flaggedFunctions.add(node.getStart(sf));
          const confidence = analysis.hasSuspiciousTimeout || analysis.hasSuccessSignal ? 'high' : 'medium';
          findings.push({
            ruleId: 'NP-SIM-004',
            classification: 'MOCKED',
            severity: confidence === 'high' ? 'critical' : 'high',
            confidence,
            severityRationale:
              'Critical impact: authentication flow grants logged-in/authenticated state locally without server verification.',
            confidenceRationale:
              'High confidence: auth handler sets authenticated/success state directly or via setTimeout() with no auth provider or API call.',
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence: getEvidenceSnippet(sf, targetNode),
            explanation: `Authentication handler "${fnName}" grants authenticated/success state locally without invoking a real auth provider or backend login endpoint.`,
            whyItMatters:
              'Simulated login creates a false security boundary and fails to establish a real server session.',
            suggestedInvestigation:
              'Verify whether credentials are actually validated server-side and check network requests during login.',
            detector: this.id,
            verificationHint: 'REQUIRES_RUNTIME_CHECK'
          });
          return;
        }

        // NP-SIM-001: setTimeout simulating operation completion
        if (analysis.hasSuspiciousTimeout && analysis.hasSuccessSignal) {
          const targetNode = analysis.timeoutNode ?? node;
          const pos = getPosition(sf, targetNode);
          flaggedFunctions.add(node.getStart(sf));
          findings.push({
            ruleId: 'NP-SIM-001',
            classification: 'SUSPICIOUS',
            severity: 'high',
            confidence: 'high',
            severityRationale:
              'High impact: user action appears to complete asynchronously while performing no real operation.',
            confidenceRationale:
              'High confidence: setTimeout() directly sets success/completion state with no clearTimeout() or network/storage call.',
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence: getEvidenceSnippet(sf, targetNode),
            explanation: `Handler "${fnName}" uses setTimeout() to transition into a success/completed state with no detectable API, server action, or storage operation.`,
            whyItMatters:
              'Users see a loading spinner followed by a success confirmation while their data is never saved.',
            suggestedInvestigation:
              'Confirm whether setTimeout() is mocking async completion where a real request should occur.',
            detector: this.id,
            verificationHint: 'REQUIRES_RUNTIME_CHECK'
          });
          return;
        }

        // NP-SIM-002: Success state set without an underlying operation
        if (analysis.hasSuccessSignal) {
          const targetNode = analysis.primarySignalNode ?? node;
          const pos = getPosition(sf, targetNode);
          flaggedFunctions.add(node.getStart(sf));
          findings.push({
            ruleId: 'NP-SIM-002',
            classification: 'SUSPICIOUS',
            severity: 'high',
            confidence: 'medium',
            severityRationale:
              'High impact if confirmed: user receives success feedback without an underlying persisted operation.',
            confidenceRationale:
              'Medium confidence: handler sets success state or toast without an observable fetch/storage/prop call, though Redux/Context dispatch may sit outside.',
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence: getEvidenceSnippet(sf, targetNode),
            explanation: `Handler "${fnName}" sets a success/completion state or toast confirmation without executing any detectable API request, server action, or persistence operation.`,
            whyItMatters:
              'Success UI shown without an actual operation misleads users into thinking their action succeeded.',
            suggestedInvestigation:
              'Check whether this handler triggers an observable side effect via external state/context or only updates local success feedback.',
            detector: this.id,
            verificationHint: 'REQUIRES_RUNTIME_CHECK'
          });
        }
      }
    });

    return findings;
  }
}

interface HandlerSignals {
  hasSuspiciousTimeout: boolean;
  hasClearTimeout: boolean;
  hasSuccessSignal: boolean;
  hasSyntheticId: boolean;
  isPureDismissReset: boolean;
  timeoutNode?: ts.Node;
  primarySignalNode?: ts.Node;
}

function inspectHandlerSignals(
  fn: ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration,
  sf: ts.SourceFile
): HandlerSignals {
  const signals: HandlerSignals = {
    hasSuspiciousTimeout: false,
    hasClearTimeout: false,
    hasSuccessSignal: false,
    hasSyntheticId: false,
    isPureDismissReset: false
  };

  let dismissResetCount = 0;
  let totalSuccessOrStateSignals = 0;

  visitAst(fn, (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(sf);

      if (callee === 'clearTimeout' || callee === 'window.clearTimeout') {
        signals.hasClearTimeout = true;
      }

      if (callee === 'setTimeout' || callee === 'window.setTimeout') {
        const cbText = node.arguments[0]?.getText(sf) ?? '';
        // If the timeout ONLY dismisses a copied/toast/alert flag (sets false), ignore it
        if (
          /set(Copied|ShowToast|Toast|Visible|Open|Banner|CopiedText)\s*\(\s*false\s*\)/i.test(cbText) &&
          !/true|success|complete|paid/i.test(cbText)
        ) {
          dismissResetCount += 1;
        } else if (!/\.focus\s*\(|\.blur\s*\(/.test(cbText)) {
          signals.hasSuspiciousTimeout = true;
          signals.timeoutNode ??= node;
        }
      }

      // Check toast.success(...)
      if (SUCCESS_TOAST_RE.test(callee)) {
        signals.hasSuccessSignal = true;
        signals.primarySignalNode ??= node;
        totalSuccessOrStateSignals += 1;
      }

      // Check setSuccess(true), setStatus('success'), setPaid(true), etc.
      if (ts.isIdentifier(node.expression)) {
        const fnCallName = node.expression.text;
        if (DISMISS_RESET_SETTER_RE.test(fnCallName)) {
          const arg0 = node.arguments[0]?.getText(sf) ?? '';
          if (arg0 === 'false') {
            dismissResetCount += 1;
            return;
          }
        }

        if (SUCCESS_SETTER_RE.test(fnCallName)) {
          const arg0 = node.arguments[0]?.getText(sf) ?? '';
          if (
            arg0 === 'true' ||
            /['"`](success|succeeded|completed|complete|paid|confirmed|authenticated|sent|uploaded|done)['"`]/i.test(
              arg0
            )
          ) {
            signals.hasSuccessSignal = true;
            signals.primarySignalNode ??= node;
            totalSuccessOrStateSignals += 1;
          }
        }

        // setMessage("Payment successful!") / setFeedback("Profile saved!")
        if (/^set(Message|Feedback|Notice|Alert|Confirmation)$/i.test(fnCallName)) {
          const arg0 = node.arguments[0]?.getText(sf) ?? '';
          if (/(success|confirmed|completed|thank you|paid|saved|uploaded|welcome)/i.test(arg0)) {
            signals.hasSuccessSignal = true;
            signals.primarySignalNode ??= node;
            totalSuccessOrStateSignals += 1;
          }
        }
      }
    }

    // Synthetic transaction / order IDs
    if (ts.isTemplateExpression(node) || ts.isBinaryExpression(node)) {
      const text = node.getText(sf);
      if (
        /(TXN|ORD|INV|PAY|SUB)[_-]/i.test(text) &&
        /(Math\.random|Date\.now|crypto\.randomUUID)/i.test(text)
      ) {
        signals.hasSyntheticId = true;
        signals.primarySignalNode ??= node;
      }
    }
  });

  if (dismissResetCount > 0 && totalSuccessOrStateSignals === 0 && !signals.hasSuspiciousTimeout) {
    signals.isPureDismissReset = true;
  }

  return signals;
}

function findEnclosingFunction(
  node: ts.Node
): ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration | undefined {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (isFunctionLike(current)) return current;
    current = current.parent;
  }
  return undefined;
}

function isInsidePromiseRace(node: ts.Node, sf: ts.SourceFile): boolean {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (isFunctionLike(current)) return false;
    if (ts.isCallExpression(current) && /^Promise\.race$/i.test(current.expression.getText(sf))) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

function hasStaticArrayOrObjectReturn(fn: FunctionLikeNode, sf: ts.SourceFile): boolean {
  let found = false;
  visitAst(fn, (n) => {
    if (found) return;
    if (ts.isReturnStatement(n) && n.expression) {
      const expr = n.expression;
      if (ts.isArrayLiteralExpression(expr) || ts.isObjectLiteralExpression(expr)) {
        found = true;
      } else if (ts.isCallExpression(expr) && /Response\.json|json\s*\(/i.test(expr.expression.getText(sf))) {
        found = true;
      }
    }
  });
  return found;
}
