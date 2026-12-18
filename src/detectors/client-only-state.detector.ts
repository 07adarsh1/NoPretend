import ts from 'typescript';
import type { Detector, DetectorContext, Finding } from '../types/index.js';
import {
  analyzePersistenceSignals,
  buildLocalFunctionMap,
  type CrossFilePersistenceContext,
  extractComponentPropIdentifiers,
  getEvidenceSnippet,
  getFunctionName,
  getPosition,
  hasEnclosingFunctionPersistence,
  hasIgnoreDirective,
  isFunctionLike,
  isFunctionPassedAsComponentCallbackProp,
  isInsideConditionalEnvironmentGuard,
  visitAst
} from '../scanner/ast-utils.js';

const MUTATION_HANDLER_NAME_RE =
  /^(handle|on)?(Submit|Save|Update|Create|Add|Delete|Remove|Post|Edit|Archive|Mark|ToggleNotification|Upload|Avatar|Profile|Settings|Account)/i;

const PROFILE_NAME_RE = /(profile|account|settings|user|bio|preferences)/i;
const UPLOAD_NAME_RE = /(upload|avatar|photo|image|file|attachment|document)/i;

const UI_ONLY_SETTER_RE =
  /^set(IsOpen|Open|Modal|Drawer|Tab|ActiveTab|Step|Page|Search|Query|SearchQuery|Filter|Sort|SortBy|Selected|SelectedId|Hovered|Focused|Expanded|Collapsed|Visible|Show|Error|Errors|Validation|Touched|Dirty|PreviewMode|ViewMode|Theme|Loading|IsLoading|Submitting|IsSubmitting|Copied|Success|IsSuccess|Submitted|IsSubmitted|Paid|IsPaid)$/i;

const ENTITY_STATE_SETTER_RE =
  /^set([A-Z][A-Za-z0-9]*)$/;

export class ClientOnlyStateDetector implements Detector {
  readonly id = 'client-only-state';
  readonly name = 'Client-Only State Detector';
  readonly description =
    'Identifies potential cases where forms, profile updates, file uploads, or data mutations update only local React state without detectable API, storage, or database persistence.';

  detect(context: DetectorContext): Finding[] {
    const { file, project } = context;

    if (
      file.role === 'test' ||
      file.role === 'demo' ||
      file.role === 'config' ||
      file.role === 'fixture-module' ||
      file.role === 'ui-primitive' ||
      file.role === 'api' ||
      !file.sourceFile
    ) {
      return [];
    }

    const sf = file.sourceFile;
    const localFunctions = buildLocalFunctionMap(sf);
    const propIdentifiers = extractComponentPropIdentifiers(sf);
    const crossFile: CrossFilePersistenceContext = { filePath: file.relativePath, project };
    const findings: Finding[] = [];

    // Check if the component file syncs state to storage/API via useEffect (e.g. localStorage persistence)
    const fileHasEffectStorageSync = detectUseEffectPersistence(sf);
    const fileHasUploadNetworkCall = detectFileUploadNetworkCall(
      sf,
      localFunctions,
      propIdentifiers,
      crossFile
    );

    visitAst(sf, (node) => {
      if (hasIgnoreDirective(sf, node)) return;
      if (isInsideConditionalEnvironmentGuard(node, sf)) return;

      // 1. NP-STATE-003: Browser-local file preview (URL.createObjectURL / FileReader) without upload
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText(sf);
        const isObjectUrl = callee === 'URL.createObjectURL' || callee === 'window.URL.createObjectURL';
        const isFileReader =
          ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'readAsDataURL';

        if ((isObjectUrl || isFileReader) && !fileHasUploadNetworkCall) {
          const enclosingFn = findEnclosingFunction(node);
          const fnPersistence = enclosingFn
            ? analyzePersistenceSignals(
                enclosingFn,
                sf,
                localFunctions,
                propIdentifiers,
                new Set(),
                crossFile
              )
            : { hasNetworkCall: false, hasStoragePersistence: false, hasPropDelegation: false };

          if (
            !fnPersistence.hasNetworkCall &&
            !fnPersistence.hasStoragePersistence &&
            !fnPersistence.hasPropDelegation
          ) {
            const pos = getPosition(sf, node);
            findings.push({
              ruleId: 'NP-STATE-003',
              classification: 'CLIENT_ONLY',
              severity: 'high',
              confidence: 'high',
              severityRationale:
                'High impact if the user expects the selected file to be uploaded and saved remotely.',
              confidenceRationale:
                'High confidence: browser-local preview API is called with no FormData, upload helper, prop callback, or network upload anywhere in the component.',
              filePath: file.relativePath,
              line: pos.line,
              column: pos.column,
              evidence: getEvidenceSnippet(sf, node),
              explanation: `Potential client-only upload: "${callee}" generates a browser-local preview/data URL, and no file upload request (e.g., FormData fetch or cloud storage upload) was detected in this file or handler.`,
              whyItMatters:
                'Local object URLs exist only in the current browser tab memory and disappear on refresh.',
              suggestedInvestigation:
                'Verify whether the selected file is uploaded on a separate form submission step or if the upload only renders a temporary local preview.',
              detector: this.id,
              verificationHint: 'REQUIRES_RUNTIME_CHECK'
            });
            return;
          }
        }
      }

      // 2. Inspect mutation / form submit / save / profile handlers
      if (isFunctionLike(node) && !ts.isParameter(node.parent)) {
        const fnName = getFunctionName(node, sf) ?? '';
        // Skip PascalCase React component functions; inspect inner event/mutation handlers instead
        if (/^[A-Z]/.test(fnName)) return;
        const isFormSubmitAttr = fnName === 'onSubmit';
        const isMutationHandler =
          isFormSubmitAttr || MUTATION_HANDLER_NAME_RE.test(fnName);

        if (!isMutationHandler) return;
        // Skip pure input onChange handlers like `onChange={(e) => setName(e.target.value)}`
        if (fnName === 'onChange') return;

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
          persistence.hasPropDelegation ||
          hasEnclosingFunctionPersistence(node, sf, localFunctions, propIdentifiers, crossFile) ||
          isFunctionPassedAsComponentCallbackProp(fnName, node, sf)
        ) {
          return;
        }

        const stateMutations = collectDomainStateMutations(node, sf);
        if (stateMutations.length === 0) return;

        // If file syncs state via useEffect to localStorage/API and this isn't a profile/upload claim,
        // avoid false positive on localStorage-backed state
        if (fileHasEffectStorageSync && !PROFILE_NAME_RE.test(fnName)) {
          return;
        }

        const pos = getPosition(sf, stateMutations[0]!.node);
        const evidence = getEvidenceSnippet(sf, stateMutations[0]!.node);
        const targetNames = stateMutations.map((m) => m.setterName).join(', ');

        // NP-STATE-002: Profile / settings local-only update
        if (
          PROFILE_NAME_RE.test(fnName) ||
          stateMutations.some((m) => PROFILE_NAME_RE.test(m.setterName))
        ) {
          findings.push({
            ruleId: 'NP-STATE-002',
            classification: 'CLIENT_ONLY',
            severity: 'high',
            confidence: 'medium',
            severityRationale:
              'High impact if user account/profile changes appear saved locally but silently reset on reload.',
            confidenceRationale:
              'Medium confidence: local React state setters are invoked without a detected API/helper/prop persistence call, though context/store middleware is possible.',
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence,
            explanation: `Potential client-only profile/settings update: "${fnName}" updates local state (${targetNames}) without a detectable API request, server action, or persistent storage write.`,
            whyItMatters:
              'Profile and account edits that only update React component state vanish as soon as the user refreshes or switches devices.',
            suggestedInvestigation:
              'Test saving changes and reloading the page to confirm whether profile updates persist across refreshes.',
            detector: this.id,
            verificationHint: 'REQUIRES_RUNTIME_CHECK'
          });
          return;
        }

        // NP-STATE-001: Form submit handler changing only local state
        if (isFormSubmitAttr || /submit|save/i.test(fnName)) {
          findings.push({
            ruleId: 'NP-STATE-001',
            classification: 'CLIENT_ONLY',
            severity: 'medium',
            confidence: 'medium',
            severityRationale:
              'Medium impact: submitted form data may only mutate in-memory UI state.',
            confidenceRationale:
              'Medium confidence: submit/save handler calls local state setters with no detected persistence call, though parent context or store actions may persist it.',
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence,
            explanation: `Potential client-only form submission: "${fnName}" mutates local React state (${targetNames}) with no detectable API, database, or storage persistence call.`,
            whyItMatters:
              'Users submitting forms expect durable persistence unless the widget is intentionally an ephemeral calculator or draft.',
            suggestedInvestigation:
              'Check whether persistence is handled by a parent context/reducer or if submitted data is lost on page reload.',
            detector: this.id,
            verificationHint: 'REQUIRES_RUNTIME_CHECK'
          });
          return;
        }

        // NP-STATE-004: General CRUD / collection mutation in memory only
        if (
          stateMutations.some((m) => m.isCollectionMutation) ||
          /(add|create|delete|remove|update|post|mark)/i.test(fnName)
        ) {
          findings.push({
            ruleId: 'NP-STATE-004',
            classification: 'CLIENT_ONLY',
            severity: 'medium',
            confidence: 'low',
            severityRationale:
              'Medium impact if record additions, edits, or deletions are lost on reload.',
            confidenceRationale:
              'Low confidence: static analysis sees an in-memory collection update without a direct persistence call, which can be intentional client state or delegated via context.',
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence,
            explanation: `Potential client-only state mutation: "${fnName}" modifies in-memory state (${targetNames}) without a detectable backend API or storage operation.`,
            whyItMatters:
              'CRUD-style controls that only mutate React state deceive users into thinking records were created or deleted.',
            suggestedInvestigation:
              'Verify whether this action is meant to be ephemeral UI state, handled via an external store middleware, or missing backend persistence.',
            detector: this.id,
            verificationHint: 'REQUIRES_RUNTIME_CHECK'
          });
        }
      }
    });

    return findings;
  }
}

interface StateMutation {
  setterName: string;
  isCollectionMutation: boolean;
  node: ts.CallExpression;
}

function collectDomainStateMutations(
  fn: ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration,
  sf: ts.SourceFile
): StateMutation[] {
  const mutations: StateMutation[] = [];

  visitAst(fn, (node) => {
    if (!ts.isCallExpression(node)) return;
    if (!ts.isIdentifier(node.expression)) return;

    const callee = node.expression.text;

    if (callee === 'dispatch') {
      mutations.push({
        setterName: 'dispatch',
        isCollectionMutation: true,
        node
      });
      return;
    }

    if (!ENTITY_STATE_SETTER_RE.test(callee)) return;
    if (UI_ONLY_SETTER_RE.test(callee)) return;

    // Ignore pure reset/clear calls like setName('') or setItems([])? Wait: resetting form inputs
    // after submit might happen alongside real mutation, or alone; don't treat setForm('') alone as domain persistence unless paired,
    // wait: if someone submits a form and only does setItems([...items, newItem]), that's a collection mutation!
    const argText = node.arguments[0]?.getText(sf) ?? '';
    const isCollectionMutation =
      /\[\s*\.\.\./.test(argText) ||
      /\.filter\s*\(|\.map\s*\(|\.concat\s*\(/.test(argText);

    // Ignore single-field error/helper setters
    if (/^set.*(Error|Hint|Warning|Helper|Validation)$/i.test(callee)) return;

    mutations.push({
      setterName: callee,
      isCollectionMutation,
      node
    });
  });

  return mutations;
}

function detectUseEffectPersistence(sf: ts.SourceFile): boolean {
  let found = false;
  visitAst(sf, (node) => {
    if (
      ts.isCallExpression(node) &&
      /^(React\.)?useEffect$/.test(node.expression.getText(sf))
    ) {
      const text = node.getText(sf);
      if (/(localStorage|sessionStorage)\.setItem|fetch\(|axios\./.test(text)) {
        found = true;
      }
    }
  });
  return found;
}

function detectFileUploadNetworkCall(
  sf: ts.SourceFile,
  localFunctions: ReturnType<typeof buildLocalFunctionMap>,
  propIdentifiers: Set<string>,
  crossFile: CrossFilePersistenceContext
): boolean {
  let found = false;
  visitAst(sf, (node) => {
    if (ts.isNewExpression(node) && node.expression.getText(sf) === 'FormData') {
      found = true;
    }
    if (ts.isCallExpression(node)) {
      const text = node.getText(sf);
      if (
        UPLOAD_NAME_RE.test(text) &&
        /\b(fetch|axios|storage\.from|uploadBytes|putObject|useMutation)\b/i.test(text)
      ) {
        found = true;
      }
    }
  });

  if (found) return true;

  // Also check if the file calls a real upload helper imported from another module or delegates to an upload prop
  const fileSignals = analyzePersistenceSignals(
    sf,
    sf,
    localFunctions,
    propIdentifiers,
    new Set(),
    crossFile
  );
  return fileSignals.hasNetworkCall || fileSignals.hasPropDelegation;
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
