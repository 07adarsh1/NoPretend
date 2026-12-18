import type ts from 'typescript';
import { z } from 'zod';

export const ClassificationSchema = z.enum([
  'MOCKED',
  'HARDCODED',
  'PLACEHOLDER',
  'CLIENT_ONLY',
  'SUSPICIOUS',
  'UNVERIFIED'
]);

export type Classification = z.infer<typeof ClassificationSchema>;

export const SeveritySchema = z.enum(['low', 'medium', 'high', 'critical']);
export type Severity = z.infer<typeof SeveritySchema>;

export const ConfidenceSchema = z.enum(['low', 'medium', 'high']);
export type Confidence = z.infer<typeof ConfidenceSchema>;

export const VerificationHintSchema = z.enum([
  'STATIC_EVIDENCE_ONLY',
  'REQUIRES_RUNTIME_CHECK',
  'CONTEXT_DEPENDENT'
]);
export type VerificationHint = z.infer<typeof VerificationHintSchema>;

export const FindingSchema = z.object({
  ruleId: z.string().min(1),
  classification: ClassificationSchema,
  severity: SeveritySchema,
  confidence: ConfidenceSchema,
  severityRationale: z.string().min(1),
  confidenceRationale: z.string().min(1),
  filePath: z.string().min(1),
  line: z.number().int().positive(),
  column: z.number().int().positive().optional(),
  evidence: z.string().min(1),
  explanation: z.string().min(1),
  whyItMatters: z.string().min(1),
  suggestedInvestigation: z.string().min(1),
  detector: z.string().min(1),
  verificationHint: VerificationHintSchema.default('REQUIRES_RUNTIME_CHECK'),
  tags: z.array(z.string()).optional()
});

export type Finding = z.infer<typeof FindingSchema>;

export type FileRole =
  | 'app'
  | 'api'
  | 'test'
  | 'demo'
  | 'config'
  | 'fixture-module'
  | 'ui-primitive';

export interface FileEntry {
  absolutePath: string;
  relativePath: string;
  extension: string;
  role: FileRole;
  content: string;
  sourceFile?: ts.SourceFile;
  jsonData?: unknown;
}

export interface ProjectImportEdge {
  fromFile: string;
  specifier: string;
  resolvedRelativePath?: string;
  importedNames: string[];
  line: number;
}

export interface ProjectIndex {
  rootPath: string;
  files: Map<string, FileEntry>;
  importsByFile: Map<string, ProjectImportEdge[]>;
  importersByTarget: Map<string, string[]>;
  persistenceFiles: Set<string>;
  exportedPersistenceSymbols: Map<string, Set<string>>;
  hasApiOrDbLayer: boolean;
}

export interface DetectorContext {
  file: FileEntry;
  project: ProjectIndex;
  config: ResolvedScanConfig;
}

export interface Detector {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  detect(context: DetectorContext): Finding[];
}

export interface ScanError {
  filePath?: string;
  message: string;
  code: string;
}

export interface ScanSummary {
  totalFilesDiscovered: number;
  filesScanned: number;
  filesSkipped: number;
  testFilesIgnored: number;
  demoFilesIgnored: number;
  totalFindings: number;
  byClassification: Record<Classification, number>;
  bySeverity: Record<Severity, number>;
  byConfidence: Record<Confidence, number>;
  durationMs: number;
}

export interface ScanResult {
  tool: {
    name: 'nopretend';
    version: string;
    phase: 'phase-1-static';
  };
  targetPath: string;
  timestamp: string;
  config: ResolvedScanConfig;
  summary: ScanSummary;
  findings: Finding[];
  errors: ScanError[];
  warnings: string[];
}

export const ScanConfigFileSchema = z.object({
  exclude: z.array(z.string()).optional(),
  include: z.array(z.string()).optional(),
  testPaths: z.array(z.string()).optional(),
  demoPaths: z.array(z.string()).optional(),
  configPaths: z.array(z.string()).optional(),
  disabledRules: z.array(z.string()).optional(),
  minSeverity: SeveritySchema.optional(),
  maxFindingsPerRulePerFile: z.number().int().positive().optional(),
  includeDemoFiles: z.boolean().optional(),
  includeTestFiles: z.boolean().optional(),
  graphLimits: z
    .object({
      maxFiles: z.number().int().positive().optional(),
      maxNodes: z.number().int().positive().optional(),
      maxEdges: z.number().int().positive().optional(),
      maxDepth: z.number().int().positive().optional()
    })
    .optional()
});

export type ScanConfigFile = z.infer<typeof ScanConfigFileSchema>;

export interface ResolvedScanConfig {
  exclude: string[];
  include: string[];
  testPaths: string[];
  demoPaths: string[];
  configPaths: string[];
  disabledRules: string[];
  minSeverity: Severity;
  maxFindingsPerRulePerFile: number;
  includeDemoFiles: boolean;
  includeTestFiles: boolean;
}

export interface ScanOptions {
  targetPath: string;
  minSeverity?: Severity;
  exclude?: string[];
  disabledRules?: string[];
  configPath?: string;
}

/**
 * Extensible hook interface for future Phase 2 runtime verification providers.
 */
export interface RuntimeVerificationHook {
  readonly id: string;
  canVerify(finding: Finding): boolean;
}
