import { z } from 'zod';
import { ConfidenceSchema, FindingSchema } from './index.js';

export const GRAPH_SCHEMA_VERSION = '1.0.0' as const;

export const FeatureNodeTypeSchema = z.enum([
  'PAGE',
  'COMPONENT',
  'FORM',
  'HANDLER',
  'API_CLIENT',
  'API_ROUTE',
  'SERVICE',
  'DATABASE_MODEL',
  'DATABASE_OPERATION',
  'EXTERNAL_INTEGRATION',
  'DATA_SOURCE'
]);
export type FeatureNodeType = z.infer<typeof FeatureNodeTypeSchema>;

export const FeatureRelationshipTypeSchema = z.enum([
  'RENDERS',
  'TRIGGERS',
  'CALLS',
  'SENDS_TO',
  'VALIDATES_WITH',
  'TRANSFORMS',
  'READS_FROM',
  'WRITES_TO',
  'RETURNS_TO'
]);
export type FeatureRelationshipType = z.infer<typeof FeatureRelationshipTypeSchema>;

export const ResolutionStatusSchema = z.enum([
  'CONFIRMED_STATIC',
  'INFERRED_STATIC',
  'MISSING_EVIDENCE',
  'RUNTIME_UNVERIFIED'
]);
export type ResolutionStatus = z.infer<typeof ResolutionStatusSchema>;

export const SourceLocationSchema = z.object({
  filePath: z.string().min(1),
  line: z.number().int().positive(),
  column: z.number().int().positive().optional(),
  snippet: z.string().optional()
});
export type SourceLocation = z.infer<typeof SourceLocationSchema>;

export const FeatureNodeSchema = z.object({
  id: z.string().min(1),
  type: FeatureNodeTypeSchema,
  filePath: z.string().min(1),
  symbolName: z.string().min(1),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  metadata: z.record(z.string(), z.unknown())
});
export type FeatureNode = z.infer<typeof FeatureNodeSchema>;

export const FeatureEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  relationship: FeatureRelationshipTypeSchema,
  evidenceLocation: SourceLocationSchema,
  confidence: ConfidenceSchema,
  resolutionStatus: ResolutionStatusSchema,
  explanation: z.string().optional()
});
export type FeatureEdge = z.infer<typeof FeatureEdgeSchema>;

export const MissingEvidenceItemSchema = z.object({
  nodeId: z.string().min(1),
  nodeLabel: z.string().min(1),
  expectedRelationship: FeatureRelationshipTypeSchema,
  expectedTargetType: FeatureNodeTypeSchema,
  reason: z.string().min(1),
  location: SourceLocationSchema
});
export type MissingEvidenceItem = z.infer<typeof MissingEvidenceItemSchema>;

export const GraphTraversalLimitsSchema = z.object({
  maxFiles: z.number().int().positive().default(1000),
  maxNodes: z.number().int().positive().default(2000),
  maxEdges: z.number().int().positive().default(5000),
  maxDepth: z.number().int().positive().default(12)
});
export type GraphTraversalLimits = z.infer<typeof GraphTraversalLimitsSchema>;

export const FeatureGraphIRSchema = z.object({
  schemaVersion: z.literal(GRAPH_SCHEMA_VERSION),
  nodes: z.array(FeatureNodeSchema),
  edges: z.array(FeatureEdgeSchema),
  limits: GraphTraversalLimitsSchema,
  truncated: z.boolean(),
  truncationReasons: z.array(z.string()),
  stats: z.object({
    nodeCount: z.number().int().nonnegative(),
    edgeCount: z.number().int().nonnegative(),
    byNodeType: z.record(z.string(), z.number().int().nonnegative()),
    byRelationship: z.record(z.string(), z.number().int().nonnegative()),
    byResolutionStatus: z.record(z.string(), z.number().int().nonnegative())
  })
});
export type FeatureGraphIR = z.infer<typeof FeatureGraphIRSchema>;

export const FeatureRealityEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  entryPointNodeIds: z.array(z.string()),
  nodeIds: z.array(z.string()),
  edgeIds: z.array(z.string()),
  relatedPages: z.array(FeatureNodeSchema),
  relatedComponents: z.array(FeatureNodeSchema),
  forms: z.array(FeatureNodeSchema),
  handlers: z.array(FeatureNodeSchema),
  apiClients: z.array(FeatureNodeSchema),
  apiRoutes: z.array(FeatureNodeSchema),
  services: z.array(FeatureNodeSchema),
  databaseModels: z.array(FeatureNodeSchema),
  databaseOperations: z.array(FeatureNodeSchema),
  externalIntegrations: z.array(FeatureNodeSchema),
  dataSources: z.array(FeatureNodeSchema),
  findings: z.array(FindingSchema),
  confirmedRelationships: z.array(FeatureEdgeSchema),
  inferredRelationships: z.array(FeatureEdgeSchema),
  runtimeUnverifiedRelationships: z.array(FeatureEdgeSchema),
  missingEvidence: z.array(MissingEvidenceItemSchema),
  runtimeVerificationRequirements: z.array(z.string()),
  chainSummary: z.array(z.string())
});
export type FeatureRealityEntry = z.infer<typeof FeatureRealityEntrySchema>;

export const FeatureRealityMapResultSchema = z.object({
  schemaVersion: z.literal(GRAPH_SCHEMA_VERSION),
  tool: z.object({
    name: z.literal('nopretend'),
    version: z.string().min(1),
    phase: z.literal('phase-2-feature-reality-map')
  }),
  targetPath: z.string().min(1),
  timestamp: z.string().min(1),
  graph: FeatureGraphIRSchema,
  features: z.array(FeatureRealityEntrySchema),
  unassignedFindings: z.array(FindingSchema),
  summary: z.object({
    totalFeatures: z.number().int().nonnegative(),
    totalNodes: z.number().int().nonnegative(),
    totalEdges: z.number().int().nonnegative(),
    totalFindings: z.number().int().nonnegative(),
    confirmedEdges: z.number().int().nonnegative(),
    inferredEdges: z.number().int().nonnegative(),
    missingEvidenceCount: z.number().int().nonnegative(),
    runtimeUnverifiedEdges: z.number().int().nonnegative(),
    durationMs: z.number().nonnegative()
  }),
  limitations: z.array(z.string()),
  errors: z.array(
    z.object({
      filePath: z.string().optional(),
      message: z.string(),
      code: z.string()
    })
  ),
  warnings: z.array(z.string())
});
export type FeatureRealityMapResult = z.infer<typeof FeatureRealityMapResultSchema>;

export interface FeatureMapOptions {
  targetPath: string;
  limits?: Partial<GraphTraversalLimits>;
  exclude?: string[];
  disabledRules?: string[];
  configPath?: string;
}
