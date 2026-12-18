import fs from 'node:fs/promises';
import path from 'node:path';
import { FeatureRealityEngine } from '../graph/engine.js';
import { TOOL_VERSION } from '../scanner/engine.js';
import type { RuntimeVerifyOptions } from '../types/runtime.js';
import {
  createIsolatedWorkspace,
  diffDirectorySnapshots,
  snapshotDirectoryHashes
} from './change-monitor.js';
import type { RepairApprovalManager } from './repair-approval.js';
import {
  REPAIR_SCHEMA_VERSION,
  type IsolatedWorkspaceHandle,
  type RepairExecutionReport,
  type RepairFileEdit,
  type RepairProposal
} from './repair-schema.js';
import { RepairVerifier } from './repair-verifier.js';

export interface ExecuteRepairOptions {
  targetPath: string;
  proposal: RepairProposal;
  approvalManager: RepairApprovalManager;
  edits?: RepairFileEdit[];
  applyCustomEdits?: (isolatedRoot: string, proposal: RepairProposal) => Promise<void>;
  allowDirtyDisposableCopy?: boolean;
  keepIsolatedWorkspace?: boolean;
  runtimeVerifyOptions?: Omit<RuntimeVerifyOptions, 'targetPath'>;
  testVerifier?: (isolatedPath: string) => Promise<boolean>;
}

export class RepairExecutor {
  private readonly featureEngine: FeatureRealityEngine;
  private readonly verifier: RepairVerifier;

  constructor(featureEngine?: FeatureRealityEngine, verifier?: RepairVerifier) {
    this.featureEngine = featureEngine ?? new FeatureRealityEngine();
    this.verifier = verifier ?? new RepairVerifier(this.featureEngine);
  }

  async execute(options: ExecuteRepairOptions): Promise<RepairExecutionReport> {
    const resolvedTarget = path.resolve(options.targetPath);
    const { proposal, approvalManager } = options;

    await approvalManager.load();
    const authCheck = approvalManager.validateExecutionAuthorization(proposal);

    if (!authCheck.authorized) {
      return {
        schemaVersion: REPAIR_SCHEMA_VERSION,
        tool: {
          name: 'nopretend',
          version: TOOL_VERSION,
          phase: 'phase-4-repair-execution'
        },
        targetPath: resolvedTarget,
        timestamp: new Date().toISOString(),
        repairId: proposal.repairId,
        approvalStatus: authCheck.status,
        applied: false,
        rolledBack: false,
        error: authCheck.reason,
        limitations: [
          'No files were modified because explicit developer approval (and any required sensitive-domain confirmations) was not present.'
        ]
      };
    }

    if (
      (!options.edits || options.edits.length === 0) &&
      !options.applyCustomEdits
    ) {
      return {
        schemaVersion: REPAIR_SCHEMA_VERSION,
        tool: {
          name: 'nopretend',
          version: TOOL_VERSION,
          phase: 'phase-4-repair-execution'
        },
        targetPath: resolvedTarget,
        timestamp: new Date().toISOString(),
        repairId: proposal.repairId,
        approvalStatus: authCheck.status,
        applied: false,
        rolledBack: false,
        error:
          'No repair edits or patch file provided. NoPretend applies only explicitly supplied, approved edits inside an isolated workspace.',
        limitations: ['Original repository remained untouched.']
      };
    }

    // Snapshot baseline static/graph state before isolation
    const beforeMap = await this.featureEngine.analyze({ targetPath: resolvedTarget });

    let workspace: IsolatedWorkspaceHandle | undefined;
    let rolledBack = false;

    try {
      workspace = await createIsolatedWorkspace(resolvedTarget, proposal.repairId, {
        allowDirtyDisposableCopy: options.allowDirtyDisposableCopy
      });

      const beforeHashes = await snapshotDirectoryHashes(workspace.isolatedPath);

      if (options.edits && options.edits.length > 0) {
        await applyFileEditsSafely(workspace.isolatedPath, options.edits);
      }
      if (options.applyCustomEdits) {
        await options.applyCustomEdits(workspace.isolatedPath, proposal);
      }

      const afterHashes = await snapshotDirectoryHashes(workspace.isolatedPath);
      const filesChanged = diffDirectorySnapshots(beforeHashes, afterHashes);

      const verification = await this.verifier.verifyRepair({
        proposal,
        beforeMap,
        isolatedPath: workspace.isolatedPath,
        filesChanged,
        runtimeVerifyOptions: options.runtimeVerifyOptions,
        testVerifier: options.testVerifier
      });

      return {
        schemaVersion: REPAIR_SCHEMA_VERSION,
        tool: {
          name: 'nopretend',
          version: TOOL_VERSION,
          phase: 'phase-4-repair-execution'
        },
        targetPath: resolvedTarget,
        timestamp: new Date().toISOString(),
        repairId: proposal.repairId,
        approvalStatus: 'APPROVED',
        isolationKind: workspace.isolationKind,
        isolatedPath: workspace.isolatedPath,
        gitState: workspace.gitState,
        applied: true,
        rolledBack: false,
        verification,
        limitations: [
          'Changes were applied inside an isolated workspace only; original developer files and branch were preserved.',
          'Review the verification comparison and diff before promoting changes into your main working tree.'
        ]
      };
    } catch (err) {
      if (workspace) {
        await workspace.cleanup();
        rolledBack = true;
      }
      return {
        schemaVersion: REPAIR_SCHEMA_VERSION,
        tool: {
          name: 'nopretend',
          version: TOOL_VERSION,
          phase: 'phase-4-repair-execution'
        },
        targetPath: resolvedTarget,
        timestamp: new Date().toISOString(),
        repairId: proposal.repairId,
        approvalStatus: authCheck.status,
        gitState: workspace?.gitState,
        applied: false,
        rolledBack,
        error: `Repair execution failed and was rolled back safely: ${(err as Error).message}`,
        limitations: ['Original repository remained untouched.']
      };
    } finally {
      if (workspace && !options.keepIsolatedWorkspace && !rolledBack) {
        await workspace.cleanup();
      }
    }
  }
}

async function applyFileEditsSafely(
  isolatedRoot: string,
  edits: RepairFileEdit[]
): Promise<void> {
  const resolvedRoot = path.resolve(isolatedRoot);

  for (const edit of edits) {
    if (path.isAbsolute(edit.filePath)) {
      throw new Error(`Unsafe absolute edit path rejected: "${edit.filePath}".`);
    }
    const dest = path.resolve(resolvedRoot, edit.filePath);
    const rel = path.relative(resolvedRoot, dest);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Path traversal edit rejected: "${edit.filePath}".`);
    }
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, edit.content, 'utf8');
  }
}
