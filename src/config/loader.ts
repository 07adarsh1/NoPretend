import fs from 'node:fs/promises';
import path from 'node:path';
import {
  type ResolvedScanConfig,
  ScanConfigFileSchema,
  type ScanOptions
} from '../types/index.js';
import { DEFAULT_SCAN_CONFIG } from './defaults.js';

const CONFIG_FILENAMES = ['nopretend.config.json', '.nopretendrc.json'];

export interface LoadedConfigResult {
  config: ResolvedScanConfig;
  warnings: string[];
  configFileUsed?: string;
}

export async function loadScanConfig(
  targetPath: string,
  options?: Partial<ScanOptions>
): Promise<LoadedConfigResult> {
  const warnings: string[] = [];
  let fileConfig: Record<string, unknown> | undefined;
  let configFileUsed: string | undefined;

  const candidatePaths = options?.configPath
    ? [path.resolve(targetPath, options.configPath)]
    : CONFIG_FILENAMES.map((name) => path.join(targetPath, name));

  for (const candidate of candidatePaths) {
    try {
      const raw = await fs.readFile(candidate, 'utf8');
      const parsedJson = JSON.parse(raw) as unknown;
      const validated = ScanConfigFileSchema.safeParse(parsedJson);
      if (!validated.success) {
        warnings.push(
          `Invalid config in ${path.basename(candidate)}: ${validated.error.issues
            .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
            .join('; ')}. Using default configuration.`
        );
      } else {
        fileConfig = validated.data;
        configFileUsed = candidate;
      }
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        if (options?.configPath) {
          warnings.push(`Specified config file not found: ${candidate}. Using defaults.`);
        }
        continue;
      }
      warnings.push(
        `Failed to load config file ${path.basename(candidate)}: ${(err as Error).message}. Using defaults.`
      );
      break;
    }
  }

  const parsedFile = fileConfig ? ScanConfigFileSchema.parse(fileConfig) : {};

  const resolved: ResolvedScanConfig = {
    exclude: uniqueStrings([
      ...DEFAULT_SCAN_CONFIG.exclude,
      ...(parsedFile.exclude ?? []),
      ...(options?.exclude ?? [])
    ]),
    include: parsedFile.include ?? DEFAULT_SCAN_CONFIG.include,
    testPaths: uniqueStrings([
      ...DEFAULT_SCAN_CONFIG.testPaths,
      ...(parsedFile.testPaths ?? [])
    ]),
    demoPaths: uniqueStrings([
      ...DEFAULT_SCAN_CONFIG.demoPaths,
      ...(parsedFile.demoPaths ?? [])
    ]),
    configPaths: uniqueStrings([
      ...DEFAULT_SCAN_CONFIG.configPaths,
      ...(parsedFile.configPaths ?? [])
    ]),
    disabledRules: uniqueStrings([
      ...(parsedFile.disabledRules ?? []),
      ...(options?.disabledRules ?? [])
    ]),
    minSeverity: options?.minSeverity ?? parsedFile.minSeverity ?? DEFAULT_SCAN_CONFIG.minSeverity,
    maxFindingsPerRulePerFile:
      parsedFile.maxFindingsPerRulePerFile ?? DEFAULT_SCAN_CONFIG.maxFindingsPerRulePerFile,
    includeDemoFiles: parsedFile.includeDemoFiles ?? DEFAULT_SCAN_CONFIG.includeDemoFiles,
    includeTestFiles: parsedFile.includeTestFiles ?? DEFAULT_SCAN_CONFIG.includeTestFiles
  };

  return {
    config: resolved,
    warnings,
    configFileUsed
  };
}

function uniqueStrings(items: string[]): string[] {
  return [...new Set(items)];
}
