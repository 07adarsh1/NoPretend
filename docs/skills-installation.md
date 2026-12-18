# Agent Skill Installation Guide

NoPretend ships a canonical Agent Skill definition at `skills/nopretend/SKILL.md`. Installation, listing, updating, and removal were verified locally with `skills@1.11.0` (`npx skills`).

## Prerequisites

1. **Node.js & npm:** Node.js `>= 18.18.0` on Windows, macOS, or Linux.
2. **NoPretend CLI:** Install `nopretend` globally or inside your project so your coding agent can invoke `nopretend doctor`, `scan`, `map`, `verify`, and `repair`:

```bash
npm install -D nopretend
# or globally:
npm install -g nopretend
```

3. **Optional Playwright & Chromium (for live `nopretend verify` browser checks):**

Playwright is declared as an `optionalDependency`. Static scanning (`scan`, `map`, `doctor --no-runtime`) works without Playwright (`npm install --omit=optional`). To enable live runtime verification:

```bash
npx playwright install chromium
```

## Installing the Skill

Tested via `npx --yes skills add` into `.agents/skills/nopretend/SKILL.md` (universal path for Codex and Cursor) and `.claude/skills/nopretend/SKILL.md` (Claude Code):

### Codex & Cursor

```bash
# Project-scoped install (recommended):
npx --yes skills add ./skills/nopretend --skill nopretend --agent codex cursor -p --copy -y

# Or from npm/GitHub repository source once published:
npx --yes skills add <owner-or-path>/nopretend --skill nopretend --agent codex cursor -p --copy -y
```

- **Target path created:** `.agents/skills/nopretend/SKILL.md`
- Both Codex and Cursor read the universal `.agents/skills/` layout installed by `skills add`.

### Claude Code

```bash
# Project-scoped install:
npx --yes skills add ./skills/nopretend --skill nopretend --agent claude-code -p --copy -y

# User-global install (optional):
npx --yes skills add ./skills/nopretend --skill nopretend --agent claude-code -g --copy -y
```

- **Target path created:** `.claude/skills/nopretend/SKILL.md` (project scope) or `~/.claude/skills/nopretend/SKILL.md` (global scope).

## Updating & Uninstalling

Check tracked status:

```bash
npx --yes skills ls -p
```

Update installed skills:

```bash
npx --yes skills update nopretend -p -y
```

Uninstall cleanly:

```bash
npx --yes skills remove nopretend -p -y
```

Add `-g` instead of `-p` if you installed at global user scope.

> **Verification Note:** The CLI installation paths and tracking behavior above were directly tested with `skills@1.11.0` (`add --agent codex claude-code cursor -p --copy`, `ls -p --json`, and `remove nopretend -p -y`). End-to-end interactive IDE session activation depends on your host agent version reading `.agents/skills/` or `.claude/skills/`.

## Example Prompts

- *"Run `nopretend doctor . --no-runtime` and summarize which features have un-wired buttons, hardcoded metrics, or client-only persistence."*
- *"Map the checkout and profile-update features with `nopretend map .`, then inspect the cited files to tell me which connections are real vs missing."*
- *"Run `nopretend verify . --dry-run --base-url http://127.0.0.1:3000` and show which runtime scenarios can run safely vs remain blocked."*
- *"Prepare a `PLAN_ONLY` repair proposal (`nopretend repair . --plan --feature 'profile update'`) and wait for my approval before touching code."*

## Runtime Safety Limitations

- `nopretend doctor` and `nopretend repair` **never edit target files automatically**; repairs default to `PLAN_ONLY` and require explicit approval plus Git isolation.
- Unknown or production base URLs block mutation and payment scenarios by default (`RUNTIME_BLOCKED`).
- Binary Playwright `.zip` traces are **not sanitized** (`tracesSanitized: false`) and may retain DOM/storage/session state; disable traces with `--no-traces` on sensitive apps.
- Static analysis and skill inspection alone never prove a feature works in production without runtime verification against a real backend.
