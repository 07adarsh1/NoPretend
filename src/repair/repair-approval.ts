import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  ApprovalRecord,
  ApprovalStatus,
  RepairPlanBundle,
  RepairProposal,
  SensitiveDomainFlag
} from './repair-schema.js';

export interface ApprovalValidationResult {
  authorized: boolean;
  status: ApprovalStatus;
  missingSensitiveConfirmations: SensitiveDomainFlag[];
  reason: string;
}

export class RepairApprovalManager {
  private readonly storePath: string;
  private records = new Map<string, ApprovalRecord>();

  constructor(artifactsDir = path.join(process.cwd(), 'artifacts', 'repair')) {
    this.storePath = path.join(path.resolve(artifactsDir), 'approvals.json');
  }

  async load(): Promise<void> {
    try {
      const raw = await fs.readFile(this.storePath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, ApprovalRecord>;
      this.records = new Map(Object.entries(parsed));
    } catch {
      this.records = new Map();
    }
  }

  async save(): Promise<void> {
    await fs.mkdir(path.dirname(this.storePath), { recursive: true });
    const obj = Object.fromEntries(this.records.entries());
    await fs.writeFile(this.storePath, JSON.stringify(obj, null, 2), 'utf8');
  }

  getRecord(repairId: string): ApprovalRecord {
    return (
      this.records.get(repairId) ?? {
        repairId,
        status: 'PLAN_ONLY',
        confirmedSensitiveDomains: []
      }
    );
  }

  async requestApproval(repairId: string, reason?: string): Promise<ApprovalRecord> {
    await this.load();
    const record: ApprovalRecord = {
      repairId,
      status: 'APPROVAL_REQUIRED',
      confirmedSensitiveDomains: [],
      reason: reason ?? 'Awaiting explicit developer review and approval.'
    };
    this.records.set(repairId, record);
    await this.save();
    return record;
  }

  async approve(
    repairId: string,
    options?: {
      approvedBy?: string;
      confirmedSensitiveDomains?: SensitiveDomainFlag[];
      reason?: string;
    }
  ): Promise<ApprovalRecord> {
    await this.load();
    const existing = this.getRecord(repairId);
    if (existing.status === 'REJECTED' || existing.status === 'CANCELLED') {
      throw new Error(
        `Cannot approve repair "${repairId}" while status is ${existing.status}. Create a new plan or explicitly re-request approval first.`
      );
    }

    const record: ApprovalRecord = {
      repairId,
      status: 'APPROVED',
      approvedBy: options?.approvedBy ?? 'developer',
      approvedAt: new Date().toISOString(),
      confirmedSensitiveDomains: [
        ...new Set([
          ...existing.confirmedSensitiveDomains,
          ...(options?.confirmedSensitiveDomains ?? [])
        ])
      ],
      reason: options?.reason ?? 'Explicitly approved by developer.'
    };
    this.records.set(repairId, record);
    await this.save();
    return record;
  }

  async reject(repairId: string, reason?: string): Promise<ApprovalRecord> {
    await this.load();
    const record: ApprovalRecord = {
      repairId,
      status: 'REJECTED',
      confirmedSensitiveDomains: [],
      reason: reason ?? 'Rejected by developer.'
    };
    this.records.set(repairId, record);
    await this.save();
    return record;
  }

  async cancel(repairId: string, reason?: string): Promise<ApprovalRecord> {
    await this.load();
    const record: ApprovalRecord = {
      repairId,
      status: 'CANCELLED',
      confirmedSensitiveDomains: [],
      reason: reason ?? 'Cancelled by developer.'
    };
    this.records.set(repairId, record);
    await this.save();
    return record;
  }

  validateExecutionAuthorization(proposal: RepairProposal): ApprovalValidationResult {
    const record = this.getRecord(proposal.repairId);

    if (record.status !== 'APPROVED') {
      const nextStatus: ApprovalStatus =
        record.status === 'PLAN_ONLY' ? 'APPROVAL_REQUIRED' : record.status;
      return {
        authorized: false,
        status: nextStatus,
        missingSensitiveConfirmations: proposal.sensitiveDomains,
        reason: `Repair "${proposal.repairId}" is not approved (current status: ${record.status}). Explicit approval is required before modifying code.`
      };
    }

    const confirmedSet = new Set(record.confirmedSensitiveDomains);
    const missingSensitiveConfirmations = proposal.sensitiveDomains.filter(
      (d) => !confirmedSet.has(d)
    );

    if (missingSensitiveConfirmations.length > 0) {
      return {
        authorized: false,
        status: 'APPROVAL_REQUIRED',
        missingSensitiveConfirmations,
        reason: `Repair "${proposal.repairId}" touches sensitive domain(s) (${missingSensitiveConfirmations.join(', ')}) requiring additional explicit confirmation.`
      };
    }

    return {
      authorized: true,
      status: 'APPROVED',
      missingSensitiveConfirmations: [],
      reason: 'Approved with all required domain confirmations.'
    };
  }

  syncBundleWithApprovals(bundle: RepairPlanBundle): RepairPlanBundle {
    const byStatus: Record<ApprovalStatus, number> = {
      PLAN_ONLY: 0,
      APPROVAL_REQUIRED: 0,
      APPROVED: 0,
      REJECTED: 0,
      CANCELLED: 0
    };

    const proposals = bundle.proposals.map((p) => {
      const rec = this.getRecord(p.repairId);
      byStatus[rec.status] += 1;
      return { ...p, approvalStatus: rec.status };
    });

    return {
      ...bundle,
      proposals,
      summary: {
        ...bundle.summary,
        byApprovalStatus: byStatus
      }
    };
  }
}
