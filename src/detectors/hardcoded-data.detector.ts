import ts from 'typescript';
import type { Detector, DetectorContext, Finding } from '../types/index.js';
import {
  getEvidenceSnippet,
  getPosition,
  hasIgnoreDirective,
  isInsideConditionalEnvironmentGuard,
  visitAst
} from '../scanner/ast-utils.js';

const KPI_LABEL_RE =
  /\b(total revenue|monthly revenue|mrr|arr|active users|total users|new users|conversion rate|churn rate|total orders|avg\.? order|average order|net profit|gross sales|page views|subscribers|revenue|signups|sessions)\b/i;

const CURRENCY_OR_METRIC_VAL_RE =
  /^(\$|€|£|¥)?\s*\d{1,3}(,\d{3})*(\.\d+)?\s*(k|m|b|%)?$|^[+-]\d+(\.\d+)?%$/i;

const PRICING_CONTEXT_RE =
  /\b(pricing|per month|\/mo|\/month|\/yr|\/year|billed annually|free trial)\b/i;

const PLACEHOLDER_IDENTITY_RE =
  /(@(example|test|demo|acme|company|placeholder)\.(com|org|io)|john\s+doe|jane\s+doe|alex\s+morgan|sarah\s+jenkins|pravatar\.cc|ui-avatars\.com)/i;

const CHART_TIME_KEYS = new Set([
  'month',
  'day',
  'date',
  'week',
  'year',
  'quarter',
  'period',
  'label',
  'name',
  'time'
]);

const CHART_METRIC_KEYS = new Set([
  'revenue',
  'sales',
  'users',
  'value',
  'count',
  'visits',
  'orders',
  'profit',
  'expenses',
  'signups',
  'growth',
  'uv',
  'pv',
  'amt',
  'amount',
  'total',
  'views',
  'clicks'
]);

const MONTH_OR_DAY_VALUE_RE =
  /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun|q[1-4]|week\s*\d+|\d{4}-\d{2})$/i;

export class HardcodedDataDetector implements Detector {
  readonly id = 'hardcoded-data';
  readonly name = 'Hardcoded Data Detector';
  readonly description =
    'Detects hardcoded dashboard analytics, static entity collections, placeholder user profiles, and fixed chart datasets while ignoring legitimate constants and marketing copy.';

  detect(context: DetectorContext): Finding[] {
    const { file } = context;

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
    const findings: Finding[] = [];
    const fileText = file.content;

    // Quick check if file is purely a marketing/pricing page
    const isLikelyPricingFile =
      /pricing/i.test(file.relativePath) && !/dashboard|analytics|revenue|admin/i.test(file.relativePath);

    visitAst(sf, (node) => {
      if (hasIgnoreDirective(sf, node)) return;
      if (isInsideConditionalEnvironmentGuard(node, sf)) return;

      // Check variable declarations with array or object literals
      if (ts.isVariableDeclaration(node) && node.initializer) {
        const varName = ts.isIdentifier(node.name) ? node.name.text : '';

        // Unwrap `as const`
        const init = unwrapTypeAssertion(node.initializer);

        if (ts.isArrayLiteralExpression(init)) {
          this.inspectArrayLiteral(init, varName, sf, file.relativePath, fileText, isLikelyPricingFile, findings);
        } else if (ts.isObjectLiteralExpression(init)) {
          this.inspectProfileObject(init, varName, sf, file.relativePath, findings);
        }
      }

      // Check useState({...}) or useState([...])
      if (
        ts.isCallExpression(node) &&
        /^(React\.)?useState$/.test(node.expression.getText(sf)) &&
        node.arguments.length >= 1
      ) {
        const arg = unwrapTypeAssertion(node.arguments[0]!);
        const stateVarName = extractUseStateVarName(node);

        if (ts.isObjectLiteralExpression(arg)) {
          this.inspectProfileObject(arg, stateVarName, sf, file.relativePath, findings);
        } else if (ts.isArrayLiteralExpression(arg)) {
          this.inspectArrayLiteral(
            arg,
            stateVarName,
            sf,
            file.relativePath,
            fileText,
            isLikelyPricingFile,
            findings
          );
        }
      }

      // Check JSX Stat/KPI cards with hardcoded metric strings
      if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
        this.inspectJsxStatElement(node, sf, file.relativePath, isLikelyPricingFile, findings);
      }
    });

    return findings;
  }

  private inspectArrayLiteral(
    arr: ts.ArrayLiteralExpression,
    varName: string,
    sf: ts.SourceFile,
    filePath: string,
    fileText: string,
    isLikelyPricingFile: boolean,
    findings: Finding[]
  ): void {
    const objectElems = arr.elements.filter((el): el is ts.ObjectLiteralExpression =>
      ts.isObjectLiteralExpression(el)
    );
    if (objectElems.length < 2) return;

    const firstKeys = getObjectKeys(objectElems[0]!);
    const lowerKeys = new Set(firstKeys.map((k) => k.toLowerCase()));
    const snippet = getEvidenceSnippet(sf, arr);
    const pos = getPosition(sf, arr);

    // Exempt UI config / navigation / dropdown / columns / FAQ / theme arrays
    if (isLegitimateStaticUiArray(lowerKeys, snippet, isLikelyPricingFile)) {
      return;
    }

    // NP-HARD-004: Fixed chart / time-series datasets
    if (objectElems.length >= 3) {
      const hasTimeKey = firstKeys.some((k) => CHART_TIME_KEYS.has(k.toLowerCase()));
      const hasMetricKey = firstKeys.some((k) => CHART_METRIC_KEYS.has(k.toLowerCase()));
      const hasNumericMetricValues = objectElems.every((obj) =>
        hasAnyNumericProperty(obj, CHART_METRIC_KEYS)
      );
      const hasTimePeriodValues = objectElems.some((obj) =>
        hasStringPropertyMatching(obj, CHART_TIME_KEYS, MONTH_OR_DAY_VALUE_RE)
      );

      if (
        hasTimeKey &&
        hasMetricKey &&
        hasNumericMetricValues &&
        (hasTimePeriodValues || /chart|series|analytics|revenue|traffic|trend/i.test(varName))
      ) {
        const confidence = hasTimePeriodValues ? 'high' : 'medium';
        findings.push({
          ruleId: 'NP-HARD-004',
          classification: 'HARDCODED',
          severity: 'high',
          confidence,
          severityRationale:
            'High impact: analytics charts backed by fixed in-code points mislead users about live business trends.',
          confidenceRationale:
            confidence === 'high'
              ? `High confidence: ${objectElems.length} objects combine calendar/time labels with numeric metric values.`
              : `Medium confidence: variable "${varName || 'array'}" matches chart series structure with numeric metrics.`,
          filePath,
          line: pos.line,
          column: pos.column,
          evidence: snippet,
          explanation: `Static chart dataset "${varName || 'array'}" contains ${objectElems.length} hardcoded time-series points.`,
          whyItMatters:
            'If rendered inside an analytics chart without backend data fetching, metrics shown to users are fabricated rather than computed from real events.',
          suggestedInvestigation:
            'Check whether the chart component fetches real time-series data or renders these static values unconditionally.',
          detector: this.id,
          verificationHint: 'REQUIRES_RUNTIME_CHECK'
        });
        return;
      }
    }

    // NP-HARD-001: Hardcoded KPI / dashboard stats array
    const arrText = arr.getText(sf);
    if (
      KPI_LABEL_RE.test(arrText) &&
      !PRICING_CONTEXT_RE.test(arrText) &&
      hasFormattedMetricValue(objectElems)
    ) {
      findings.push({
        ruleId: 'NP-HARD-001',
        classification: 'HARDCODED',
        severity: 'high',
        confidence: 'high',
        severityRationale:
          'High impact: fixed revenue/user KPI cards display fabricated operational metrics.',
        confidenceRationale:
          'High confidence: business KPI labels are paired directly with formatted numeric/currency metric literals.',
        filePath,
        line: pos.line,
        column: pos.column,
        evidence: snippet,
        explanation: `Hardcoded dashboard statistics array "${varName || 'metrics'}" embeds static KPI figures directly in application source code.`,
        whyItMatters:
          'Users and stakeholders viewing the dashboard see unchanging placeholder numbers instead of real metrics.',
        suggestedInvestigation:
          'Verify whether these statistics are replaced by an API response at runtime or displayed directly as live metrics.',
        detector: this.id,
        verificationHint: 'REQUIRES_RUNTIME_CHECK'
      });
      return;
    }

    // NP-HARD-002: Static product, user, order, or notification collections rendered dynamically
    const entityMatch = classifyDomainCollection(lowerKeys, varName);
    if (entityMatch) {
      // Check if the variable is rendered via .map or used as initial state, or returned from API
      const isRenderedOrUsedAsData =
        !varName ||
        new RegExp(`\\b${escapeRegExp(varName)}\\s*\\.\\s*map\\b`).test(fileText) ||
        new RegExp(`useState\\s*(<[^>]*>)?\\s*\\(\\s*${escapeRegExp(varName)}\\s*\\)`).test(fileText) ||
        new RegExp(`\\breturn\\s+${escapeRegExp(varName)}\\b`).test(fileText) ||
        /\bexport\b/.test(arr.parent?.parent?.parent?.getText(sf) ?? '') ||
        isInsideComponentOrApi(arr);

      if (isRenderedOrUsedAsData) {
        findings.push({
          ruleId: 'NP-HARD-002',
          classification: 'HARDCODED',
          severity: 'high',
          confidence: entityMatch.confidence,
          severityRationale: `High impact: static ${entityMatch.entityType} records replace a real backend catalog or feed.`,
          confidenceRationale:
            entityMatch.confidence === 'high'
              ? `High confidence: ${objectElems.length} array elements share ${entityMatch.entityType} schema fields and are rendered or returned in application code.`
              : `Medium confidence: collection name "${varName}" and object IDs suggest domain entities, though context may be static reference data.`,
          filePath,
          line: pos.line,
          column: pos.column,
          evidence: snippet,
          explanation: `Static ${entityMatch.entityType} collection "${varName || 'items'}" (${objectElems.length} hardcoded records) is defined in application code and appears to populate dynamic UI or data state.`,
          whyItMatters: `Without backend hydration, users interact with static placeholder ${entityMatch.entityType} records that cannot reflect real database changes.`,
          suggestedInvestigation: `Confirm whether "${varName || 'this collection'}" is fetched from an API/database or if users are viewing static placeholder ${entityMatch.entityType} records.`,
          detector: this.id,
          verificationHint: 'REQUIRES_RUNTIME_CHECK'
        });
      }
    }
  }

  private inspectProfileObject(
    obj: ts.ObjectLiteralExpression,
    varName: string,
    sf: ts.SourceFile,
    filePath: string,
    findings: Finding[]
  ): void {
    const keys = getObjectKeys(obj).map((k) => k.toLowerCase());
    const hasEmail = keys.includes('email');
    const hasNameOrRole =
      keys.includes('name') ||
      keys.includes('fullname') ||
      keys.includes('username') ||
      keys.includes('role') ||
      keys.includes('avatar');

    if (!hasEmail || !hasNameOrRole) return;

    // Ensure values are non-empty literals (not `{ name: '', email: '' }` initial form state)
    const populatedValues = getNonEmptyStringLiteralValues(obj);
    if (populatedValues.length < 2) return;

    // Avoid flagging auth payload inside mock-data detector duplicate if handled there,
    // focus on user profile / component state / currentUser objects
    const text = obj.getText(sf);
    const hasPlaceholderIdentity = PLACEHOLDER_IDENTITY_RE.test(text);
    const isProfileVar =
      /^(user|currentuser|profile|account|admin|member|userdata|initialprofile|defaultuser)$/i.test(
        varName
      ) || ts.isCallExpression(obj.parent);

    if (!hasPlaceholderIdentity && !isProfileVar) return;

    const pos = getPosition(sf, obj);
    const confidence = hasPlaceholderIdentity ? 'high' : 'medium';
    findings.push({
      ruleId: 'NP-HARD-003',
      classification: 'HARDCODED',
      severity: hasPlaceholderIdentity ? 'high' : 'medium',
      confidence,
      severityRationale: hasPlaceholderIdentity
        ? 'High impact: placeholder identity data may appear to all users as a signed-in account.'
        : 'Medium impact: pre-populated user state may reflect default profile scaffolding rather than real session data.',
      confidenceRationale: hasPlaceholderIdentity
        ? 'High confidence: object contains explicit placeholder identity patterns (e.g., example.com or John/Jane Doe).'
        : 'Medium confidence: profile state is initialized with non-empty strings, though it may be overwritten asynchronously after mount.',
      filePath,
      line: pos.line,
      column: pos.column,
      evidence: getEvidenceSnippet(sf, obj),
      explanation: `Hardcoded user profile object "${varName || 'profile'}" is populated with static identity data (such as a fixed name, email, or role) instead of loading from an authenticated session or API.`,
      whyItMatters:
        'Users may see someone else’s placeholder name/email or believe they are signed in when no real authentication session exists.',
      suggestedInvestigation:
        'Check whether this object is overwritten after session fetch completes or permanently displayed as the active user profile.',
      detector: this.id,
      verificationHint: 'REQUIRES_RUNTIME_CHECK'
    });
  }

  private inspectJsxStatElement(
    node: ts.JsxSelfClosingElement | ts.JsxOpeningElement,
    sf: ts.SourceFile,
    filePath: string,
    isLikelyPricingFile: boolean,
    findings: Finding[]
  ): void {
    if (isLikelyPricingFile) return;

    const tagName = node.tagName.getText(sf);
    if (!/(Stat|Metric|Kpi|Summary|Revenue|Analytics)(Card|Tile|Box|Widget)?$/i.test(tagName)) {
      return;
    }

    let titleText = '';
    let valueText = '';

    for (const prop of node.attributes.properties) {
      if (!ts.isJsxAttribute(prop) || !prop.initializer) continue;
      const attrName = prop.name.getText(sf).toLowerCase();
      if (ts.isStringLiteral(prop.initializer)) {
        if (attrName === 'title' || attrName === 'label' || attrName === 'name') {
          titleText = prop.initializer.text;
        } else if (attrName === 'value' || attrName === 'amount' || attrName === 'metric') {
          valueText = prop.initializer.text;
        }
      }
    }

    if (
      titleText &&
      valueText &&
      KPI_LABEL_RE.test(titleText) &&
      CURRENCY_OR_METRIC_VAL_RE.test(valueText.trim()) &&
      !PRICING_CONTEXT_RE.test(titleText)
    ) {
      const pos = getPosition(sf, node);
      findings.push({
        ruleId: 'NP-HARD-001',
        classification: 'HARDCODED',
        severity: 'high',
        confidence: 'high',
        severityRationale:
          'High impact: static KPI values inside metric card components present fabricated business data.',
        confidenceRationale:
          'High confidence: metric card JSX props pass literal business KPI label and formatted numeric value.',
        filePath,
        line: pos.line,
        column: pos.column,
        evidence: getEvidenceSnippet(sf, node),
        explanation: `<${tagName}> renders hardcoded KPI metric "${titleText}: ${valueText}" as static JSX props with no dynamic data binding.`,
        whyItMatters:
          'Static metric cards create the illusion of live telemetry while displaying frozen numbers.',
        suggestedInvestigation:
          'Verify whether this metric card should be wired to an analytics API or backend query.',
        detector: this.id,
        verificationHint: 'STATIC_EVIDENCE_ONLY'
      });
    }
  }
}

function unwrapTypeAssertion(expr: ts.Expression): ts.Expression {
  let current = expr;
  while (
    ts.isAsExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isParenthesizedExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function extractUseStateVarName(call: ts.CallExpression): string {
  if (
    call.parent &&
    ts.isVariableDeclaration(call.parent) &&
    ts.isArrayBindingPattern(call.parent.name)
  ) {
    const first = call.parent.name.elements[0];
    if (first && ts.isBindingElement(first) && ts.isIdentifier(first.name)) {
      return first.name.text;
    }
  }
  return '';
}

function getObjectKeys(obj: ts.ObjectLiteralExpression): string[] {
  const keys: string[] = [];
  for (const prop of obj.properties) {
    if (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)) {
      keys.push(prop.name.getText().replace(/['"`]/g, ''));
    }
  }
  return keys;
}

function getNonEmptyStringLiteralValues(obj: ts.ObjectLiteralExpression): string[] {
  const vals: string[] = [];
  for (const prop of obj.properties) {
    if (
      ts.isPropertyAssignment(prop) &&
      (ts.isStringLiteral(prop.initializer) || ts.isNoSubstitutionTemplateLiteral(prop.initializer))
    ) {
      const v = prop.initializer.text.trim();
      if (v.length > 0) vals.push(v);
    }
  }
  return vals;
}

function hasAnyNumericProperty(
  obj: ts.ObjectLiteralExpression,
  candidateKeys: Set<string>
): boolean {
  for (const prop of obj.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const key = prop.name.getText().replace(/['"`]/g, '').toLowerCase();
    if (candidateKeys.has(key) && ts.isNumericLiteral(prop.initializer)) {
      return true;
    }
  }
  return false;
}

function hasStringPropertyMatching(
  obj: ts.ObjectLiteralExpression,
  candidateKeys: Set<string>,
  pattern: RegExp
): boolean {
  for (const prop of obj.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const key = prop.name.getText().replace(/['"`]/g, '').toLowerCase();
    if (
      candidateKeys.has(key) &&
      (ts.isStringLiteral(prop.initializer) || ts.isNoSubstitutionTemplateLiteral(prop.initializer))
    ) {
      if (pattern.test(prop.initializer.text.trim())) {
        return true;
      }
    }
  }
  return false;
}

function hasFormattedMetricValue(objects: ts.ObjectLiteralExpression[]): boolean {
  for (const obj of objects) {
    for (const prop of obj.properties) {
      if (!ts.isPropertyAssignment(prop)) continue;
      if (ts.isStringLiteral(prop.initializer) || ts.isNoSubstitutionTemplateLiteral(prop.initializer)) {
        if (CURRENCY_OR_METRIC_VAL_RE.test(prop.initializer.text.trim())) {
          return true;
        }
      }
    }
  }
  return false;
}

function isLegitimateStaticUiArray(
  lowerKeys: Set<string>,
  snippet: string,
  isLikelyPricingFile: boolean
): boolean {
  // Navigation / links
  if (
    (lowerKeys.has('href') || lowerKeys.has('to') || lowerKeys.has('path')) &&
    (lowerKeys.has('label') || lowerKeys.has('title') || lowerKeys.has('name')) &&
    !lowerKeys.has('price') &&
    !lowerKeys.has('email')
  ) {
    return true;
  }

  // Select / dropdown / radio options (only label + value, not KPI cards with change/trend)
  if (
    lowerKeys.has('label') &&
    lowerKeys.has('value') &&
    lowerKeys.size <= 2 &&
    !KPI_LABEL_RE.test(snippet)
  ) {
    return true;
  }

  // Table columns config
  if (
    lowerKeys.has('accessor') ||
    lowerKeys.has('accessorkey') ||
    (lowerKeys.has('header') && lowerKeys.has('key'))
  ) {
    return true;
  }

  // FAQ items
  if (lowerKeys.has('question') && lowerKeys.has('answer')) {
    return true;
  }

  // Pricing tiers / marketing plans
  if (
    isLikelyPricingFile ||
    (lowerKeys.has('features') && (lowerKeys.has('cta') || lowerKeys.has('popular') || lowerKeys.has('interval'))) ||
    PRICING_CONTEXT_RE.test(snippet)
  ) {
    return true;
  }

  // Marketing feature cards, illustrations, or partner logos (without domain entity keys)
  if (
    (lowerKeys.has('title') && lowerKeys.has('description')) ||
    lowerKeys.has('alt') ||
    lowerKeys.has('svg') ||
    lowerKeys.has('illustration') ||
    (lowerKeys.has('quote') && lowerKeys.has('author'))
  ) {
    if (
      !lowerKeys.has('price') &&
      !lowerKeys.has('status') &&
      !lowerKeys.has('time') &&
      !lowerKeys.has('timestamp') &&
      !lowerKeys.has('email')
    ) {
      return true;
    }
  }

  return false;
}

function classifyDomainCollection(
  lowerKeys: Set<string>,
  varName: string
): { entityType: string; confidence: 'high' | 'medium' } | undefined {
  // Products / Inventory
  if (
    (lowerKeys.has('price') || lowerKeys.has('sku') || lowerKeys.has('stock') || lowerKeys.has('inventory')) &&
    (lowerKeys.has('name') || lowerKeys.has('title'))
  ) {
    return { entityType: 'product/inventory', confidence: 'high' };
  }

  // Users / Customers / Team members with emails
  if (
    lowerKeys.has('email') &&
    (lowerKeys.has('name') || lowerKeys.has('role') || lowerKeys.has('status') || lowerKeys.has('avatar'))
  ) {
    return { entityType: 'user/customer', confidence: 'high' };
  }

  // Orders / Invoices / Transactions
  if (
    (lowerKeys.has('amount') || lowerKeys.has('total')) &&
    (lowerKeys.has('status') || lowerKeys.has('customer') || lowerKeys.has('date') || lowerKeys.has('orderid'))
  ) {
    return { entityType: 'order/transaction', confidence: 'high' };
  }

  // Notifications / Activity feed
  if (
    (lowerKeys.has('message') || lowerKeys.has('title') || lowerKeys.has('text')) &&
    (lowerKeys.has('time') || lowerKeys.has('timestamp') || lowerKeys.has('createdat') || lowerKeys.has('read') || lowerKeys.has('unread')) &&
    !/faq|steps|features/i.test(varName)
  ) {
    return { entityType: 'notification/activity', confidence: 'high' };
  }

  // Fallback by strong variable naming + id
  if (
    lowerKeys.has('id') &&
    /^(products|inventory|users|customers|orders|transactions|invoices|notifications|tickets|employees)$/i.test(
      varName
    )
  ) {
    return { entityType: 'domain entity', confidence: 'medium' };
  }

  return undefined;
}

function isInsideComponentOrApi(node: ts.Node): boolean {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (ts.isFunctionDeclaration(current) || ts.isArrowFunction(current) || ts.isFunctionExpression(current)) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
