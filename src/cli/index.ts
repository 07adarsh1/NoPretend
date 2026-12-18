#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { Command } from 'commander';
import { SEVERITY_RANK } from '../config/defaults.js';
import { DoctorEngine } from '../doctor/doctor-engine.js';
import { FeatureRealityEngine } from '../graph/engine.js';
import { formatDoctorMarkdown, formatDoctorTerminal } from '../reporters/doctor-reporter.js';
import { formatGraphJsonReport } from '../reporters/graph-json-reporter.js';
import { formatJsonReport } from '../reporters/json-reporter.js';
import { formatMarkdownReport } from '../reporters/markdown-reporter.js';
import {
  formatRealityMapMarkdown,
  formatSingleFeatureMarkdown
} from '../reporters/reality-map-markdown-reporter.js';
import {
  formatFeatureTerminalBlock,
  formatRealityMapTerminal
} from '../reporters/reality-map-terminal-reporter.js';
import {
  formatRepairExecutionMarkdown,
  formatRepairPlanMarkdown
} from '../reporters/repair-markdown-reporter.js';
import {
  formatRepairExecutionTerminal,
  formatRepairPlanTerminal
} from '../reporters/repair-terminal-reporter.js';
import { formatRuntimeMarkdownReport } from '../reporters/runtime-markdown-reporter.js';
import { formatRuntimeTerminalReport } from '../reporters/runtime-terminal-reporter.js';
import { formatTerminalReport } from '../reporters/terminal-reporter.js';
import { RepairApprovalManager } from '../repair/repair-approval.js';
import { RepairExecutor } from '../repair/repair-executor.js';
import { RepairPlanner } from '../repair/repair-planner.js';
import {
  SensitiveDomainFlagSchema,
  type RepairExecutionReport,
  type RepairFileEdit,
  type RepairPlanBundle,
  type SensitiveDomainFlag
} from '../repair/repair-schema.js';
import { RuntimeRealityEngine } from '../runtime/runtime-engine.js';
import { RealityAuditEngine, TOOL_VERSION } from '../scanner/engine.js';
import type { FeatureRealityEntry } from '../types/feature-map.js';
import { SeveritySchema, type Severity } from '../types/index.js';
import type { RuntimeReport } from '../types/runtime.js';

interface CliScanOptions {
  format?: 'all' | 'terminal' | 'markdown' | 'json';
  output?: string;
  jsonOutput?: string;
  severity?: string;
  exclude?: string[];
  disable?: string[];
  config?: string;
  write: boolean;
  failOn?: string;
}

interface CliMapOptions {
  format?: 'all' | 'terminal' | 'markdown' | 'json';
  output?: string;
  jsonOutput?: string;
  exclude?: string[];
  disable?: string[];
  config?: string;
  write: boolean;
  maxFiles?: string;
  maxNodes?: string;
  maxEdges?: string;
  maxDepth?: string;
}

interface CliExplainOptions {
  feature: string;
  format?: 'terminal' | 'markdown' | 'json';
  config?: string;
}

interface CliGraphOptions {
  format?: 'json';
  output?: string;
  config?: string;
  maxFiles?: string;
  maxNodes?: string;
  maxEdges?: string;
  maxDepth?: string;
}

interface CliReportOptions {
  mode: 'reality-map' | 'audit';
  format?: 'all' | 'terminal' | 'markdown' | 'json';
  output?: string;
  config?: string;
  write: boolean;
}

const program = new Command();

program
  .name('nopretend')
  .description(
    'Local-first reality audit engine & feature reality mapper: find out what is real in your AI-built application.'
  )
  .version(TOOL_VERSION);

program
  .command('scan')
  .description(
    'Scan a React, Next.js, or TypeScript project for mocked, hardcoded, placeholder, or client-only behavior'
  )
  .argument('<target>', 'Path to the project directory to scan')
  .option('-f, --format <format>', 'Output format: all, terminal, markdown, json')
  .option(
    '-o, --output <path>',
    'Write report to file (Markdown by default, or JSON if --format json or *.json)'
  )
  .option('--json-output <path>', 'Write machine-readable JSON report to file')
  .option('-s, --severity <level>', 'Minimum severity threshold: low, medium, high, critical')
  .option('-e, --exclude <patterns...>', 'Additional glob patterns to exclude')
  .option('-d, --disable <rules...>', 'Rule IDs to disable (e.g. NP-ACT-006)')
  .option('-c, --config <path>', 'Path to nopretend.config.json')
  .option('--no-write', 'Do not write report files to disk in default "all" mode')
  .option('--fail-on <level>', 'Exit with code 1 if any finding meets or exceeds severity level')
  .action(async (target: string, opts: CliScanOptions) => {
    try {
      const inferredFormat =
        opts.format ??
        (opts.output && path.extname(opts.output).toLowerCase() === '.json' ? 'json' : 'all');
      const format = validateFormat(inferredFormat);
      const minSeverity = opts.severity ? parseSeverity(opts.severity, '--severity') : undefined;
      const failOnSeverity = opts.failOn ? parseSeverity(opts.failOn, '--fail-on') : undefined;

      const engine = new RealityAuditEngine();
      const result = await engine.scan({
        targetPath: target,
        minSeverity,
        exclude: opts.exclude,
        disabledRules: opts.disable,
        configPath: opts.config
      });

      const fatalTargetError = result.errors.find(
        (e) => e.code === 'TARGET_INACCESSIBLE' || e.code === 'TARGET_NOT_DIRECTORY'
      );
      if (fatalTargetError) {
        console.error(`Error: ${fatalTargetError.message}`);
        process.exitCode = 1;
        return;
      }

      const writtenReports: string[] = [];

      if (format === 'json') {
        const jsonContent = formatJsonReport(result);
        const dest = opts.output ?? opts.jsonOutput;
        if (dest) {
          await writeReportFile(dest, jsonContent);
          console.log(`JSON report written to ${path.resolve(dest)}`);
        } else {
          console.log(jsonContent);
        }
      } else if (format === 'markdown') {
        const mdContent = formatMarkdownReport(result);
        if (opts.output) {
          await writeReportFile(opts.output, mdContent);
          console.log(`Markdown report written to ${path.resolve(opts.output)}`);
        } else {
          console.log(mdContent);
        }
      } else if (format === 'terminal') {
        console.log(formatTerminalReport(result));
      } else {
        if (opts.write) {
          const mdDest = opts.output ?? path.join(process.cwd(), 'nopretend-report.md');
          await writeReportFile(mdDest, formatMarkdownReport(result));
          writtenReports.push(path.resolve(mdDest));

          if (!opts.output || opts.jsonOutput) {
            const jsonDest = opts.jsonOutput ?? path.join(process.cwd(), 'nopretend-report.json');
            await writeReportFile(jsonDest, formatJsonReport(result));
            writtenReports.push(path.resolve(jsonDest));
          }
        }

        console.log(formatTerminalReport(result, { writtenReports }));
      }

      if (failOnSeverity) {
        const threshold = SEVERITY_RANK[failOnSeverity];
        const triggered = result.findings.some((f) => SEVERITY_RANK[f.severity] >= threshold);
        if (triggered) {
          process.exitCode = 1;
        }
      }
    } catch (err) {
      console.error(`NoPretend failed: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('map')
  .description('Discover application features and construct a Feature Reality Map')
  .argument('[target]', 'Path to the project directory to map', '.')
  .option('-f, --format <format>', 'Output format: all, terminal, markdown, json')
  .option('-o, --output <path>', 'Write reality map report to file')
  .option('--json-output <path>', 'Write machine-readable Feature Reality Map JSON to file')
  .option('-e, --exclude <patterns...>', 'Additional glob patterns to exclude')
  .option('-d, --disable <rules...>', 'Rule IDs to disable')
  .option('-c, --config <path>', 'Path to nopretend.config.json')
  .option('--max-files <n>', 'Maximum source files to traverse')
  .option('--max-nodes <n>', 'Maximum graph nodes to extract')
  .option('--max-edges <n>', 'Maximum graph edges to map')
  .option('--max-depth <n>', 'Maximum traversal depth for feature grouping')
  .option('--no-write', 'Do not write report files to disk in default "all" mode')
  .action(async (target: string, opts: CliMapOptions) => {
    try {
      const inferredFormat =
        opts.format ??
        (opts.output && path.extname(opts.output).toLowerCase() === '.json' ? 'json' : 'all');
      const format = validateFormat(inferredFormat);
      const engine = new FeatureRealityEngine();
      const result = await engine.analyze({
        targetPath: target,
        exclude: opts.exclude,
        disabledRules: opts.disable,
        configPath: opts.config,
        limits: parseLimits(opts)
      });

      const fatalTargetError = result.errors.find(
        (e) => e.code === 'TARGET_INACCESSIBLE' || e.code === 'TARGET_NOT_DIRECTORY'
      );
      if (fatalTargetError) {
        console.error(`Error: ${fatalTargetError.message}`);
        process.exitCode = 1;
        return;
      }

      const writtenReports: string[] = [];

      if (format === 'json') {
        const jsonContent = formatGraphJsonReport(result);
        const dest = opts.output ?? opts.jsonOutput;
        if (dest) {
          await writeReportFile(dest, jsonContent);
          console.log(`Feature Reality Map JSON written to ${path.resolve(dest)}`);
        } else {
          console.log(jsonContent);
        }
      } else if (format === 'markdown') {
        const mdContent = formatRealityMapMarkdown(result);
        if (opts.output) {
          await writeReportFile(opts.output, mdContent);
          console.log(`Feature Reality Map Markdown written to ${path.resolve(opts.output)}`);
        } else {
          console.log(mdContent);
        }
      } else if (format === 'terminal') {
        console.log(formatRealityMapTerminal(result));
      } else {
        if (opts.write) {
          const mdDest = opts.output ?? path.join(process.cwd(), 'nopretend-reality-map.md');
          await writeReportFile(mdDest, formatRealityMapMarkdown(result));
          writtenReports.push(path.resolve(mdDest));

          if (!opts.output || opts.jsonOutput) {
            const jsonDest =
              opts.jsonOutput ?? path.join(process.cwd(), 'nopretend-reality-map.json');
            await writeReportFile(jsonDest, formatGraphJsonReport(result));
            writtenReports.push(path.resolve(jsonDest));
          }
        }
        console.log(formatRealityMapTerminal(result, { writtenReports }));
      }
    } catch (err) {
      console.error(`NoPretend map failed: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('explain')
  .description('Explain the reconstructed static evidence and gaps for a discovered feature')
  .argument('[target]', 'Path to the project directory', '.')
  .requiredOption('--feature <name>', 'Feature name, slug, or keyword (e.g. "profile update")')
  .option('-f, --format <format>', 'Output format: terminal, markdown, json', 'terminal')
  .option('-c, --config <path>', 'Path to nopretend.config.json')
  .action(async (target: string, opts: CliExplainOptions) => {
    try {
      const engine = new FeatureRealityEngine();
      const result = await engine.analyze({
        targetPath: target,
        configPath: opts.config
      });

      const query = opts.feature.trim().toLowerCase();
      const matches = findMatchingFeatures(result.features, query);

      if (matches.length === 0) {
        console.error(
          `No feature matching "${opts.feature}" was found in ${result.targetPath}. Discovered features: ${result.features.map((f) => f.name).join(', ') || 'none'}`
        );
        process.exitCode = 1;
        return;
      }

      const fmt = (opts.format ?? 'terminal').toLowerCase();
      if (fmt === 'json') {
        console.log(JSON.stringify({ featureQuery: opts.feature, matches }, null, 2));
      } else if (fmt === 'markdown') {
        const blocks = matches.flatMap((m) => formatSingleFeatureMarkdown(m, result.graph.nodes));
        console.log(blocks.join('\n'));
      } else {
        for (const m of matches) {
          console.log(formatFeatureTerminalBlock(m).join('\n'));
          if (m.runtimeVerificationRequirements.length > 0) {
            console.log('  Runtime Verification Requirements:');
            for (const req of m.runtimeVerificationRequirements) {
              console.log(`    - ${req}`);
            }
            console.log('');
          }
        }
      }
    } catch (err) {
      console.error(`NoPretend explain failed: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('graph')
  .description('Output the versioned Feature Graph Intermediate Representation (IR)')
  .argument('[target]', 'Path to the project directory', '.')
  .option('-f, --format <format>', 'Output format (json)', 'json')
  .option('-o, --output <path>', 'Write graph JSON to file')
  .option('-c, --config <path>', 'Path to nopretend.config.json')
  .option('--max-files <n>', 'Maximum source files to traverse')
  .option('--max-nodes <n>', 'Maximum graph nodes to extract')
  .option('--max-edges <n>', 'Maximum graph edges to map')
  .option('--max-depth <n>', 'Maximum traversal depth')
  .action(async (target: string, opts: CliGraphOptions) => {
    try {
      if ((opts.format ?? 'json').toLowerCase() !== 'json') {
        throw new Error(`Unsupported graph format "${opts.format}". Only "json" is supported.`);
      }
      const engine = new FeatureRealityEngine();
      const result = await engine.analyze({
        targetPath: target,
        configPath: opts.config,
        limits: parseLimits(opts)
      });

      const jsonText = formatGraphJsonReport(result, true);
      if (opts.output) {
        await writeReportFile(opts.output, jsonText);
        console.log(`Graph JSON written to ${path.resolve(opts.output)}`);
      } else {
        console.log(jsonText);
      }
    } catch (err) {
      console.error(`NoPretend graph failed: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('report')
  .description('Generate an audit or feature reality-map report')
  .argument('[target]', 'Path to the project directory', '.')
  .option('-m, --mode <mode>', 'Report mode: reality-map or audit', 'reality-map')
  .option('-f, --format <format>', 'Output format: all, terminal, markdown, json', 'markdown')
  .option('-o, --output <path>', 'Write report to file')
  .option('-c, --config <path>', 'Path to nopretend.config.json')
  .option('--no-write', 'Do not write report files to disk in "all" mode')
  .action(async (target: string, opts: CliReportOptions) => {
    try {
      const mode = (opts.mode ?? 'reality-map').toLowerCase();
      if (mode !== 'reality-map' && mode !== 'audit') {
        throw new Error(`Invalid --mode "${opts.mode}". Expected "reality-map" or "audit".`);
      }

      const format = validateFormat(opts.format ?? 'markdown');

      if (mode === 'audit') {
        const engine = new RealityAuditEngine();
        const result = await engine.scan({ targetPath: target, configPath: opts.config });
        if (format === 'json') {
          const text = formatJsonReport(result);
          if (opts.output) {
            await writeReportFile(opts.output, text);
          } else {
            console.log(text);
          }
        } else if (format === 'terminal') {
          console.log(formatTerminalReport(result));
        } else {
          const md = formatMarkdownReport(result);
          if (opts.output) {
            await writeReportFile(opts.output, md);
          } else {
            console.log(md);
          }
        }
        return;
      }

      const engine = new FeatureRealityEngine();
      const result = await engine.analyze({ targetPath: target, configPath: opts.config });
      if (format === 'json') {
        const text = formatGraphJsonReport(result);
        if (opts.output) {
          await writeReportFile(opts.output, text);
        } else {
          console.log(text);
        }
      } else if (format === 'terminal') {
        console.log(formatRealityMapTerminal(result));
      } else {
        const md = formatRealityMapMarkdown(result);
        if (opts.output) {
          await writeReportFile(opts.output, md);
        } else {
          console.log(md);
        }
      }
    } catch (err) {
      console.error(`NoPretend report failed: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('verify')
  .description('Plan and optionally execute Playwright runtime verification scenarios')
  .argument('[target]', 'Path to the project directory', '.')
  .option('--feature <name>', 'Verify only features matching name or keyword')
  .option('--dry-run', 'Plan scenarios and run safety preflight without launching a browser', false)
  .option('--base-url <url>', 'Base URL of an already-running non-production application')
  .option('--allow-start', 'Explicitly authorize starting the local server command if needed', false)
  .option('--start-command <cmd>', 'Explicit local start command (requires --allow-start)')
  .option('--allow-destructive', 'Allow destructive test scenarios in non-production environments', false)
  .option('--allow-local', 'Explicitly authorize loopback/local network target access', false)
  .option('--allow-internal', 'Explicitly authorize private LAN network access', false)
  .option('--allow-intentional-mocks', 'Classify detected dev mocks as RUNTIME_UNVERIFIED instead of RUNTIME_FAIL', false)
  .option('--no-traces', 'Disable binary Playwright trace (.zip) collection')
  .option('--no-screenshots', 'Disable screenshot capture')
  .option('--artifacts-dir <dir>', 'Directory for runtime artifacts (default: ./artifacts/runtime)')
  .option('-f, --format <format>', 'Output format: all, terminal, markdown, json', 'terminal')
  .action(
    async (
      target: string,
      opts: {
        feature?: string;
        dryRun?: boolean;
        baseUrl?: string;
        allowStart?: boolean;
        startCommand?: string;
        allowDestructive?: boolean;
        allowLocal?: boolean;
        allowInternal?: boolean;
        allowIntentionalMocks?: boolean;
        traces?: boolean;
        screenshots?: boolean;
        artifactsDir?: string;
        format?: string;
      }
    ) => {
      try {
        const format = validateFormat(opts.format ?? 'terminal');
        const engine = new RuntimeRealityEngine();
        const { report, writtenReports } = await engine.verify({
          targetPath: target,
          featureFilter: opts.feature,
          dryRun: Boolean(opts.dryRun),
          baseUrl: opts.baseUrl,
          allowStart: Boolean(opts.allowStart),
          startCommand: opts.startCommand,
          allowDestructive: Boolean(opts.allowDestructive),
          allowLocalNetwork: Boolean(opts.allowLocal),
          allowInternalNetwork: Boolean(opts.allowInternal),
          allowIntentionalMocks: Boolean(opts.allowIntentionalMocks),
          collectTraces: opts.traces ?? true,
          collectScreenshots: opts.screenshots ?? true,
          artifactsDir: opts.artifactsDir
        });

        if (format === 'json') {
          console.log(JSON.stringify(report, null, 2));
        } else if (format === 'markdown') {
          console.log(formatRuntimeMarkdownReport(report));
        } else {
          console.log(formatRuntimeTerminalReport(report, { writtenReports }));
        }
      } catch (err) {
        console.error(`NoPretend verify failed: ${(err as Error).message}`);
        process.exitCode = 1;
      }
    }
  );

program
  .command('runtime-report')
  .description('Render the latest saved runtime verification report')
  .argument('[artifactsDir]', 'Runtime artifacts directory', './artifacts/runtime')
  .option('-f, --format <format>', 'Output format: terminal, markdown, json', 'markdown')
  .action(async (artifactsDir: string, opts: { format?: string }) => {
    try {
      const jsonPath = path.join(path.resolve(artifactsDir), 'report.json');
      const raw = await fs.readFile(jsonPath, 'utf8');
      const report = JSON.parse(raw) as RuntimeReport;
      const fmt = (opts.format ?? 'markdown').toLowerCase();

      if (fmt === 'json') {
        console.log(JSON.stringify(report, null, 2));
      } else if (fmt === 'terminal') {
        console.log(formatRuntimeTerminalReport(report));
      } else {
        console.log(formatRuntimeMarkdownReport(report));
      }
    } catch (err) {
      console.error(`NoPretend runtime-report failed: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('repair')
  .description('Plan or apply isolated, approval-gated repairs for discovered feature gaps')
  .argument('[target]', 'Path to the project directory', '.')
  .option('--plan', 'Generate repair plan without modifying code (default behavior)', false)
  .option('--feature <name>', 'Filter repair plan to features matching name or keyword')
  .option('--approve <repairId>', 'Explicitly approve a repair task by ID')
  .option('--reject <repairId>', 'Explicitly reject a repair task by ID')
  .option('--cancel <repairId>', 'Cancel a repair task by ID')
  .option(
    '--confirm-sensitive <domains...>',
    'Explicitly confirm sensitive repair domains (e.g. AUTH_MODIFICATION PAYMENT_INTEGRATION)'
  )
  .option('--apply <repairId>', 'Apply an approved repair inside an isolated workspace')
  .option('--patch <path>', 'JSON file containing [{ filePath, content }] edits for --apply')
  .option('--artifacts-dir <dir>', 'Repair artifacts directory (default: ./artifacts/repair)')
  .option('--runtime-report <path>', 'Optional Phase 3 runtime report JSON to corroborate root causes')
  .option('-f, --format <format>', 'Output format: terminal, markdown, json', 'terminal')
  .action(
    async (
      target: string,
      opts: {
        plan?: boolean;
        feature?: string;
        approve?: string;
        reject?: string;
        cancel?: string;
        confirmSensitive?: string[];
        apply?: string;
        patch?: string;
        artifactsDir?: string;
        runtimeReport?: string;
        format?: string;
      }
    ) => {
      try {
        const artifactsDir = path.resolve(opts.artifactsDir ?? './artifacts/repair');
        const approvalManager = new RepairApprovalManager(artifactsDir);
        const fmt = (opts.format ?? 'terminal').toLowerCase();

        // Explicit approval state updates
        if (opts.reject) {
          const rec = await approvalManager.reject(opts.reject);
          console.log(`Repair "${opts.reject}" marked ${rec.status}.`);
          return;
        }
        if (opts.cancel) {
          const rec = await approvalManager.cancel(opts.cancel);
          console.log(`Repair "${opts.cancel}" marked ${rec.status}.`);
          return;
        }
        if (opts.approve) {
          const confirmedDomains: SensitiveDomainFlag[] = (opts.confirmSensitive ?? []).map((d) =>
            SensitiveDomainFlagSchema.parse(d)
          );
          const rec = await approvalManager.approve(opts.approve, {
            confirmedSensitiveDomains: confirmedDomains
          });
          console.log(
            `Repair "${opts.approve}" marked ${rec.status} (confirmed sensitive domains: ${rec.confirmedSensitiveDomains.join(', ') || 'none'}).`
          );
          if (!opts.apply) return;
        }

        // Load optional runtime report for corroboration
        let runtimeReport: RuntimeReport | undefined;
        const rtCandidate = opts.runtimeReport ?? path.join(process.cwd(), 'artifacts/runtime/report.json');
        try {
          const rtRaw = await fs.readFile(path.resolve(rtCandidate), 'utf8');
          runtimeReport = JSON.parse(rtRaw) as RuntimeReport;
        } catch {
          runtimeReport = undefined;
        }

        const planner = new RepairPlanner();
        const rawBundle = await planner.createPlan({
          targetPath: target,
          featureFilter: opts.feature,
          runtimeReport
        });
        await approvalManager.load();
        const bundle = approvalManager.syncBundleWithApprovals(rawBundle);

        await writeReportFile(path.join(artifactsDir, 'plan.json'), JSON.stringify(bundle, null, 2));
        await writeReportFile(path.join(artifactsDir, 'plan.md'), formatRepairPlanMarkdown(bundle));

        // Default or --plan: output plan without modifying code
        if (!opts.apply || opts.plan) {
          if (fmt === 'json') {
            console.log(JSON.stringify(bundle, null, 2));
          } else if (fmt === 'markdown') {
            console.log(formatRepairPlanMarkdown(bundle));
          } else {
            console.log(formatRepairPlanTerminal(bundle));
          }
          return;
        }

        // --apply <repairId>: enforce approval + isolation + verification
        const proposal = bundle.proposals.find((p) => p.repairId === opts.apply);
        if (!proposal) {
          throw new Error(
            `Repair ID "${opts.apply}" not found in plan. Available: ${bundle.proposals.map((p) => p.repairId).join(', ') || 'none'}`
          );
        }

        let edits: RepairFileEdit[] | undefined;
        if (opts.patch) {
          const patchRaw = await fs.readFile(path.resolve(opts.patch), 'utf8');
          edits = JSON.parse(patchRaw) as RepairFileEdit[];
        }

        const executor = new RepairExecutor();
        const execReport = await executor.execute({
          targetPath: target,
          proposal,
          approvalManager,
          edits
        });

        await writeReportFile(
          path.join(artifactsDir, 'report.json'),
          JSON.stringify(execReport, null, 2)
        );
        await writeReportFile(
          path.join(artifactsDir, 'report.md'),
          formatRepairExecutionMarkdown(execReport)
        );

        if (fmt === 'json') {
          console.log(JSON.stringify(execReport, null, 2));
        } else if (fmt === 'markdown') {
          console.log(formatRepairExecutionMarkdown(execReport));
        } else {
          console.log(formatRepairExecutionTerminal(execReport));
        }

        if (!execReport.applied) {
          process.exitCode = 1;
        }
      } catch (err) {
        console.error(`NoPretend repair failed: ${(err as Error).message}`);
        process.exitCode = 1;
      }
    }
  );

program
  .command('repair-report')
  .description('Render the latest saved repair plan or execution report')
  .argument('[artifactsDir]', 'Repair artifacts directory', './artifacts/repair')
  .option('-f, --format <format>', 'Output format: terminal, markdown, json', 'markdown')
  .action(async (artifactsDir: string, opts: { format?: string }) => {
    try {
      const base = path.resolve(artifactsDir);
      const fmt = (opts.format ?? 'markdown').toLowerCase();

      let raw: string;
      let isExecutionReport = false;
      try {
        raw = await fs.readFile(path.join(base, 'report.json'), 'utf8');
        isExecutionReport = true;
      } catch {
        raw = await fs.readFile(path.join(base, 'plan.json'), 'utf8');
      }

      if (fmt === 'json') {
        console.log(raw);
        return;
      }

      if (isExecutionReport) {
        const execReport = JSON.parse(raw) as RepairExecutionReport;
        console.log(
          fmt === 'terminal'
            ? formatRepairExecutionTerminal(execReport)
            : formatRepairExecutionMarkdown(execReport)
        );
      } else {
        const planBundle = JSON.parse(raw) as RepairPlanBundle;
        console.log(
          fmt === 'terminal'
            ? formatRepairPlanTerminal(planBundle)
            : formatRepairPlanMarkdown(planBundle)
        );
      }
    } catch (err) {
      console.error(`NoPretend repair-report failed: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('doctor')
  .description('Run a comprehensive, non-destructive reality audit across static, feature-map, runtime-preflight, and repair-plan dimensions')
  .argument('[target]', 'Path to the project directory', '.')
  .option('--static-only', 'Run static audit, feature mapping, and repair planning without runtime preflight', false)
  .option('--dry-run', 'Explicitly plan runtime verification scenarios without launching a browser', false)
  .option('--no-runtime', 'Skip runtime preflight and scenario checks')
  .option('--base-url <url>', 'Optional non-production base URL for runtime preflight checks')
  .option('-f, --format <format>', 'Output format: terminal, json, markdown', 'terminal')
  .option('-o, --output <path>', 'Write doctor report to file')
  .action(
    async (
      target: string,
      opts: {
        staticOnly?: boolean;
        dryRun?: boolean;
        runtime?: boolean;
        baseUrl?: string;
        format?: string;
        output?: string;
      }
    ) => {
      try {
        const fmt = (opts.format ?? 'terminal').toLowerCase();
        if (fmt !== 'terminal' && fmt !== 'json' && fmt !== 'markdown') {
          throw new Error(`Invalid --format "${opts.format}". Expected terminal, json, or markdown.`);
        }

        const doctor = new DoctorEngine();
        const report = await doctor.diagnose({
          targetPath: target,
          staticOnly: Boolean(opts.staticOnly),
          dryRun: Boolean(opts.dryRun),
          noRuntime: opts.runtime === false,
          baseUrl: opts.baseUrl
        });

        const rendered =
          fmt === 'json'
            ? JSON.stringify(report, null, 2)
            : fmt === 'markdown'
              ? formatDoctorMarkdown(report)
              : formatDoctorTerminal(report);

        if (opts.output) {
          await writeReportFile(opts.output, rendered);
          console.log(`Doctor report written to ${path.resolve(opts.output)}`);
        } else {
          console.log(rendered);
        }
      } catch (err) {
        console.error(`NoPretend doctor failed: ${(err as Error).message}`);
        process.exitCode = 1;
      }
    }
  );

function findMatchingFeatures(
  features: FeatureRealityEntry[],
  query: string
): FeatureRealityEntry[] {
  const normalizedQuery = query.replace(/[-_]+/g, ' ').trim();
  const exact = features.filter(
    (f) =>
      f.name.toLowerCase() === normalizedQuery ||
      f.slug.toLowerCase() === query ||
      f.id.toLowerCase() === query
  );
  if (exact.length > 0) return exact;

  const queryTokens = normalizedQuery.split(/\s+/).filter(Boolean);
  return features.filter((f) => {
    const haystack = [
      f.name,
      f.slug,
      ...f.relatedPages.map((p) => `${p.symbolName} ${p.filePath}`),
      ...f.relatedComponents.map((c) => c.symbolName),
      ...f.apiRoutes.map((r) => r.symbolName)
    ]
      .join(' ')
      .toLowerCase();
    return queryTokens.every((tok) => haystack.includes(tok));
  });
}

function parseLimits(opts: {
  maxFiles?: string;
  maxNodes?: string;
  maxEdges?: string;
  maxDepth?: string;
}) {
  return {
    maxFiles: opts.maxFiles ? parsePositiveInt(opts.maxFiles, '--max-files') : undefined,
    maxNodes: opts.maxNodes ? parsePositiveInt(opts.maxNodes, '--max-nodes') : undefined,
    maxEdges: opts.maxEdges ? parsePositiveInt(opts.maxEdges, '--max-edges') : undefined,
    maxDepth: opts.maxDepth ? parsePositiveInt(opts.maxDepth, '--max-depth') : undefined
  };
}

function parsePositiveInt(raw: string, flag: string): number {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`Invalid ${flag} value "${raw}". Expected a positive integer.`);
  }
  return n;
}

function validateFormat(raw: string): 'all' | 'terminal' | 'markdown' | 'json' {
  const lower = raw.toLowerCase();
  if (lower === 'all' || lower === 'terminal' || lower === 'markdown' || lower === 'json') {
    return lower;
  }
  throw new Error(`Invalid --format "${raw}". Expected one of: all, terminal, markdown, json.`);
}

function parseSeverity(raw: string, flagName: string): Severity {
  const parsed = SeveritySchema.safeParse(raw.toLowerCase());
  if (!parsed.success) {
    throw new Error(
      `Invalid ${flagName} value "${raw}". Expected one of: low, medium, high, critical.`
    );
  }
  return parsed.data;
}

async function writeReportFile(filePath: string, content: string): Promise<void> {
  const resolved = path.resolve(filePath);
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await fs.writeFile(resolved, content, 'utf8');
}

program.parseAsync(process.argv);
