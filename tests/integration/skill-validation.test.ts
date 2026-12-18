import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = path.resolve(import.meta.dirname, '../..');
const CANONICAL_SKILL_PATH = path.join(ROOT_DIR, 'skills/nopretend/SKILL.md');

function parseFrontmatter(content: string): Record<string, string> {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) {
    throw new Error('Missing YAML frontmatter block');
  }
  const fields: Record<string, string> = {};
  for (const line of match[1]!.split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/);
    if (kv) {
      fields[kv[1]!] = kv[2]!.replace(/^["']|["']$/g, '').trim();
    }
  }
  return fields;
}

describe('Agent Skill validation (skills/nopretend/SKILL.md)', () => {
  it('has valid YAML frontmatter, valid skill name, matching directory name, and non-empty description', async () => {
    const raw = await fs.readFile(CANONICAL_SKILL_PATH, 'utf8');
    const fm = parseFrontmatter(raw);

    expect(fm.name).toBe('nopretend');
    expect(fm.name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(path.basename(path.dirname(CANONICAL_SKILL_PATH))).toBe(fm.name);
    expect(fm.description).toBeTruthy();
    expect(fm.description!.length).toBeGreaterThan(20);
    expect(fm.description!.startsWith('Use when')).toBe(true);
  });

  it('references valid npm scripts, environment compatibility, and positive/negative trigger prompts', async () => {
    const raw = await fs.readFile(CANONICAL_SKILL_PATH, 'utf8');
    const pkgRaw = await fs.readFile(path.join(ROOT_DIR, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as {
      scripts: Record<string, string>;
      engines?: { node?: string };
    };

    // Referenced npm scripts exist in package.json
    expect(raw).toContain('npm run scan --');
    expect(pkg.scripts.scan).toBeTruthy();
    expect(raw).toContain('npm run eval');
    expect(pkg.scripts.eval).toBeTruthy();
    expect(raw).toContain('npm test');
    expect(pkg.scripts.test).toBeTruthy();

    // Referenced benchmark path exists
    expect(raw).toContain('evaluation/cases/labeled-cases.ts');
    await expect(
      fs.access(path.join(ROOT_DIR, 'evaluation/cases/labeled-cases.ts'))
    ).resolves.toBeUndefined();

    // Accurate environment compatibility instructions matching package.json engines
    expect(raw).toContain('Node.js');
    expect(raw).toContain('18.18.0');
    expect(pkg.engines?.node).toContain('18.18.0');

    // Positive and negative skill-triggering prompts documented
    expect(raw).toContain('### Positive Prompts');
    expect(raw).toContain('### Negative Prompts');
  });
});
