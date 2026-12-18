import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { GitWorkspaceState, IsolatedWorkspaceHandle } from './repair-schema.js';

const execFileAsync = promisify(execFile);

export async function inspectGitWorkspace(targetPath: string): Promise<GitWorkspaceState> {
  const resolved = path.resolve(targetPath);

  try {
    const { stdout: insideOut } = await execFileAsync(
      'git',
      ['rev-parse', '--is-inside-work-tree'],
      { cwd: resolved }
    );
    if (insideOut.trim() !== 'true') {
      return {
        isGitRepo: false,
        hasUncommittedChanges: false,
        uncommittedFiles: []
      };
    }

    let originalBranch: string | undefined;
    try {
      const { stdout: branchOut } = await execFileAsync(
        'git',
        ['rev-parse', '--abbrev-ref', 'HEAD'],
        { cwd: resolved }
      );
      originalBranch = branchOut.trim() || undefined;
    } catch {
      originalBranch = undefined;
    }

    let originalCommit: string | undefined;
    try {
      const { stdout: commitOut } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
        cwd: resolved
      });
      originalCommit = commitOut.trim() || undefined;
    } catch {
      originalCommit = undefined;
    }

    const { stdout: statusOut } = await execFileAsync('git', ['status', '--porcelain'], {
      cwd: resolved
    });
    const uncommittedFiles = statusOut
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter(Boolean)
      .map((line) => line.slice(3).trim().replace(/\\/g, '/'));

    return {
      isGitRepo: true,
      originalBranch,
      originalCommit,
      hasUncommittedChanges: uncommittedFiles.length > 0,
      uncommittedFiles
    };
  } catch {
    return {
      isGitRepo: false,
      hasUncommittedChanges: false,
      uncommittedFiles: []
    };
  }
}

export async function createIsolatedWorkspace(
  targetPath: string,
  repairId: string,
  options?: { allowDirtyDisposableCopy?: boolean }
): Promise<IsolatedWorkspaceHandle> {
  const resolvedTarget = path.resolve(targetPath);
  const gitState = await inspectGitWorkspace(resolvedTarget);

  // Protect uncommitted changes: refuse if dirty unless creating a non-destructive disposable copy
  if (gitState.hasUncommittedChanges && !options?.allowDirtyDisposableCopy) {
    throw new Error(
      `Target repository has uncommitted changes (${gitState.uncommittedFiles.join(', ')}). Commit/stash changes or use explicit disposable isolation so unrelated user modifications are never overwritten.`
    );
  }

  const slug = repairId.replace(/[^a-zA-Z0-9_-]+/g, '_');

  // 1. Prefer an isolated Git worktree when Git repo has a committed HEAD and clean working tree
  if (gitState.isGitRepo && gitState.originalCommit && !gitState.hasUncommittedChanges) {
    const worktreeDir = await fs.mkdtemp(path.join(os.tmpdir(), `nopretend-wt-${slug}-`));
    try {
      await execFileAsync(
        'git',
        ['worktree', 'add', '--detach', worktreeDir, gitState.originalCommit],
        { cwd: resolvedTarget }
      );
      return {
        isolationKind: 'git-worktree',
        originalTargetPath: resolvedTarget,
        isolatedPath: worktreeDir,
        gitState,
        cleanup: async () => {
          try {
            await execFileAsync(
              'git',
              ['worktree', 'remove', '--force', worktreeDir],
              { cwd: resolvedTarget }
            );
          } catch {
            await fs.rm(worktreeDir, { recursive: true, force: true });
          }
        }
      };
    } catch {
      await fs.rm(worktreeDir, { recursive: true, force: true });
      // Fall back to disposable working copy below
    }
  }

  // 2. Disposable isolated working copy (does not mutate original directory or Git history)
  const copyDir = await fs.mkdtemp(path.join(os.tmpdir(), `nopretend-copy-${slug}-`));
  try {
    await copyProjectTreeSafely(resolvedTarget, copyDir);
  } catch (err) {
    await fs.rm(copyDir, { recursive: true, force: true });
    throw new Error(`Failed to establish isolated working copy: ${(err as Error).message}`);
  }

  return {
    isolationKind: 'disposable-copy',
    originalTargetPath: resolvedTarget,
    isolatedPath: copyDir,
    gitState,
    cleanup: async () => {
      await fs.rm(copyDir, { recursive: true, force: true });
    }
  };
}

async function copyProjectTreeSafely(srcDir: string, destDir: string): Promise<void> {
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (
      entry.name === 'node_modules' ||
      entry.name === '.git' ||
      entry.name === 'artifacts' ||
      entry.name === '.next' ||
      entry.name === 'dist'
    ) {
      continue;
    }

    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      await fs.mkdir(destPath, { recursive: true });
      await copyProjectTreeSafely(srcPath, destPath);
    } else if (entry.isFile()) {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

export async function snapshotDirectoryHashes(rootDir: string): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  await walkFiles(rootDir, rootDir, result);
  return result;
}

export function diffDirectorySnapshots(
  before: Map<string, string>,
  after: Map<string, string>
): string[] {
  const changed = new Set<string>();
  for (const [file, content] of after.entries()) {
    if (before.get(file) !== content) {
      changed.add(file);
    }
  }
  for (const file of before.keys()) {
    if (!after.has(file)) {
      changed.add(file);
    }
  }
  return [...changed].sort();
}

async function walkFiles(
  baseDir: string,
  currentDir: string,
  out: Map<string, string>
): Promise<void> {
  const entries = await fs.readdir(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (
      entry.name === 'node_modules' ||
      entry.name === '.git' ||
      entry.name === 'artifacts'
    ) {
      continue;
    }
    const abs = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      await walkFiles(baseDir, abs, out);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, abs).replace(/\\/g, '/');
      const content = await fs.readFile(abs, 'utf8').catch(() => '');
      out.set(rel, content);
    }
  }
}
