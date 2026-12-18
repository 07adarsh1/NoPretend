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
  getPositionFromOffset,
  getStatementsInFunction,
  hasIgnoreDirective,
  isConsoleCallExpression,
  isConsoleCallStatement,
  isFunctionLike,
  isInsideConditionalJsxBranch,
  isInsideInteractiveContainer,
  isPreventDefaultCall,
  isReusableSubmitButtonComponent,
  isStopPropagationCall,
  visitAst
} from '../scanner/ast-utils.js';

const ACTION_HANDLER_NAME_RE =
  /^(handle[A-Z][A-Za-z0-9]*|on(Click|Submit|Save|Update|Delete|Create|Upload|Checkout|Pay|Send|Invite|Approve|Confirm|Export|Subscribe))$/;

const JSX_EVENT_ATTR_RE =
  /^on(Click|Submit|Save|Update|Delete|Create|Upload|Change|Action|Confirm)$/;

const TRIGGER_PARENT_RE = /(Trigger|Link|Tooltip|Popover|Dropdown|DialogClose)$/i;

export class PlaceholderActionDetector implements Detector {
  readonly id = 'placeholder-action';
  readonly name = 'Placeholder Action Detector';
  readonly description =
    'Detects empty handlers, console-only actions, alert placeholders, unimplemented handler/API TODOs, permanently disabled controls, and unwired buttons.';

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
    const seenOffsets = new Set<number>();

    visitAst(sf, (node) => {
      if (hasIgnoreDirective(sf, node)) return;

      // 1. Inspect JSX event attribute callbacks: onClick={() => ...}, onSubmit={(e) => ...}
      if (
        ts.isJsxAttribute(node) &&
        JSX_EVENT_ATTR_RE.test(node.name.getText(sf)) &&
        node.initializer &&
        ts.isJsxExpression(node.initializer) &&
        node.initializer.expression
      ) {
        const expr = node.initializer.expression;
        if (isFunctionLike(expr)) {
          const attrName = node.name.getText(sf);
          this.inspectActionFunction(
            expr,
            attrName,
            sf,
            file.relativePath,
            findings,
            seenOffsets,
            true,
            localFunctions,
            propIdentifiers,
            crossFile
          );
        }
      }

      // 2. Inspect named handler functions & API route handlers
      if (isFunctionLike(node)) {
        // Skip default parameter initializers like `({ onClose = () => {} })`
        if (ts.isParameter(node.parent)) return;
        // Skip if already inspected as JSX attribute expression
        if (ts.isJsxExpression(node.parent)) return;

        const fnName = getFunctionName(node, sf) ?? '';
        const isActionOrRoute =
          ACTION_HANDLER_NAME_RE.test(fnName) ||
          (file.role === 'api' && /^(GET|POST|PUT|PATCH|DELETE)$/i.test(fnName));

        if (isActionOrRoute) {
          this.inspectActionFunction(
            node,
            fnName,
            sf,
            file.relativePath,
            findings,
            seenOffsets,
            false,
            localFunctions,
            propIdentifiers,
            crossFile
          );
        }
      }

      // 3. Inspect `throw new Error("Not implemented")` anywhere in app/api code
      if (ts.isThrowStatement(node) && node.expression) {
        const throwText = node.expression.getText(sf);
        if (/(not\s*implemented|todo|stub|placeholder|coming\s*soon)/i.test(throwText)) {
          const pos = getPosition(sf, node);
          findings.push({
            ruleId: 'NP-ACT-004',
            classification: 'PLACEHOLDER',
            severity: 'high',
            confidence: 'high',
            severityRationale:
              'High impact: invoking this code path fails at runtime with an unimplemented placeholder error.',
            confidenceRationale:
              'High confidence: function explicitly throws an error message indicating it is not implemented.',
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence: getEvidenceSnippet(sf, node),
            explanation:
              'Function explicitly throws a "Not implemented" / placeholder error instead of performing the operation.',
            whyItMatters:
              'Users or callers reaching this branch encounter a dead-end error rather than working functionality.',
            suggestedInvestigation:
              'Check all UI or API callers of this function to verify whether this code path is reachable by users.',
            detector: this.id,
            verificationHint: 'STATIC_EVIDENCE_ONLY'
          });
        }
      }

      // 4. Inspect <button> / <Button> elements for permanently disabled or unwired controls
      if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
        this.inspectButtonElement(node, sf, file.relativePath, findings);
      }
    });

    return findings;
  }

  private inspectActionFunction(
    fn: FunctionLikeNode,
    name: string,
    sf: ts.SourceFile,
    filePath: string,
    findings: Finding[],
    seenOffsets: Set<number>,
    isJsxAttr: boolean,
    localFunctions: Map<string, FunctionLikeNode>,
    propIdentifiers: Set<string>,
    crossFile: CrossFilePersistenceContext
  ): void {
    const startOffset = fn.getStart(sf);
    if (seenOffsets.has(startOffset)) return;
    seenOffsets.add(startOffset);

    const pos = getPosition(sf, fn);
    const evidence = getEvidenceSnippet(sf, fn);

    // Handle concise arrow function: `() => console.log('hi')`, `() => alert('soon')`, or `() => null`
    if (ts.isArrowFunction(fn) && !ts.isBlock(fn.body)) {
      if (
        fn.body.kind === ts.SyntaxKind.NullKeyword ||
        (ts.isIdentifier(fn.body) && fn.body.text === 'undefined')
      ) {
        findings.push({
          ruleId: 'NP-ACT-001',
          classification: 'PLACEHOLDER',
          severity: 'medium',
          confidence: 'high',
          severityRationale:
            'Medium impact: the UI control silently performs no work when triggered.',
          confidenceRationale:
            'High confidence: callback expression returns null/undefined directly with no side effects.',
          filePath,
          line: pos.line,
          column: pos.column,
          evidence,
          explanation: `Handler "${name}" returns ${fn.body.getText(sf)} as a no-op callback and performs no observable action.`,
          whyItMatters:
            'Controls wired to no-op callbacks give the impression of interactivity while doing nothing.',
          suggestedInvestigation:
            'Check the associated UI control to determine whether users expect this interaction to trigger a state change or API call.',
          detector: this.id,
          verificationHint: 'STATIC_EVIDENCE_ONLY'
        });
        return;
      }

      if (isConsoleCallExpression(fn.body, sf)) {
        findings.push({
          ruleId: 'NP-ACT-002',
          classification: 'PLACEHOLDER',
          severity: 'high',
          confidence: 'high',
          severityRationale:
            'High impact: user-facing interaction produces only browser console output instead of a real action.',
          confidenceRationale:
            'High confidence: concise handler expression consists solely of a console.* call.',
          filePath,
          line: pos.line,
          column: pos.column,
          evidence,
          explanation: `Action handler "${name}" only logs to the console and performs no real operation.`,
          whyItMatters:
            'End users see no effect or persistence when triggering this control.',
          suggestedInvestigation:
            'Replace or supplement this console-only handler with the expected state update or API call, or verify if it was leftover scaffolding.',
          detector: this.id,
          verificationHint: 'STATIC_EVIDENCE_ONLY'
        });
        return;
      }

      if (isAlertCallExpression(fn.body, sf)) {
        findings.push({
          ruleId: 'NP-ACT-003',
          classification: 'PLACEHOLDER',
          severity: 'high',
          confidence: 'high',
          severityRationale:
            'High impact: feature displays a browser alert dialog instead of completing its advertised workflow.',
          confidenceRationale:
            'High confidence: handler expression consists strictly of an alert() invocation.',
          filePath,
          line: pos.line,
          column: pos.column,
          evidence,
          explanation: `Action handler "${name}" triggers a browser alert() dialog instead of executing a real workflow.`,
          whyItMatters:
            'alert() stubs are frequently left by AI scaffolding in place of unimplemented modals, downloads, or settings.',
          suggestedInvestigation:
            'Inspect whether this alert is a stub notification for an unimplemented feature.',
          detector: this.id,
          verificationHint: 'STATIC_EVIDENCE_ONLY'
        });
      }
      return;
    }

    const statements = getStatementsInFunction(fn);

    // Filter out pure e.preventDefault() and e.stopPropagation()
    const nonPreventStatements = statements.filter((s) => !isPreventDefaultCall(s, sf));
    const hasOnlyStopPropagation =
      nonPreventStatements.length > 0 &&
      nonPreventStatements.every((s) => isStopPropagationCall(s, sf));

    if (hasOnlyStopPropagation) {
      return;
    }

    // Check for actionable TODO/FIXME inside handler/route body
    const bodyText = fn.body ? fn.body.getText(sf) : '';
    const todoMatch = bodyText.match(/\/\/\s*(TODO|FIXME|PLACEHOLDER|STUB)\b[:\s-]*(.*)/i);

    // NP-ACT-001: Empty handler or only preventDefault()
    if (nonPreventStatements.length === 0) {
      if (todoMatch && fn.body) {
        const todoIndex = fn.body.getText(sf).indexOf(todoMatch[0]);
        const todoPos = getPositionFromOffset(sf, fn.body.getStart(sf) + Math.max(0, todoIndex));
        findings.push({
          ruleId: 'NP-ACT-004',
          classification: 'PLACEHOLDER',
          severity: 'high',
          confidence: 'high',
          severityRationale:
            'High impact: advertised user action or endpoint is completely unimplemented.',
          confidenceRationale:
            'High confidence: function body contains zero executable statements and an explicit TODO/FIXME comment.',
          filePath,
          line: todoPos.line,
          column: todoPos.column,
          evidence: todoMatch[0].trim(),
          explanation: `Handler "${name}" contains an unimplemented TODO/FIXME placeholder with no functional statements.`,
          whyItMatters:
            'Triggering this handler silently drops user intent without feedback or persistence.',
          suggestedInvestigation:
            'Implement the missing action or remove the control if the feature is not ready.',
          detector: this.id,
          verificationHint: 'STATIC_EVIDENCE_ONLY'
        });
        return;
      }

      const isSubmit = isJsxAttr && /onSubmit/i.test(name);
      findings.push({
        ruleId: 'NP-ACT-001',
        classification: 'PLACEHOLDER',
        severity: isSubmit ? 'high' : 'medium',
        confidence: 'high',
        severityRationale: isSubmit
          ? 'High impact: form submission is intercepted via preventDefault() and silently discarded.'
          : 'Medium impact: interactive callback has no executable statements.',
        confidenceRationale:
          'High confidence: function body contains zero statements other than optional preventDefault().',
        filePath,
        line: pos.line,
        column: pos.column,
        evidence,
        explanation: `Handler "${name}" has an empty body (or only calls preventDefault()) and performs no observable action.`,
        whyItMatters:
          'Users can submit the form or click the control without errors while nothing actually happens.',
        suggestedInvestigation:
          'Check the associated UI control to determine whether users expect this interaction to trigger a state change, navigation, or API call.',
        detector: this.id,
        verificationHint: 'STATIC_EVIDENCE_ONLY'
      });
      return;
    }

    // NP-ACT-002: Console-only action
    if (nonPreventStatements.every((s) => isConsoleCallStatement(s, sf))) {
      findings.push({
        ruleId: 'NP-ACT-002',
        classification: 'PLACEHOLDER',
        severity: 'high',
        confidence: 'high',
        severityRationale:
          'High impact: user action produces only developer console logs with no UI or backend effect.',
        confidenceRationale:
          'High confidence: all non-preventDefault statements in the handler are console.* calls.',
        filePath,
        line: pos.line,
        column: pos.column,
        evidence,
        explanation: `Action handler "${name}" only writes to console.* without updating state, navigating, or calling any backend API.`,
        whyItMatters:
          'Features like inviting teammates, exporting, or saving appear wired in JSX while silently doing nothing for users.',
        suggestedInvestigation:
          'Verify whether this handler is leftover debug scaffolding where the real implementation was omitted.',
        detector: this.id,
        verificationHint: 'STATIC_EVIDENCE_ONLY'
      });
      return;
    }

    // NP-ACT-003: Alert-only placeholder action
    const persistence = analyzePersistenceSignals(
      fn,
      sf,
      localFunctions,
      propIdentifiers,
      new Set(),
      crossFile
    );
    if (
      !persistence.hasNetworkCall &&
      !persistence.hasStoragePersistence &&
      !persistence.hasPropDelegation &&
      nonPreventStatements.every((s) => isAlertStatement(s, sf) || isConsoleCallStatement(s, sf))
    ) {
      findings.push({
        ruleId: 'NP-ACT-003',
        classification: 'PLACEHOLDER',
        severity: 'high',
        confidence: 'high',
        severityRationale:
          'High impact: user action shows a placeholder browser alert instead of completing the requested operation.',
        confidenceRationale:
          'High confidence: all executable statements in the handler are alert()/console.* calls with no API or prop delegation.',
        filePath,
        line: pos.line,
        column: pos.column,
        evidence,
        explanation: `Action handler "${name}" only invokes alert() instead of executing an actual operation.`,
        whyItMatters:
          'Placeholder alert dialogs interrupt users and signal an unfinished feature.',
        suggestedInvestigation:
          'Check whether this button or handler should invoke a real API endpoint or state mutation.',
        detector: this.id,
        verificationHint: 'STATIC_EVIDENCE_ONLY'
      });
      return;
    }

    // NP-ACT-004: TODO/FIXME inside handler or API route that lacks real persistence/network call
    if (
      todoMatch &&
      fn.body &&
      !persistence.hasNetworkCall &&
      !persistence.hasStoragePersistence &&
      !persistence.hasPropDelegation &&
      /(implement|api|backend|real|save|upload|export|auth|payment|connect|replace|wire|fetch)/i.test(
        todoMatch[0]
      )
    ) {
      const todoIndex = fn.body.getText(sf).indexOf(todoMatch[0]);
      const todoPos = getPositionFromOffset(sf, fn.body.getStart(sf) + Math.max(0, todoIndex));
      findings.push({
        ruleId: 'NP-ACT-004',
        classification: 'PLACEHOLDER',
        severity: 'medium',
        confidence: 'medium',
        severityRationale:
          'Medium impact: handler or route includes an actionable TODO indicating missing integration.',
        confidenceRationale:
          'Medium confidence: TODO comment references unimplemented backend/action logic and no persistence call was detected, though the comment could be stale.',
        filePath,
        line: todoPos.line,
        column: todoPos.column,
        evidence: todoMatch[0].trim(),
        explanation: `Action or endpoint "${name}" includes a TODO/FIXME comment indicating missing backend or feature implementation.`,
        whyItMatters:
          'Comments marking unimplemented API/backend wiring often correspond to stubbed code paths.',
        suggestedInvestigation:
          'Review the function body to confirm whether the advertised behavior is incomplete or mocked.',
        detector: this.id,
        verificationHint: 'REQUIRES_RUNTIME_CHECK'
      });
    }
  }

  private inspectButtonElement(
    node: ts.JsxSelfClosingElement | ts.JsxOpeningElement,
    sf: ts.SourceFile,
    filePath: string,
    findings: Finding[]
  ): void {
    const tagName = node.tagName.getText(sf);
    if (!/^(button|Button|IconButton|SubmitButton)$/.test(tagName)) {
      return;
    }

    let hasSpreadProps = false;
    let hasOnClick = false;
    let hasHrefOrAsChild = false;
    let buttonType: string | undefined;
    let isHardcodedDisabled = false;
    let disabledExplanation = '';

    for (const prop of node.attributes.properties) {
      if (ts.isJsxSpreadAttribute(prop)) {
        hasSpreadProps = true;
        continue;
      }
      if (!ts.isJsxAttribute(prop)) continue;
      const attrName = prop.name.getText(sf);

      if (/^on(Click|MouseDown|PointerDown)$/.test(attrName)) {
        hasOnClick = true;
      } else if (attrName === 'href' || attrName === 'asChild') {
        hasHrefOrAsChild = true;
      } else if (attrName === 'type' && prop.initializer && ts.isStringLiteral(prop.initializer)) {
        buttonType = prop.initializer.text.toLowerCase();
      } else if (attrName === 'disabled') {
        if (!prop.initializer) {
          isHardcodedDisabled = true;
        } else if (
          ts.isJsxExpression(prop.initializer) &&
          prop.initializer.expression?.kind === ts.SyntaxKind.TrueKeyword
        ) {
          isHardcodedDisabled = true;
        }
      } else if (
        (attrName === 'title' || attrName === 'aria-label') &&
        prop.initializer &&
        ts.isStringLiteral(prop.initializer)
      ) {
        disabledExplanation = prop.initializer.text;
      }
    }

    if (hasSpreadProps) return;

    const pos = getPosition(sf, node);
    const fullJsxElement = ts.isJsxOpeningElement(node) ? node.parent : node;
    const elementText = fullJsxElement.getText(sf).replace(/\s+/g, ' ').trim();
    const snippet =
      elementText.length <= 140 ? elementText : `${elementText.slice(0, 137)}...`;

    // NP-ACT-005: Hardcoded disabled button without real reason (or explicitly "coming soon")
    if (isHardcodedDisabled) {
      const hasComingSoonText = /(coming\s*soon|not\s*implemented|under\s*construction|todo)/i.test(
        `${disabledExplanation} ${elementText}`
      );
      if (!hasComingSoonText && isInsideConditionalJsxBranch(node, sf)) {
        return;
      }
      if (!disabledExplanation || hasComingSoonText) {
        findings.push({
          ruleId: 'NP-ACT-005',
          classification: 'PLACEHOLDER',
          severity: hasComingSoonText ? 'medium' : 'low',
          confidence: hasComingSoonText ? 'high' : 'medium',
          severityRationale: hasComingSoonText
            ? 'Medium impact: an advertised UI control is permanently disabled as an unfinished placeholder.'
            : 'Low impact: control is disabled unconditionally, though it may be intentional in a static shell.',
          confidenceRationale: hasComingSoonText
            ? 'High confidence: element attributes or text explicitly indicate "Coming soon" / unimplemented status.'
            : 'Medium confidence: hardcoded `disabled` lacks a dynamic condition or explanatory title/aria-label.',
          filePath,
          line: pos.line,
          column: pos.column,
          evidence: snippet,
          explanation: hasComingSoonText
            ? 'Interactive button is permanently disabled as a "Coming soon" / unimplemented placeholder.'
            : 'Button has a hardcoded `disabled` attribute with no dynamic state condition or explanatory title/aria-label.',
          whyItMatters:
            'Permanently disabled controls expose unfinished UI surface area that cannot be used by end users.',
          suggestedInvestigation:
            'Confirm whether this control is intentionally disabled in this state or represents an unfinished feature left in the UI.',
          detector: this.id,
          verificationHint: 'STATIC_EVIDENCE_ONLY'
        });
      }
      return;
    }

    // NP-ACT-006: Unwired button without onClick and not a valid submit/trigger/reset button
    if (!hasOnClick && !hasHrefOrAsChild) {
      if (isInsideTriggerOrLink(node, sf)) return;
      if (isInsideInteractiveContainer(node, sf)) return;
      if (isReusableSubmitButtonComponent(node, sf, buttonType)) return;

      const enclosingForm = findEnclosingFormElement(node, sf);
      if (enclosingForm && (buttonType === 'reset' || buttonType !== 'button')) {
        if (buttonType === 'reset' || formElementHasSubmitOrAction(enclosingForm, sf)) return;
      }

      findings.push({
        ruleId: 'NP-ACT-006',
        classification: 'PLACEHOLDER',
        severity: 'medium',
        confidence: 'medium',
        severityRationale:
          'Medium impact: clicking this button may produce no effect if not delegated by an ancestor.',
        confidenceRationale:
          'Medium confidence: no direct onClick, link wrapper, or form submit binding was found on the JSX element.',
        filePath,
        line: pos.line,
        column: pos.column,
        evidence: snippet,
        explanation:
          'Button control has no click handler (`onClick`) and is not bound to a form `onSubmit`/`action` or navigation link.',
        whyItMatters:
          'Unwired buttons often appear in AI-generated layouts where markup was generated without interactive handlers.',
        suggestedInvestigation:
          'Verify whether click handling is delegated via a parent event listener/wrapper component or if this button does nothing when clicked.',
        detector: this.id,
        verificationHint: 'REQUIRES_RUNTIME_CHECK'
      });
    }
  }
}

function isAlertCallExpression(expr: ts.Expression, sf: ts.SourceFile): boolean {
  if (!ts.isCallExpression(expr)) return false;
  const callee = expr.expression.getText(sf);
  return /^(window\.)?alert$/.test(callee);
}

function isAlertStatement(stmt: ts.Statement, sf: ts.SourceFile): boolean {
  if (!ts.isExpressionStatement(stmt)) return false;
  return isAlertCallExpression(stmt.expression, sf);
}

function isInsideTriggerOrLink(node: ts.Node, sf: ts.SourceFile): boolean {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (ts.isJsxElement(current)) {
      const tag = current.openingElement.tagName.getText(sf);
      if (TRIGGER_PARENT_RE.test(tag) || tag === 'a') {
        return true;
      }
    }
    current = current.parent;
  }
  return false;
}

function findEnclosingFormElement(node: ts.Node, sf: ts.SourceFile): ts.JsxElement | undefined {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (ts.isJsxElement(current)) {
      const tag = current.openingElement.tagName.getText(sf);
      if (/^(form|Form)$/.test(tag)) {
        return current;
      }
    }
    current = current.parent;
  }
  return undefined;
}

function formElementHasSubmitOrAction(formEl: ts.JsxElement, sf: ts.SourceFile): boolean {
  for (const prop of formEl.openingElement.attributes.properties) {
    if (ts.isJsxSpreadAttribute(prop)) return true;
    if (!ts.isJsxAttribute(prop)) continue;
    const attrName = prop.name.getText(sf);
    if (attrName === 'onSubmit' || attrName === 'action') {
      return true;
    }
  }
  return false;
}
