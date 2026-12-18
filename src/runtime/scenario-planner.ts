import fs from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { visitAst } from '../scanner/ast-utils.js';
import type {
  FeatureRealityEntry,
  FeatureRealityMapResult
} from '../types/feature-map.js';
import type {
  FormFieldHint,
  RiskLevel,
  RuntimeScenario,
  RuntimeScenarioType,
  ScenarioStep
} from '../types/runtime.js';

interface ExtractedUiHints {
  fields: FormFieldHint[];
  buttonLabels: string[];
  buttonTestIds: string[];
}

export async function planRuntimeScenarios(
  targetPath: string,
  featureMap: FeatureRealityMapResult,
  featureFilter?: string
): Promise<RuntimeScenario[]> {
  const resolvedRoot = path.resolve(targetPath);
  const scenarios: RuntimeScenario[] = [];

  const candidateFeatures = featureFilter
    ? filterFeatures(featureMap.features, featureFilter)
    : featureMap.features;

  for (const feature of candidateFeatures) {
    const uiHints = await inspectFeatureUiHints(resolvedRoot, feature);
    const routePath = inferFeatureRoutePath(feature);
    const expectedApi = inferExpectedApiEndpoint(feature);
    const destructiveCheck = detectDestructiveFeature(feature);

    const hasAuth =
      /\b(auth|login|signin|sign-in|signup|register)\b/i.test(
        `${feature.name} ${routePath} ${expectedApi.path ?? ''}`
      ) || feature.findings.some((f) => f.ruleId === 'NP-MOCK-004' || f.ruleId === 'NP-SIM-004');

    const hasFileUpload =
      uiHints.fields.some((f) => f.inputType === 'file') ||
      feature.findings.some((f) => f.ruleId === 'NP-STATE-003');

    const hasForm = feature.forms.length > 0 || uiHints.fields.length > 0;
    const isMockedHint = feature.findings.some((f) => f.classification === 'MOCKED');
    const isClientOnlyHint = feature.findings.some((f) => f.classification === 'CLIENT_ONLY');
    const hasWritePersistence =
      feature.databaseOperations.some((op) => op.metadata.kind === 'write') ||
      feature.apiRoutes.some((r) => /^(POST|PUT|PATCH)$/i.test(String(r.metadata.httpMethod ?? '')));

    // 1. AUTHENTICATION scenario
    if (hasAuth && hasForm) {
      const steps: ScenarioStep[] = [
        {
          action: 'navigate',
          value: routePath,
          description: `Navigate to ${routePath}`
        }
      ];

      for (const field of uiHints.fields) {
        const val =
          field.inputType === 'password'
            ? '{{TEST_PASSWORD}}'
            : field.inputType === 'email'
              ? '{{TEST_EMAIL}}'
              : 'NoPretendTestUser';
        steps.push({
          action: 'fill',
          selectorHint: toFieldSelectorHint(field),
          value: val,
          description: `Fill ${field.label ?? field.placeholder ?? field.inputType} input with synthetic test credential`
        });
      }

      const submitLabel = uiHints.buttonLabels[0] ?? 'Sign In';
      steps.push({
        action: 'click',
        selectorHint: {
          role: 'button',
          text: submitLabel,
          testId: uiHints.buttonTestIds[0]
        },
        description: `Click "${submitLabel}" submit button`
      });

      scenarios.push({
        id: `scen:${feature.slug}:authentication`,
        featureId: feature.id,
        featureName: feature.name,
        type: 'AUTHENTICATION',
        title: `Authenticate via ${feature.name} using synthetic test account`,
        routePath,
        preconditions: [
          'Target application is running in a non-production environment.',
          'Synthetic test credentials are provided for authentication verification.'
        ],
        userActions: steps,
        expectedOutcome:
          'Authentication submits credentials to a genuine backend auth endpoint and establishes session state without hardcoded mock tokens.',
        assertions: [
          'Form interaction completes without uncaught console errors.',
          expectedApi.path
            ? `Network request to ${expectedApi.path} is observed and distinguished from mocked responses.`
            : 'Genuine backend authentication HTTP request is observed.',
          'Response is not flagged as a mocked/intercepted stub payload.'
        ],
        requiredCapabilities: ['browser', 'local-server', 'synthetic-test-account'],
        riskLevel: 'medium',
        isDestructive: false,
        isMutation: true,
        evidenceRequirements: ['screenshot', 'network', 'trace', 'console'],
        metadata: {
          expectedApiPath: expectedApi.path,
          expectedMethod: expectedApi.method ?? 'POST',
          formFields: uiHints.fields,
          submitLabel,
          submitTestId: uiHints.buttonTestIds[0],
          isMockedHint
        }
      });
      continue;
    }

    // 2. FILE_UPLOAD scenario
    if (hasFileUpload) {
      const fileField = uiHints.fields.find((f) => f.inputType === 'file');
      const steps: ScenarioStep[] = [
        {
          action: 'navigate',
          value: routePath,
          description: `Navigate to ${routePath}`
        },
        {
          action: 'uploadFile',
          selectorHint: fileField
            ? toFieldSelectorHint(fileField)
            : { inputType: 'file' },
          value: 'synthetic-avatar.png',
          description: 'Select synthetic PNG fixture for upload'
        }
      ];

      if (uiHints.buttonLabels.length > 0) {
        steps.push({
          action: 'click',
          selectorHint: {
            role: 'button',
            text: uiHints.buttonLabels[0],
            testId: uiHints.buttonTestIds[0]
          },
          description: `Click "${uiHints.buttonLabels[0]}" action button`
        });
      }

      steps.push({
        action: 'reload',
        description: 'Reload page to check whether uploaded file reference persists'
      });

      scenarios.push({
        id: `scen:${feature.slug}:file-upload`,
        featureId: feature.id,
        featureName: feature.name,
        type: 'FILE_UPLOAD',
        title: `Verify file upload transport and persistence in ${feature.name}`,
        routePath,
        preconditions: ['Target application is running locally; disposable synthetic image fixture is used.'],
        userActions: steps,
        expectedOutcome:
          'Selected file triggers an actual upload HTTP request rather than creating only a temporary browser blob: preview.',
        assertions: [
          'Network upload request (e.g., multipart/form-data POST/PUT) is observed.',
          'Uploaded asset or state survives page reload.'
        ],
        requiredCapabilities: ['browser', 'local-server', 'file-fixture'],
        riskLevel: destructiveCheck.isDestructive ? 'destructive' : 'medium',
        isDestructive: destructiveCheck.isDestructive,
        isMutation: true,
        destructiveReason: destructiveCheck.reason,
        evidenceRequirements: ['screenshot', 'network', 'trace', 'persistence'],
        metadata: {
          expectedApiPath: expectedApi.path,
          readbackApiPath: expectedApi.path,
          expectedMethod: expectedApi.method ?? 'POST',
          formFields: uiHints.fields,
          isClientOnlyHint
        }
      });
      continue;
    }

    // 3. FORM_SUBMISSION / DATA_PERSISTENCE / REFRESH_PERSISTENCE (or blocked destructive checkout!)
    if (hasForm) {
      const syntheticMarker = `NoPretendCheck-${feature.slug}`;
      const steps: ScenarioStep[] = [
        {
          action: 'navigate',
          value: routePath,
          description: `Navigate to ${routePath}`
        }
      ];

      for (const field of uiHints.fields) {
        const val =
          field.inputType === 'email'
            ? 'nopretend-test@example.invalid'
            : syntheticMarker;
        steps.push({
          action: 'fill',
          selectorHint: toFieldSelectorHint(field),
          value: val,
          description: `Fill ${field.label ?? field.placeholder ?? field.name ?? field.inputType} with synthetic test value`
        });
      }

      const submitLabel = uiHints.buttonLabels[0] ?? 'Submit';
      steps.push({
        action: 'click',
        selectorHint: {
          role: 'button',
          text: submitLabel,
          testId: uiHints.buttonTestIds[0]
        },
        description: `Click "${submitLabel}" button`
      });

      if (!destructiveCheck.isDestructive) {
        steps.push({
          action: 'reload',
          description: 'Reload page to verify whether submitted state persists across refreshes'
        });
      }

      const scenType: RuntimeScenarioType = destructiveCheck.isDestructive
        ? 'FORM_SUBMISSION'
        : hasWritePersistence || isClientOnlyHint
          ? 'REFRESH_PERSISTENCE'
          : 'FORM_SUBMISSION';

      const riskLevel: RiskLevel = destructiveCheck.isDestructive
        ? 'destructive'
        : hasWritePersistence
          ? 'medium'
          : 'low';

      scenarios.push({
        id: `scen:${feature.slug}:${scenType.toLowerCase()}`,
        featureId: feature.id,
        featureName: feature.name,
        type: scenType,
        title: destructiveCheck.isDestructive
          ? `Safety-gated payment/destructive form check for ${feature.name}`
          : `Submit ${feature.name} and verify reload persistence`,
        routePath,
        preconditions: destructiveCheck.isDestructive
          ? ['Explicit non-production authorization required before running payment/destructive operations.']
          : ['Target application is running in a non-production environment.'],
        userActions: steps,
        expectedOutcome: destructiveCheck.isDestructive
          ? 'Blocked by default unless explicitly authorized in a sandboxed non-production environment.'
          : 'Form submission sends a genuine API request and persisted value remains visible after page reload.',
        assertions: destructiveCheck.isDestructive
          ? ['Destructive operation must remain blocked unless explicitly permitted.']
          : [
              expectedApi.path
                ? `Network request to ${expectedApi.path} succeeds without mock interception.`
                : 'Backend persistence HTTP request is observed.',
              `Submitted value "${syntheticMarker}" remains present after page reload.`
            ],
        requiredCapabilities: ['browser', 'local-server'],
        riskLevel,
        isDestructive: destructiveCheck.isDestructive,
        isMutation: true,
        destructiveReason: destructiveCheck.reason,
        evidenceRequirements: ['screenshot', 'network', 'trace', 'persistence'],
        metadata: {
          expectedApiPath: expectedApi.path,
          readbackApiPath: expectedApi.path,
          expectedMethod: expectedApi.method ?? 'POST',
          formFields: uiHints.fields,
          submitLabel,
          submitTestId: uiHints.buttonTestIds[0],
          verifyPersistenceValue: syntheticMarker,
          isMockedHint,
          isClientOnlyHint
        }
      });
      continue;
    }

    // 4. NAVIGATION / API_RESPONSE scenario (e.g., Dashboard Analytics or Service Worker page without forms)
    const hasPageRoute = feature.relatedPages.length > 0;

    if (hasPageRoute) {
      const scenType: RuntimeScenarioType =
        expectedApi.path || feature.apiClients.length > 0 ? 'API_RESPONSE' : 'NAVIGATION';

      scenarios.push({
        id: `scen:${feature.slug}:${scenType.toLowerCase()}`,
        featureId: feature.id,
        featureName: feature.name,
        type: scenType,
        title: `Navigate to ${feature.name} and inspect live data loading`,
        routePath,
        preconditions: ['Target application is running in a non-production environment.'],
        userActions: [
          {
            action: 'navigate',
            value: routePath,
            description: `Navigate to ${routePath} and observe data requests`
          }
        ],
        expectedOutcome:
          'Page renders without console errors and fetches live data from a genuine backend API rather than static hardcoded constants.',
        assertions: [
          'Page loads with HTTP < 400 and zero uncaught console/page errors.',
          expectedApi.path
            ? `Backend API request to ${expectedApi.path} is observed.`
            : 'Live data API request is observed rather than static-only rendering.'
        ],
        requiredCapabilities: ['browser', 'local-server'],
        riskLevel: 'low',
        isDestructive: false,
        isMutation: false,
        evidenceRequirements: ['screenshot', 'network', 'trace', 'console'],
        metadata: {
          expectedApiPath: expectedApi.path,
          expectedMethod: 'GET',
          isMockedHint
        }
      });
    }
  }

  return scenarios;
}

async function inspectFeatureUiHints(
  targetRoot: string,
  feature: FeatureRealityEntry
): Promise<ExtractedUiHints> {
  const fields: FormFieldHint[] = [];
  const buttonLabels: string[] = [];
  const buttonTestIds: string[] = [];

  const filePaths = new Set<string>([
    ...feature.relatedPages.map((n) => n.filePath),
    ...feature.relatedComponents.map((n) => n.filePath),
    ...feature.forms.map((n) => n.filePath)
  ]);

  for (const relPath of filePaths) {
    try {
      const abs = path.join(targetRoot, relPath);
      const content = await fs.readFile(abs, 'utf8');
      const sf = ts.createSourceFile(
        abs,
        content,
        ts.ScriptTarget.Latest,
        true,
        relPath.endsWith('.jsx') ? ts.ScriptKind.JSX : ts.ScriptKind.TSX
      );

      visitAst(sf, (node) => {
        if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
        const tag = node.tagName.getText(sf);

        if (tag === 'input' || tag === 'textarea' || tag === 'select') {
          const inputType = getAttr(node, 'type', sf) ?? (tag === 'textarea' ? 'textarea' : 'text');
          const name = getAttr(node, 'name', sf);
          const placeholder = getAttr(node, 'placeholder', sf);
          const label = getAttr(node, 'aria-label', sf);
          const testId = getAttr(node, 'data-testid', sf);

          fields.push({
            tagName: tag,
            inputType: inputType.toLowerCase(),
            name,
            placeholder,
            label,
            testId
          });
        }

        if (tag === 'button' || tag === 'Button') {
          const testId = getAttr(node, 'data-testid', sf);
          if (testId) buttonTestIds.push(testId);

          if (ts.isJsxOpeningElement(node) && ts.isJsxElement(node.parent)) {
            const innerText = node.parent.children
              .map((c) => (ts.isJsxText(c) ? c.getText(sf).trim() : ''))
              .join(' ')
              .trim();
            if (innerText) {
              buttonLabels.push(innerText);
            }
          }
        }
      });
    } catch {
      // Skip unreadable file safely
    }
  }

  return { fields, buttonLabels, buttonTestIds };
}

function getAttr(
  node: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
  attrName: string,
  sf: ts.SourceFile
): string | undefined {
  for (const prop of node.attributes.properties) {
    if (!ts.isJsxAttribute(prop) || prop.name.getText(sf) !== attrName || !prop.initializer) {
      continue;
    }
    if (ts.isStringLiteral(prop.initializer)) {
      return prop.initializer.text;
    }
  }
  return undefined;
}

function toFieldSelectorHint(field: FormFieldHint): ScenarioStep['selectorHint'] {
  return {
    label: field.label,
    placeholder: field.placeholder,
    testId: field.testId,
    inputType: field.inputType,
    name: field.name
  };
}

function inferFeatureRoutePath(feature: FeatureRealityEntry): string {
  const pageWithRoute = feature.relatedPages.find((p) => p.metadata.routePath);
  if (pageWithRoute) {
    return String(pageWithRoute.metadata.routePath);
  }
  return `/${feature.slug.replace(/-page$/, '')}`;
}

function inferExpectedApiEndpoint(
  feature: FeatureRealityEntry
): { path?: string; method?: string } {
  const route = feature.apiRoutes[0];
  if (route) {
    return {
      path: String(route.metadata.routePath ?? ''),
      method: String(route.metadata.httpMethod ?? 'POST')
    };
  }
  const client = feature.apiClients[0];
  if (client && Array.isArray(client.metadata.targetUrls) && client.metadata.targetUrls.length > 0) {
    return { path: String(client.metadata.targetUrls[0]) };
  }
  return {};
}

function detectDestructiveFeature(feature: FeatureRealityEntry): {
  isDestructive: boolean;
  reason?: string;
} {
  const combined = [
    feature.name,
    ...feature.handlers.map((h) => h.symbolName),
    ...feature.externalIntegrations.map((e) => e.symbolName),
    ...feature.apiRoutes.map((r) => r.symbolName)
  ]
    .join(' ')
    .toLowerCase();

  if (/\b(checkout|payment|pay|charge|billing|purchase|stripe)\b/.test(combined)) {
    return {
      isDestructive: true,
      reason: 'Payment/checkout operation blocked by default to prevent real financial charges.'
    };
  }

  if (/\b(delete.?account|remove.?user|destroy|purge)\b/.test(combined)) {
    return {
      isDestructive: true,
      reason: 'Account/data deletion operation blocked by default.'
    };
  }

  if (/\b(send.?email|resend|sendgrid|broadcast|push.?notification)\b/.test(combined)) {
    return {
      isDestructive: true,
      reason: 'External email/notification dispatch blocked by default.'
    };
  }

  return { isDestructive: false };
}

function filterFeatures(
  features: FeatureRealityEntry[],
  query: string
): FeatureRealityEntry[] {
  const normalized = query.toLowerCase().replace(/[-_]+/g, ' ').trim();
  const tokens = normalized.split(/\s+/).filter(Boolean);
  return features.filter((f) => {
    const haystack = `${f.name} ${f.slug} ${f.id}`.toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  });
}
