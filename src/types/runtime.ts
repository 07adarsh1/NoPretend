import { z } from 'zod';

export const RuntimeScenarioTypeSchema = z.enum([
  'FORM_SUBMISSION',
  'NAVIGATION',
  'API_REQUEST',
  'API_RESPONSE',
  'CLIENT_STATE_CHANGE',
  'FILE_UPLOAD',
  'DATA_PERSISTENCE',
  'AUTHENTICATION',
  'REFRESH_PERSISTENCE'
]);
export type RuntimeScenarioType = z.infer<typeof RuntimeScenarioTypeSchema>;

export const RuntimeClassificationSchema = z.enum([
  'RUNTIME_PASS',
  'RUNTIME_FAIL',
  'RUNTIME_BLOCKED',
  'RUNTIME_UNVERIFIED',
  'RUNTIME_SKIPPED'
]);
export type RuntimeClassification = z.infer<typeof RuntimeClassificationSchema>;

export const BackendEvidenceClassificationSchema = z.enum([
  'NON_INTERCEPTED_HTTP',
  'MOCKED_RESPONSE',
  'BACKEND_ORIGIN_UNVERIFIED',
  'NETWORK_UNAVAILABLE'
]);
export type BackendEvidenceClassification = z.infer<typeof BackendEvidenceClassificationSchema>;

export const PersistenceEvidenceLevelSchema = z.enum([
  'UI_PERSISTED_AFTER_RELOAD',
  'API_READBACK_CONFIRMED',
  'DATABASE_READBACK_CONFIRMED',
  'PERSISTENCE_UNVERIFIED'
]);
export type PersistenceEvidenceLevel = z.infer<typeof PersistenceEvidenceLevelSchema>;

export const InterceptionMechanismSchema = z.enum([
  'playwright-route',
  'msw',
  'service-worker',
  'mock-server-header',
  'mock-payload-marker',
  'none'
]);
export type InterceptionMechanism = z.infer<typeof InterceptionMechanismSchema>;

export const RiskLevelSchema = z.enum(['low', 'medium', 'high', 'destructive']);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const EnvironmentKindSchema = z.enum(['local', 'staging', 'production', 'unknown']);
export type EnvironmentKind = z.infer<typeof EnvironmentKindSchema>;

export interface FormFieldHint {
  name?: string;
  label?: string;
  placeholder?: string;
  inputType: string;
  testId?: string;
  tagName: 'input' | 'textarea' | 'select';
}

export interface ScenarioStep {
  action:
    | 'navigate'
    | 'fill'
    | 'click'
    | 'uploadFile'
    | 'reload'
    | 'wait'
    | 'assertText'
    | 'assertVisible';
  selectorHint?: {
    role?: string;
    label?: string;
    placeholder?: string;
    testId?: string;
    text?: string;
    inputType?: string;
    name?: string;
  };
  value?: string;
  description: string;
}

export interface RuntimeScenario {
  id: string;
  featureId: string;
  featureName: string;
  type: RuntimeScenarioType;
  title: string;
  routePath: string;
  preconditions: string[];
  userActions: ScenarioStep[];
  expectedOutcome: string;
  assertions: string[];
  requiredCapabilities: string[];
  riskLevel: RiskLevel;
  isDestructive: boolean;
  isMutation: boolean;
  destructiveReason?: string;
  evidenceRequirements: string[];
  metadata?: {
    expectedApiPath?: string;
    readbackApiPath?: string;
    expectedMethod?: string;
    formFields?: FormFieldHint[];
    submitLabel?: string;
    submitTestId?: string;
    verifyPersistenceValue?: string;
    isMockedHint?: boolean;
    isClientOnlyHint?: boolean;
  };
}

export interface PreflightResult {
  targetPath: string;
  framework: 'nextjs' | 'vite' | 'react' | 'node-http' | 'unknown';
  startCommand?: string;
  startCommandAuthorized: boolean;
  baseUrl?: string;
  baseUrlValid: boolean;
  environment: EnvironmentKind;
  playwrightAvailable: boolean;
  browserAvailable: boolean;
  browserExecutablePath?: string;
  testCredentialsProvided: boolean;
  externalIntegrationsDetected: string[];
  destructiveScenariosDetected: string[];
  canExecuteBrowserTests: boolean;
  mutationAllowed: boolean;
  blockReasons: string[];
  warnings: string[];
}

export const SanitizedNetworkEventSchema = z.object({
  url: z.string(),
  method: z.string(),
  status: z.number().int().nullable(),
  timingMs: z.number().nonnegative(),
  backendEvidence: BackendEvidenceClassificationSchema,
  interceptionMechanism: InterceptionMechanismSchema,
  fromServiceWorker: z.boolean(),
  detectionReasons: z.array(z.string()),
  nonSensitiveHeaders: z.record(z.string(), z.string()),
  responseMeta: z.object({
    contentType: z.string().optional(),
    ok: z.boolean(),
    isMockHeader: z.boolean(),
    isIntercepted: z.boolean(),
    hasMockPayloadMarker: z.boolean(),
    bodyKeys: z.array(z.string()).optional()
  })
});
export type SanitizedNetworkEvent = z.infer<typeof SanitizedNetworkEventSchema>;

export interface PersistenceCheckResult {
  attempted: boolean;
  evidenceLevel: PersistenceEvidenceLevel;
  persisted: boolean | null; // null = UNVERIFIED
  browserStorageOnly: boolean;
  apiReadbackObserved: boolean;
  databaseReadbackObserved: boolean;
  preValue?: string;
  submittedValue?: string;
  postReloadValue?: string;
  notes: string;
}

export interface ScenarioExecutionResult {
  scenarioId: string;
  featureId: string;
  featureName: string;
  title: string;
  type: RuntimeScenarioType;
  classification: RuntimeClassification;
  classificationReason: string;
  stepsExecuted: string[];
  assertionsChecked: Array<{ assertion: string; passed: boolean; detail: string }>;
  expectedResult: string;
  actualResult: string;
  networkEvents: SanitizedNetworkEvent[];
  persistenceResult?: PersistenceCheckResult;
  consoleErrors: string[];
  screenshotPaths: string[];
  tracePath?: string;
  traceSanitized: boolean;
  networkLogPath?: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
}

export const RuntimeReportSchema = z.object({
  schemaVersion: z.literal('1.1.0'),
  tool: z.object({
    name: z.literal('nopretend'),
    version: z.string(),
    phase: z.literal('phase-3.1-runtime')
  }),
  targetPath: z.string(),
  timestamp: z.string(),
  dryRun: z.boolean(),
  artifactSecurity: z.object({
    localOnlyStorage: z.boolean(),
    screenshotsEnabled: z.boolean(),
    tracesEnabled: z.boolean(),
    tracesSanitized: z.literal(false),
    traceDisclosure: z.string(),
    redactedReportFields: z.array(z.string())
  }),
  preflight: z.object({
    framework: z.string(),
    environment: EnvironmentKindSchema,
    baseUrl: z.string().optional(),
    baseUrlValid: z.boolean(),
    startCommand: z.string().optional(),
    startCommandAuthorized: z.boolean(),
    playwrightAvailable: z.boolean(),
    browserAvailable: z.boolean(),
    testCredentialsProvided: z.boolean(),
    externalIntegrationsDetected: z.array(z.string()),
    destructiveScenariosDetected: z.array(z.string()),
    canExecuteBrowserTests: z.boolean(),
    mutationAllowed: z.boolean(),
    blockReasons: z.array(z.string()),
    warnings: z.array(z.string())
  }),
  proposedPlan: z.array(z.unknown()),
  results: z.array(z.unknown()),
  summary: z.object({
    totalScenarios: z.number().int().nonnegative(),
    byClassification: z.record(RuntimeClassificationSchema, z.number().int().nonnegative()),
    durationMs: z.number().nonnegative()
  }),
  limitations: z.array(z.string())
});

export type DatabaseReadbackVerifier = (input: {
  scenario: RuntimeScenario;
  submittedValue: string;
}) => Promise<boolean>;

export interface RuntimeVerifyOptions {
  targetPath: string;
  featureFilter?: string;
  dryRun?: boolean;
  baseUrl?: string;
  allowStart?: boolean;
  startCommand?: string;
  startCommandArgs?: { command: string; args: string[] };
  allowDestructive?: boolean;
  allowLocalNetwork?: boolean;
  allowInternalNetwork?: boolean;
  allowIntentionalMocks?: boolean;
  collectTraces?: boolean;
  collectScreenshots?: boolean;
  artifactsDir?: string;
  testCredentials?: {
    email?: string;
    password?: string;
  };
  databaseReadbackVerifier?: DatabaseReadbackVerifier;
  timeoutMs?: number;
}

export interface RuntimeReport {
  schemaVersion: '1.1.0';
  tool: {
    name: 'nopretend';
    version: string;
    phase: 'phase-3.1-runtime';
  };
  targetPath: string;
  timestamp: string;
  dryRun: boolean;
  artifactSecurity: {
    localOnlyStorage: boolean;
    screenshotsEnabled: boolean;
    tracesEnabled: boolean;
    tracesSanitized: false;
    traceDisclosure: string;
    redactedReportFields: string[];
  };
  preflight: PreflightResult;
  proposedPlan: RuntimeScenario[];
  results: ScenarioExecutionResult[];
  summary: {
    totalScenarios: number;
    byClassification: Record<RuntimeClassification, number>;
    durationMs: number;
  };
  limitations: string[];
}
