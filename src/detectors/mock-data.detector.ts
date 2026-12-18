import path from 'node:path';
import ts from 'typescript';
import type { Detector, DetectorContext, Finding } from '../types/index.js';
import {
  analyzePersistenceSignals,
  buildLocalFunctionMap,
  getEvidenceSnippet,
  getFunctionName,
  getPosition,
  hasIgnoreDirective,
  isFunctionLike,
  isInsideConditionalEnvironmentGuard,
  visitAst
} from '../scanner/ast-utils.js';

const MOCK_PATH_SEGMENT_RE =
  /(^|\/)(mocks?|fixtures?|stubs?|fake-?data|dummy-?data|sample-?data)(\/|$)/i;
const MOCK_FILENAME_RE =
  /(^|\/)(mock|fake|dummy|fixture|stub)[A-Z_-][^/]*$/i;
const MOCK_SYMBOL_RE =
  /^(mock|fake|dummy|stub|sample)[A-Z_][A-Za-z0-9_]*$|^(MOCK|FAKE|DUMMY|STUB|SAMPLE)_[A-Z0-9_]+$/;

const FAKER_PACKAGES = new Set([
  '@faker-js/faker',
  'faker',
  'chance',
  'casual',
  'randexp',
  '@ngneat/falso'
]);

const LEGITIMATE_JSON_NAMES_RE =
  /(package|tsconfig|jsconfig|manifest|config|settings|theme|palette|tokens|schema|openapi|swagger|locales?|i18n|translations?|countries|currencies|timezones|languages|navigation|nav|menu|faq|routes|permissions|en|es|fr|de|ja|zh)(\.json)?$/i;

const DOMAIN_JSON_KEYS = new Set([
  'email',
  'price',
  'amount',
  'revenue',
  'stock',
  'inventory',
  'sku',
  'status',
  'userid',
  'customerid',
  'orderid',
  'invoiceid',
  'role',
  'salary',
  'balance',
  'createdat',
  'updatedat',
  'timestamp',
  'avatar',
  'phone',
  'address'
]);

const FAKE_TOKEN_LITERAL_RE =
  /\b(mock|fake|dummy|stub|test|demo)[_-]?(jwt|token|session|secret|auth|key)\b/i;

export class MockDataDetector implements Detector {
  readonly id = 'mock-data';
  readonly name = 'Mock Data Detector';
  readonly description =
    'Detects imported mock/fixture datasets, faker usage, backend-replacing JSON data, and stubbed API/auth payloads in application code.';

  detect(context: DetectorContext): Finding[] {
    const { file, project } = context;

    // Never flag test, demo, config, or standalone fixture-module definitions directly;
    // fixture modules are flagged at the production import sites where they are consumed.
    if (
      file.role === 'test' ||
      file.role === 'demo' ||
      file.role === 'config' ||
      file.role === 'fixture-module' ||
      !file.sourceFile
    ) {
      return [];
    }

    const sf = file.sourceFile;
    const localFunctions = buildLocalFunctionMap(sf);
    const crossFile = { filePath: file.relativePath, project };
    const findings: Finding[] = [];
    let hasFakerImportFinding = false;

    visitAst(sf, (node) => {
      if (hasIgnoreDirective(sf, node)) return;

      // 1. ES Module imports & CommonJS require()
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const specifier = node.moduleSpecifier.text;
        const pos = getPosition(sf, node);
        const evidence = getEvidenceSnippet(sf, node);
        const importedNames = collectImportedIdentifiers(node);

        // NP-MOCK-002: Faker library in non-test/non-demo/non-seed app code
        if (FAKER_PACKAGES.has(specifier)) {
          hasFakerImportFinding = true;
          findings.push({
            ruleId: 'NP-MOCK-002',
            classification: 'MOCKED',
            severity: 'high',
            confidence: 'high',
            severityRationale:
              'High impact if shipped to users because synthetic records replace real user/business data.',
            confidenceRationale: `High confidence: direct import of synthetic generator package "${specifier}" in non-test application code.`,
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence,
            explanation: `Application code imports synthetic data generator "${specifier}".`,
            whyItMatters:
              'Generating fake records inside production UI or API modules masks missing persistence and shows fabricated data to users.',
            suggestedInvestigation:
              'Verify whether this module is actually a dev/seed utility or if production components render faker-generated data instead of persisted records.',
            detector: this.id,
            verificationHint: 'STATIC_EVIDENCE_ONLY'
          });
          return;
        }

        // Check resolved file role or path/symbol naming
        const resolvedEdge = project.importsByFile
          .get(file.relativePath)
          ?.find((edge) => edge.specifier === specifier && edge.line === pos.line);
        const targetEntry = resolvedEdge?.resolvedRelativePath
          ? project.files.get(resolvedEdge.resolvedRelativePath)
          : undefined;

        const isMockSpecifier =
          MOCK_PATH_SEGMENT_RE.test(specifier) ||
          MOCK_FILENAME_RE.test(specifier) ||
          targetEntry?.role === 'fixture-module';
        const matchingMockSymbols = importedNames.filter((name) => MOCK_SYMBOL_RE.test(name));

        if (isMockSpecifier || matchingMockSymbols.length > 0) {
          // Ignore explicit MSW browser setup if clearly guarded elsewhere, unless imported directly by UI
          if (/msw/i.test(specifier)) return;

          const confidence = isMockSpecifier && matchingMockSymbols.length > 0 ? 'high' : 'medium';
          const severity = file.role === 'api' && confidence === 'high' ? 'critical' : 'high';
          findings.push({
            ruleId: 'NP-MOCK-001',
            classification: 'MOCKED',
            severity,
            confidence,
            severityRationale:
              file.role === 'api'
                ? 'Critical impact: API endpoint appears to serve mock fixture data instead of querying persistent storage.'
                : 'High impact: UI component consumes fixture data instead of live backend state.',
            confidenceRationale:
              confidence === 'high'
                ? `High confidence: both module path ("${specifier}") and imported symbol(s) (${matchingMockSymbols.join(', ')}) match mock/fixture conventions.`
                : `Medium confidence: import specifier or symbol name matches mock/fixture naming, though runtime gating may apply.`,
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence,
            explanation: `Production-facing module imports mock or fixture data ("${specifier}").`,
            whyItMatters:
              'When UI components or API handlers consume fixture modules directly, features appear populated without a working backend.',
            suggestedInvestigation:
              'Check whether this import is gated behind a demo/dev flag or if real API/database fetching was never wired up.',
            detector: this.id,
            verificationHint: 'REQUIRES_RUNTIME_CHECK'
          });
          return;
        }

        // NP-MOCK-003: Static JSON acting as backend replacement
        if (specifier.toLowerCase().endsWith('.json')) {
          const baseName = path.posix.basename(specifier);
          if (
            LEGITIMATE_JSON_NAMES_RE.test(baseName) ||
            /\/(i18n|locales|translations|config|constants|theme)\//i.test(specifier)
          ) {
            return;
          }

          const looksLikeDomainJson = isDomainDatasetJson(targetEntry?.jsonData, baseName);
          if (looksLikeDomainJson) {
            const confidence = targetEntry?.jsonData !== undefined ? 'high' : 'medium';
            findings.push({
              ruleId: 'NP-MOCK-003',
              classification: 'MOCKED',
              severity: 'high',
              confidence,
              severityRationale:
                'High impact if a static JSON file substitutes for a live database or backend API.',
              confidenceRationale:
                confidence === 'high'
                  ? `High confidence: inspected JSON file "${specifier}" and found multiple domain entity records.`
                  : `Medium confidence: filename "${baseName}" matches domain entity data, though JSON contents could not be inspected.`,
              filePath: file.relativePath,
              line: pos.line,
              column: pos.column,
              evidence,
              explanation: `Static JSON dataset "${specifier}" appears to contain domain entity records imported directly into application code.`,
              whyItMatters:
                'Bundling static domain JSON into client components or handlers leaves data frozen at build time and non-persistent across user actions.',
              suggestedInvestigation:
                'Confirm whether this JSON dataset is intentional static reference data or a placeholder replacement for backend persistence.',
              detector: this.id,
              verificationHint: 'REQUIRES_RUNTIME_CHECK'
            });
          }
        }
      }

      // 1b. CommonJS require('...') for mocks, faker, or domain JSON
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require' &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0]!)
      ) {
        const specifier = node.arguments[0].text;
        const pos = getPosition(sf, node);
        const evidence = getEvidenceSnippet(sf, node);

        if (FAKER_PACKAGES.has(specifier)) {
          hasFakerImportFinding = true;
          findings.push({
            ruleId: 'NP-MOCK-002',
            classification: 'MOCKED',
            severity: 'high',
            confidence: 'high',
            severityRationale:
              'High impact if shipped to users because synthetic records replace real user/business data.',
            confidenceRationale: `High confidence: direct require("${specifier}") in non-test application code.`,
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence,
            explanation: `Application code requires synthetic data generator "${specifier}".`,
            whyItMatters:
              'Synthetic data generators in production modules indicate placeholder content rather than persisted application records.',
            suggestedInvestigation:
              'Verify whether this module is a dev/seed utility or renders faker-generated data in production.',
            detector: this.id,
            verificationHint: 'STATIC_EVIDENCE_ONLY'
          });
          return;
        }

        const resolvedEdge = project.importsByFile
          .get(file.relativePath)
          ?.find((edge) => edge.specifier === specifier && edge.line === pos.line);
        const targetEntry = resolvedEdge?.resolvedRelativePath
          ? project.files.get(resolvedEdge.resolvedRelativePath)
          : undefined;

        if (
          MOCK_PATH_SEGMENT_RE.test(specifier) ||
          MOCK_FILENAME_RE.test(specifier) ||
          targetEntry?.role === 'fixture-module'
        ) {
          findings.push({
            ruleId: 'NP-MOCK-001',
            classification: 'MOCKED',
            severity: 'high',
            confidence: 'medium',
            severityRationale:
              'High impact if production code relies on mock data instead of a real backend.',
            confidenceRationale: `Medium confidence: CommonJS require("${specifier}") matches mock/fixture path conventions.`,
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence,
            explanation: `Production-facing module requires mock or fixture data ("${specifier}").`,
            whyItMatters:
              'Loading fixture modules in application code can mask missing API or database wiring.',
            suggestedInvestigation:
              'Check whether this require() is gated behind a demo flag or replaces real backend data.',
            detector: this.id,
            verificationHint: 'REQUIRES_RUNTIME_CHECK'
          });
        }
      }

      // 2. NP-MOCK-002 (call-site fallback): faker.* calls even if re-exported
      if (
        !hasFakerImportFinding &&
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        /\bfaker\.(person|internet|finance|commerce|company|lorem|datatype|date|number|string)\b/i.test(
          node.expression.getText(sf)
        )
      ) {
        if (isInsideConditionalEnvironmentGuard(node, sf)) return;
        hasFakerImportFinding = true;
        const pos = getPosition(sf, node);
        findings.push({
          ruleId: 'NP-MOCK-002',
          classification: 'MOCKED',
          severity: 'high',
          confidence: 'high',
          severityRationale:
            'High impact because synthesized fields replace real user or backend entities.',
          confidenceRationale: 'High confidence: explicit faker generator API call found in non-test source.',
          filePath: file.relativePath,
          line: pos.line,
          column: pos.column,
          evidence: getEvidenceSnippet(sf, node),
          explanation:
            'Faker generator call detected in application code, suggesting synthesized content rather than real user or backend data.',
          whyItMatters:
            'Fake records generated on the fly give the appearance of live data while hiding an unimplemented backend.',
          suggestedInvestigation:
            'Inspect how this generated value is used and verify whether a real data source exists.',
          detector: this.id,
          verificationHint: 'STATIC_EVIDENCE_ONLY'
        });
      }

      // 3. NP-MOCK-004: Hardcoded mock auth / API stub response
      if (isFunctionLike(node)) {
        if (isInsideConditionalEnvironmentGuard(node, sf)) return;
        const fnName = getFunctionName(node, sf) ?? '';
        const isAuthOrApiHandler =
          file.role === 'api' ||
          /^(POST|GET|PUT|PATCH|DELETE)$/.test(fnName) ||
          /(login|signin|signup|register|authenticate|auth|session|fetch|get|load)(user|orders|products|analytics|data|profile|invoices)/i.test(
            fnName
          ) ||
          /(login|signIn|authenticate|getSession)/i.test(fnName);

        if (!isAuthOrApiHandler) return;

        // Check if there's any real DB/network/auth provider call inside this function (including imported helpers)
        const persistence = analyzePersistenceSignals(
          node,
          sf,
          localFunctions,
          undefined,
          new Set(),
          crossFile
        );
        if (persistence.hasNetworkCall || persistence.hasStoragePersistence) {
          return;
        }

        // Look for hardcoded fake token literals or returned static user/token payload
        let matchedFakeToken: ts.Node | undefined;
        let matchedStubReturn: ts.Node | undefined;

        visitAst(node, (inner) => {
          if (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner)) {
            if (FAKE_TOKEN_LITERAL_RE.test(inner.text)) {
              matchedFakeToken = inner;
            }
          }

          if (ts.isReturnStatement(inner) && inner.expression) {
            // Skip if returning an awaited call to an async helper/service (unless literal fake token detected)
            if (ts.isAwaitExpression(inner.expression) && ts.isCallExpression(inner.expression.expression)) {
              return;
            }
            const retText = inner.expression.getText(sf);
            if (
              /\b(token|accessToken|jwt|session)\b/i.test(retText) &&
              /\b(user|email|role)\b/i.test(retText) &&
              !/\bawait\b/.test(retText)
            ) {
              matchedStubReturn = inner;
            }
          }

          if (
            ts.isCallExpression(inner) &&
            /NextResponse\.json|res\.json|Response\.json/i.test(inner.expression.getText(sf))
          ) {
            const firstArg = inner.arguments[0];
            if (firstArg && ts.isAwaitExpression(firstArg) && ts.isCallExpression(firstArg.expression)) {
              return;
            }
            const argText = firstArg?.getText(sf) ?? '';
            if (
              /\b(token|accessToken|jwt|user|orders|products|analytics)\b/i.test(argText) &&
              (argText.includes('{') || argText.includes('[') || /\bmock|fake|dummy/i.test(argText)) &&
              !/\bawait\b/.test(argText)
            ) {
              matchedStubReturn = inner;
            }
          }
        });

        const targetNode = matchedFakeToken ?? matchedStubReturn;
        if (targetNode) {
          const pos = getPosition(sf, targetNode);
          const confidence = matchedFakeToken ? 'high' : 'medium';
          const severity = matchedFakeToken ? 'critical' : 'high';
          findings.push({
            ruleId: 'NP-MOCK-004',
            classification: 'MOCKED',
            severity,
            confidence,
            severityRationale: matchedFakeToken
              ? 'Critical impact: hardcoded mock authentication/session token bypasses real credential verification.'
              : 'High impact: API or auth handler returns a static payload without a detectable backend/database call.',
            confidenceRationale: matchedFakeToken
              ? 'High confidence: literal token string explicitly matches mock/fake/demo token naming and no auth/DB call was detected.'
              : 'Medium confidence: handler returns static user/token fields with no direct DB/network call detected, though validation may occur in middleware.',
            filePath: file.relativePath,
            line: pos.line,
            column: pos.column,
            evidence: getEvidenceSnippet(sf, targetNode),
            explanation: `Function "${fnName || 'handler'}" returns a hardcoded authentication or API payload without executing any detectable database query, credential verification, or upstream service call.`,
            whyItMatters:
              'Stubbed auth and API routes can allow unauthorized access or serve static responses in production while appearing functional during happy-path testing.',
            suggestedInvestigation:
              'Verify authentication/API implementation in this route or service and test with invalid credentials or empty database state.',
            detector: this.id,
            verificationHint: 'REQUIRES_RUNTIME_CHECK'
          });
        }
      }
    });

    return findings;
  }
}

function collectImportedIdentifiers(decl: ts.ImportDeclaration): string[] {
  const names: string[] = [];
  const clause = decl.importClause;
  if (!clause) return names;
  if (clause.name) names.push(clause.name.text);
  if (clause.namedBindings) {
    if (ts.isNamespaceImport(clause.namedBindings)) {
      names.push(clause.namedBindings.name.text);
    } else if (ts.isNamedImports(clause.namedBindings)) {
      for (const el of clause.namedBindings.elements) {
        names.push(el.name.text);
        if (el.propertyName) names.push(el.propertyName.text);
      }
    }
  }
  return names;
}

function isDomainDatasetJson(jsonData: unknown, filename: string): boolean {
  if (
    /(users?|products?|orders?|analytics|notifications?|invoices?|customers?|transactions?|inventory|employees?|tickets?|metrics|stats)\.json$/i.test(
      filename
    )
  ) {
    return true;
  }

  if (Array.isArray(jsonData) && jsonData.length >= 2) {
    return hasDomainKeysInRecords(jsonData);
  }

  if (jsonData && typeof jsonData === 'object' && !Array.isArray(jsonData)) {
    const obj = jsonData as Record<string, unknown>;
    for (const [key, val] of Object.entries(obj)) {
      if (
        Array.isArray(val) &&
        val.length >= 2 &&
        (/(users?|products?|orders?|items?|notifications?|invoices?|customers?|transactions?|data|records)/i.test(
          key
        ) ||
          hasDomainKeysInRecords(val))
      ) {
        return true;
      }
    }
  }

  return false;
}

function hasDomainKeysInRecords(records: unknown[]): boolean {
  const first = records[0];
  if (!first || typeof first !== 'object' || Array.isArray(first)) {
    return false;
  }
  const keys = Object.keys(first as Record<string, unknown>).map((k) => k.toLowerCase());
  let hits = 0;
  for (const key of keys) {
    if (DOMAIN_JSON_KEYS.has(key)) hits += 1;
  }
  return hits >= 2;
}
