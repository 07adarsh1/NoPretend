import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  FindingSchema,
  RealityAuditEngine,
  formatJsonReport,
  formatMarkdownReport,
  formatTerminalReport
} from '../../src/index.js';

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(import.meta.dirname, '../..');
const SUSPICIOUS_FIXTURE = path.join(ROOT_DIR, 'fixtures/suspicious-app');
const LEGITIMATE_FIXTURE = path.join(ROOT_DIR, 'fixtures/legitimate-app');

interface ExpectedEntry {
  ruleId: string;
  classification: string;
  filePath: string;
  line: number;
}

describe('Integration: RealityAuditEngine & Demo Fixtures', () => {
  it('detects all expected suspicious patterns in fixtures/suspicious-app with accurate locations', async () => {
    const engine = new RealityAuditEngine();
    const result = await engine.scan({ targetPath: SUSPICIOUS_FIXTURE });

    expect(result.errors).toHaveLength(0);
    expect(result.summary.totalFindings).toBeGreaterThanOrEqual(12);

    // Every finding must satisfy the strict Zod schema
    for (const finding of result.findings) {
      const parsed = FindingSchema.safeParse(finding);
      expect(parsed.success).toBe(true);
    }

    const expectedRaw = await fs.readFile(
      path.join(SUSPICIOUS_FIXTURE, 'expected-findings.json'),
      'utf8'
    );
    const { expectedFindings } = JSON.parse(expectedRaw) as {
      expectedFindings: ExpectedEntry[];
    };

    for (const exp of expectedFindings) {
      const match = result.findings.find(
        (f) =>
          f.ruleId === exp.ruleId &&
          f.classification === exp.classification &&
          f.filePath === exp.filePath &&
          f.line === exp.line
      );
      expect(match, `Expected finding missing: ${JSON.stringify(exp)}`).toBeDefined();
    }
  });

  it('produces zero false-positive findings on fixtures/legitimate-app', async () => {
    const engine = new RealityAuditEngine();
    const result = await engine.scan({ targetPath: LEGITIMATE_FIXTURE });

    const expectedRaw = await fs.readFile(
      path.join(LEGITIMATE_FIXTURE, 'expected-findings.json'),
      'utf8'
    );
    const { expectedFindings } = JSON.parse(expectedRaw) as {
      expectedFindings: ExpectedEntry[];
    };

    expect(result.errors).toHaveLength(0);
    expect(result.summary.testFilesIgnored).toBeGreaterThanOrEqual(2);
    expect(result.summary.demoFilesIgnored).toBeGreaterThanOrEqual(1);
    expect(result.findings).toHaveLength(expectedFindings.length);
  });

  it('respects severity filtering and produces structured Markdown, JSON, and Terminal reports', async () => {
    const engine = new RealityAuditEngine();
    const highOnly = await engine.scan({
      targetPath: SUSPICIOUS_FIXTURE,
      minSeverity: 'high'
    });

    expect(highOnly.findings.every((f) => f.severity === 'high' || f.severity === 'critical')).toBe(
      true
    );

    const md = formatMarkdownReport(highOnly);
    expect(md).toContain('## 1. Executive Summary');
    expect(md).toContain('## 2. Findings by Classification');
    expect(md).toContain('Static Analysis & False-Positive Limitations');
    expect(md).toContain('**Severity Rationale:**');
    expect(md).toContain('**Confidence Rationale:**');
    expect(md).toContain('**Detection Explanation:**');
    expect(md).toContain('**Why This Matters:**');
    expect(md).toContain('**Recommended Next Investigation:**');
    expect(md).toContain('**Source Evidence:**');
    // Must not invent arbitrary overall trust scores
    expect(md).not.toMatch(/trust score/i);

    const jsonText = formatJsonReport(highOnly);
    const parsedJson = JSON.parse(jsonText) as { findings: unknown[]; summary: { totalFindings: number } };
    expect(parsedJson.summary.totalFindings).toBe(highOnly.findings.length);

    const terminal = formatTerminalReport(highOnly, { useColor: false });
    expect(terminal).toContain('NoPretend Reality Audit');
    expect(terminal).toContain('By classification:');
  });

  it('handles non-existent target directories and malformed config files gracefully', async () => {
    const engine = new RealityAuditEngine();
    const missingResult = await engine.scan({
      targetPath: path.join(ROOT_DIR, 'fixtures/does-not-exist-xyz')
    });
    expect(missingResult.errors.some((e) => e.code === 'TARGET_INACCESSIBLE')).toBe(true);

    // Test malformed config in a temp directory
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-test-'));
    try {
      await fs.writeFile(path.join(tempDir, 'nopretend.config.json'), '{ invalid json', 'utf8');
      await fs.writeFile(path.join(tempDir, 'App.tsx'), 'export const App = () => <div />;', 'utf8');

      const result = await engine.scan({ targetPath: tempDir });
      expect(result.warnings.length).toBeGreaterThan(0);
      expect(result.summary.filesScanned).toBe(1);
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('executes built CLI for json and markdown output flags without touching target app', async () => {
    const cliEntry = path.join(ROOT_DIR, 'dist/cli/index.js');
    const tempOut = await fs.mkdtemp(path.join(os.tmpdir(), 'nopretend-cli-'));

    try {
      const mdPath = path.join(tempOut, 'audit.md');
      const { stdout: jsonStdout } = await execFileAsync(process.execPath, [
        cliEntry,
        'scan',
        SUSPICIOUS_FIXTURE,
        '--format',
        'json',
        '--severity',
        'high'
      ]);

      const parsed = JSON.parse(jsonStdout) as { summary: { totalFindings: number } };
      expect(parsed.summary.totalFindings).toBeGreaterThanOrEqual(12);

      await execFileAsync(process.execPath, [
        cliEntry,
        'scan',
        SUSPICIOUS_FIXTURE,
        '--output',
        mdPath
      ]);

      const mdContents = await fs.readFile(mdPath, 'utf8');
      expect(mdContents).toContain('# NoPretend Reality Audit Report');
    } finally {
      await fs.rm(tempOut, { recursive: true, force: true });
    }
  });
});
