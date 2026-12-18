import { z } from 'zod';

export const REPAIR_SCHEMA_VERSION = '1.0.0' as const;

export const ApprovalStatusSchema = z.enum([
  'PLAN_ONLY',
  'APPROVAL_REQUIRED',
  'APPROVED',
  'REJECTED',
  'CANCELLED'
]);
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;

export const RootCauseStatusSchema = z.enum([
  'HYPOTHESIS',
  'CORROBORATED_STATIC_AND_RUNTIME'
]);
export type RootCauseStatus = z.infer<typeof RootCauseStatusSchema>;

export const RepairVerificationStatusSchema = z.enum([
  'RESOLVED',
  'PARTIALLY_RESOLVED',
  'UNRESOLVED',
  'REGRESSION_INTRODUCED',
  'VERIFICATION_BLOCKED'
]);
export type RepairVerificationStatus = z.infer<typeof RepairVerificationStatusSchema>;

export const SensitiveDomainFlagSchema = z.enum([
  'AUTH_MODIFICATION',
  'PAYMENT_INTEGRATION',
  'DATABASE_MIGRATION',
  'SECURITY_SENSITIVE',
  'EXTERNAL_SERVICE',
  'DESTRUCTIVE_OPERATION'
]);
export type SensitiveDomainFlag = z.infer<typeof SensitiveDomainFlagSchema>;

export const ProposedFileChangeSchema = z.object({
  filePath: z.string().min(1),
  changeType: z.enum(['create', 'modify', 'wire_api', 'replace_mock']),
  description: z.string().min(1)
});
export type ProposedFileChange = z.infer<typeof ProposedFileChangeSchema>;

export const RepairProposalSchema = z.object({
  repairId: z.string().min(1),
  affectedFeature: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    slug: z.string().min(1)
  }),
  relatedFindingIds: z.array(z.string()),
  rootCause: z.object({
    status: RootCauseStatusSchema,
    summary: z.string().min(1),
    reasoning: z.string().min(1)
  }),
  evidence: z.object({
    staticFindings: z.array(
      z.object({
        findingId: z.string(),
        ruleId: z.string(),
        classification: z.string(),
        severity: z.string(),
        confidence: z.string(),
        filePath: z.string(),
        line: z.number().int().positive(),
        snippet: z.string()
      })
    ),
    missingGraphLinks: z.array(
      z.object({
        nodeLabel: z.string(),
        expectedRelationship: z.string(),
        expectedTargetType: z.string(),
        filePath: z.string(),
        line: z.number().int().positive(),
        reason: z.string()
      })
    ),
    runtimeObservations: z.array(
      z.object({
        scenarioId: z.string(),
        classification: z.string(),
        reason: z.string(),
        persistenceLevel: z.string().optional(),
        networkSummary: z.string().optional()
      })
    )
  }),
  filesPotentiallyAffected: z.array(z.string()),
  proposedChanges: z.array(ProposedFileChangeSchema),
  expectedResult: z.string().min(1),
  riskLevel: z.enum(['low', 'medium', 'high', 'critical']),
  sensitiveDomains: z.array(SensitiveDomainFlagSchema),
  requiredApprovals: z.array(z.string()),
  approvalStatus: ApprovalStatusSchema,
  verificationScenarios: z.array(z.string()),
  potentialRegressions: z.array(z.string())
});
export type RepairProposal = z.infer<typeof RepairProposalSchema>;

export const RepairPlanBundleSchema = z.object({
  schemaVersion: z.literal(REPAIR_SCHEMA_VERSION),
  tool: z.object({
    name: z.literal('nopretend'),
    version: z.string(),
    phase: z.literal('phase-4-repair-planner')
  }),
  targetPath: z.string(),
  timestamp: z.string(),
  defaultBehavior: z.literal('PLAN_ONLY'),
  proposals: z.array(RepairProposalSchema),
  summary: z.object({
    totalProposals: z.number().int().nonnegative(),
    byApprovalStatus: z.record(ApprovalStatusSchema, z.number().int().nonnegative()),
    sensitiveProposalsCount: z.number().int().nonnegative()
  }),
  limitations: z.array(z.string())
});
export type RepairPlanBundle = z.infer<typeof RepairPlanBundleSchema>;

export interface ApprovalRecord {
  repairId: string;
  status: ApprovalStatus;
  approvedBy?: string;
  approvedAt?: string;
  confirmedSensitiveDomains: SensitiveDomainFlag[];
  reason?: string;
}

export interface GitWorkspaceState {
  isGitRepo: boolean;
  originalBranch?: string;
  originalCommit?: string;
  hasUncommittedChanges: boolean;
  uncommittedFiles: string[];
}

export interface IsolatedWorkspaceHandle {
  isolationKind: 'git-worktree' | 'disposable-copy';
  originalTargetPath: string;
  isolatedPath: string;
  gitState: GitWorkspaceState;
  cleanup: () => Promise<void>;
}

export interface RepairFileEdit {
  filePath: string; // Relative to project root
  content: string;
}

export interface RepairVerificationComparison {
  status: RepairVerificationStatus;
  reason: string;
  before: {
    findingCount: number;
    missingEvidenceCount: number;
    runtimeClassification?: string;
  };
  after: {
    findingCount: number;
    missingEvidenceCount: number;
    runtimeClassification?: string;
    testsPassed?: boolean | null;
  };
  resolvedFindingIds: string[];
  remainingFindingIds: string[];
  newlyIntroducedFindings: Array<{
    ruleId: string;
    filePath: string;
    line: number;
    explanation: string;
  }>;
  filesChanged: string[];
}

export interface RepairExecutionReport {
  schemaVersion: typeof REPAIR_SCHEMA_VERSION;
  tool: {
    name: 'nopretend';
    version: string;
    phase: 'phase-4-repair-execution';
  };
  targetPath: string;
  timestamp: string;
  repairId: string;
  approvalStatus: ApprovalStatus;
  isolationKind?: 'git-worktree' | 'disposable-copy';
  isolatedPath?: string;
  gitState?: GitWorkspaceState;
  applied: boolean;
  rolledBack: boolean;
  error?: string;
  verification?: RepairVerificationComparison;
  limitations: string[];
}
