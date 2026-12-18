# Agent Skill Installation Guide

NoPretend ships a canonical Agent Skill definition at [`skills/nopretend/SKILL.md`](../skills/nopretend/SKILL.md). Installation, tracking, updating, and removal have been verified locally with `npx skills` (`skills@1.11.0`) directly from `https://github.com/07adarsh1/NoPretend`.

## Skill vs. CLI Dependency

Installing the **Agent Skill** gives your coding agent the audit workflow, severity/confidence rubric, prompt-injection defense rules, and approval boundaries. However, **the skill executes the local `nopretend` CLI**—your environment still needs the CLI built and linked (since `nopretend` is not yet published on the public npm registry).

---

## Step 1: Install & Link the NoPretend CLI

Requirements: **Node.js `>= 18.18.0`** on Windows, macOS, or Linux.

```bash
git clone https://github.com/07adarsh1/NoPretend.git
cd NoPretend
npm install
npm run build
npm link
```

- **Static & Graph Only (skip Playwright download):** replace `npm install` with `npm install --omit=optional`.
- **Optional Live Browser Verification (`nopretend verify`):** run `npx playwright install chromium` after installing.

Verify from another project directory:

```bash
nopretend --version
```

---

## Step 2: Install the Agent Skill

Run inside your target application directory using `npx skills`:

### Codex & Cursor

```bash
# Project-scoped install (.agents/skills/nopretend/SKILL.md):
npx --yes skills add https://github.com/07adarsh1/NoPretend --skill nopretend --agent codex cursor -p --copy -y
```

- **Installed path:** `.agents/skills/nopretend/SKILL.md` (universal agent layout read by Codex and Cursor).

### Claude Code

```bash
# Project-scoped install (.claude/skills/nopretend/SKILL.md):
npx --yes skills add https://github.com/07adarsh1/NoPretend --skill nopretend --agent claude-code -p --copy -y

# Or combine all three verified targets in one command:
npx --yes skills add https://github.com/07adarsh1/NoPretend --skill nopretend --agent codex claude-code cursor -p --copy -y
```

- **Installed path:** `.claude/skills/nopretend/SKILL.md`

---

## Updating & Uninstalling

```bash
# Inspect tracked project skills:
npx --yes skills ls -p

# Update installed skill from upstream:
npx --yes skills update nopretend -p -y

# Remove installed skill:
npx --yes skills remove nopretend -p -y
```

> **Verification Scope:** CLI linkage (`git clone` -> `npm install --omit=optional` -> `npm run build` -> `npm link` -> `nopretend doctor . --no-runtime`) and GitHub skill installation (`npx --yes skills add https://github.com/07adarsh1/NoPretend --skill nopretend --agent codex claude-code cursor -p --copy -y`) were verified locally from a clean consumer project directory. Interactive host-agent trigger invocation inside desktop IDE UIs depends on each agent's own runtime loader.

## Example Prompts

- *"Run `nopretend doctor . --no-runtime` and tell me which features have unwired buttons, hardcoded KPIs, or client-only state."*
- *"Map the checkout and profile-update features with `nopretend explain --feature 'profile update' .`, then inspect the cited files."*
- *"Plan non-destructive browser checks with `nopretend verify . --dry-run --base-url http://127.0.0.1:3000`."*
- *"Generate a `PLAN_ONLY` repair proposal using `nopretend repair . --plan` and wait for my explicit approval before changing any file."*
