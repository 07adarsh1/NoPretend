import fs from 'node:fs/promises';
import path from 'node:path';
import fg from 'fast-glob';
import ts from 'typescript';
import type {
  FileEntry,
  FileRole,
  ResolvedScanConfig,
  ScanError
} from '../types/index.js';
import { matchesAnyGlob } from './glob-match.js';

export interface FileDiscoveryResult {
  files: FileEntry[];
  totalFilesDiscovered: number;
  filesSkipped: number;
  testFilesIgnored: number;
  demoFilesIgnored: number;
  errors: ScanError[];
}

const MAX_FILE_SIZE_BYTES = 1_500_000; // 1.5 MB safeguard against huge generated bundles

export async function discoverAndLoadFiles(
  targetPath: string,
  config: ResolvedScanConfig
): Promise<FileDiscoveryResult> {
  const resolvedRoot = path.resolve(targetPath);
  const errors: ScanError[] = [];

  try {
    const stat = await fs.stat(resolvedRoot);
    if (!stat.isDirectory()) {
      return {
        files: [],
        totalFilesDiscovered: 0,
        filesSkipped: 0,
        testFilesIgnored: 0,
        demoFilesIgnored: 0,
        errors: [
          {
            filePath: resolvedRoot,
            message: `Target path is not a directory: ${resolvedRoot}`,
            code: 'TARGET_NOT_DIRECTORY'
          }
        ]
      };
    }
  } catch (err) {
    return {
      files: [],
      totalFilesDiscovered: 0,
      filesSkipped: 0,
      testFilesIgnored: 0,
      demoFilesIgnored: 0,
      errors: [
        {
          filePath: resolvedRoot,
          message: `Cannot access target directory: ${(err as Error).message}`,
          code: 'TARGET_INACCESSIBLE'
        }
      ]
    };
  }

  let matchedRelativePaths: string[] = [];
  try {
    matchedRelativePaths = await fg(config.include, {
      cwd: resolvedRoot,
      ignore: config.exclude,
      onlyFiles: true,
      dot: false,
      followSymbolicLinks: false
    });
  } catch (err) {
    errors.push({
      filePath: resolvedRoot,
      message: `Failed to enumerate files: ${(err as Error).message}`,
      code: 'GLOB_FAILURE'
    });
    return {
      files: [],
      totalFilesDiscovered: 0,
      filesSkipped: 0,
      testFilesIgnored: 0,
      demoFilesIgnored: 0,
      errors
    };
  }

  const files: FileEntry[] = [];
  let filesSkipped = 0;
  let testFilesIgnored = 0;
  let demoFilesIgnored = 0;

  for (const rawRelPath of matchedRelativePaths.sort()) {
    const relativePath = rawRelPath.replace(/\\/g, '/');
    const absolutePath = path.join(resolvedRoot, relativePath);
    const extension = path.extname(relativePath).toLowerCase();

    const preliminaryRole = classifyFileRole(relativePath, '', config);

    if (preliminaryRole === 'test' && !config.includeTestFiles) {
      testFilesIgnored += 1;
      filesSkipped += 1;
      continue;
    }

    if (preliminaryRole === 'demo' && !config.includeDemoFiles) {
      demoFilesIgnored += 1;
      filesSkipped += 1;
      continue;
    }

    try {
      const stat = await fs.stat(absolutePath);
      if (stat.size > MAX_FILE_SIZE_BYTES) {
        filesSkipped += 1;
        errors.push({
          filePath: relativePath,
          message: `Skipped oversized file (${stat.size} bytes > ${MAX_FILE_SIZE_BYTES} limit).`,
          code: 'FILE_TOO_LARGE'
        });
        continue;
      }

      const content = await fs.readFile(absolutePath, 'utf8');
      const role = classifyFileRole(relativePath, content, config);

      if (extension === '.json') {
        let jsonData: unknown;
        try {
          jsonData = JSON.parse(content) as unknown;
        } catch (jsonErr) {
          errors.push({
            filePath: relativePath,
            message: `Invalid JSON file skipped: ${(jsonErr as Error).message}`,
            code: 'JSON_PARSE_ERROR'
          });
          filesSkipped += 1;
          continue;
        }

        files.push({
          absolutePath,
          relativePath,
          extension,
          role,
          content,
          jsonData
        });
        continue;
      }

      const scriptKind = getScriptKind(extension);
      const sourceFile = ts.createSourceFile(
        absolutePath,
        content,
        ts.ScriptTarget.Latest,
        true,
        scriptKind
      );

      files.push({
        absolutePath,
        relativePath,
        extension,
        role,
        content,
        sourceFile
      });
    } catch (err) {
      filesSkipped += 1;
      errors.push({
        filePath: relativePath,
        message: `Could not read file: ${(err as Error).message}`,
        code: 'FILE_READ_ERROR'
      });
    }
  }

  return {
    files,
    totalFilesDiscovered: matchedRelativePaths.length,
    filesSkipped,
    testFilesIgnored,
    demoFilesIgnored,
    errors
  };
}

export function classifyFileRole(
  relativePath: string,
  content: string,
  config: ResolvedScanConfig
): FileRole {
  const normalized = relativePath.replace(/\\/g, '/').toLowerCase();

  if (matchesAnyGlob(normalized, config.testPaths)) {
    return 'test';
  }

  if (matchesAnyGlob(normalized, config.demoPaths)) {
    return 'demo';
  }

  if (matchesAnyGlob(normalized, config.configPaths)) {
    return 'config';
  }

  // Detect explicit fixture/mock data modules (not test files, but mock data providers)
  if (
    /(^|\/)(mocks?|fixtures?|stubs?|fake-?data|dummy-?data)(\/|$)/i.test(normalized) ||
    /(^|\/)(mock|fake|dummy|fixture|stub)[A-Z_-][^/]*\.(ts|tsx|js|jsx|json)$/i.test(relativePath)
  ) {
    return 'fixture-module';
  }

  // Detect API route handlers (Next.js App Router / Pages Router / Express / Hono / Fastify routes)
  if (
    /\/api\/.*\/route\.(ts|tsx|js|jsx)$/i.test(normalized) ||
    /\/pages\/api\/.*\.(ts|tsx|js|jsx)$/i.test(normalized) ||
    /(^|\/)(routes?|controllers?|endpoints?)\/[^/]+\.(ts|js)$/i.test(normalized)
  ) {
    return 'api';
  }

  // Detect low-level UI design-system primitives (e.g., components/ui/button.tsx)
  // so generic prop-forwarding wrappers aren't flagged as missing click handlers.
  if (
    /(^|\/)components\/ui\/[^/]+\.(tsx|jsx)$/i.test(normalized) &&
    content.includes('...props')
  ) {
    return 'ui-primitive';
  }

  return 'app';
}

function getScriptKind(extension: string): ts.ScriptKind {
  switch (extension) {
    case '.tsx':
      return ts.ScriptKind.TSX;
    case '.jsx':
      return ts.ScriptKind.JSX;
    case '.js':
    case '.mjs':
    case '.cjs':
      return ts.ScriptKind.JS;
    default:
      return ts.ScriptKind.TS;
  }
}
