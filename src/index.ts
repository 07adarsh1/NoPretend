export { DEFAULT_SCAN_CONFIG, SEVERITY_RANK } from './config/defaults.js';
export { loadScanConfig } from './config/loader.js';
export {
  ClientOnlyStateDetector,
  createDefaultDetectors,
  HardcodedDataDetector,
  MockDataDetector,
  PlaceholderActionDetector,
  SimulatedSuccessDetector
} from './detectors/index.js';
export { formatJsonReport } from './reporters/json-reporter.js';
export { formatMarkdownReport } from './reporters/markdown-reporter.js';
export { formatTerminalReport } from './reporters/terminal-reporter.js';
export { filterAndDeduplicateFindings } from './scanner/deduplicator.js';
export { RealityAuditEngine, TOOL_VERSION } from './scanner/engine.js';
export { discoverAndLoadFiles, classifyFileRole } from './scanner/file-discovery.js';
export { buildProjectIndex } from './scanner/project-index.js';
export * from './types/index.js';
export * from './types/feature-map.js';
export * from './types/runtime.js';
export * from './repair/repair-schema.js';
export { FeatureRealityEngine } from './graph/engine.js';
export { DoctorEngine } from './doctor/doctor-engine.js';
export type {
  DoctorFeatureEntry,
  DoctorOptions,
  DoctorReport,
  DoctorScenarioStatus
} from './doctor/doctor-engine.js';
export { formatDoctorMarkdown, formatDoctorTerminal } from './reporters/doctor-reporter.js';
export { RuntimeRealityEngine } from './runtime/runtime-engine.js';
export { RepairPlanner } from './repair/repair-planner.js';
export { RepairApprovalManager } from './repair/repair-approval.js';
export { RepairExecutor } from './repair/repair-executor.js';
export { RepairVerifier } from './repair/repair-verifier.js';
export {
  createIsolatedWorkspace,
  diffDirectorySnapshots,
  inspectGitWorkspace,
  snapshotDirectoryHashes
} from './repair/change-monitor.js';
export { analyzeFeatureRootCause } from './repair/root-cause-analyzer.js';
export { planRuntimeScenarios } from './runtime/scenario-planner.js';
export { runEnvironmentPreflight } from './runtime/environment-preflight.js';
export { redactSecretsDeep, redactSensitiveString } from './runtime/evidence-collector.js';
export { formatRealityMapMarkdown } from './reporters/reality-map-markdown-reporter.js';
export { formatRealityMapTerminal } from './reporters/reality-map-terminal-reporter.js';
export { formatGraphJsonReport } from './reporters/graph-json-reporter.js';
export { formatRuntimeMarkdownReport } from './reporters/runtime-markdown-reporter.js';
export { formatRuntimeTerminalReport } from './reporters/runtime-terminal-reporter.js';
export {
  formatRepairExecutionMarkdown,
  formatRepairPlanMarkdown
} from './reporters/repair-markdown-reporter.js';
export {
  formatRepairExecutionTerminal,
  formatRepairPlanTerminal
} from './reporters/repair-terminal-reporter.js';
