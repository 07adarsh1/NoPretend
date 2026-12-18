# NoPretend

**Your AI built the app. Did it actually work?**

Open-source reality intelligence for AI-generated applications.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/07adarsh1/NoPretend/actions/workflows/ci.yml/badge.svg)](https://github.com/07adarsh1/NoPretend/actions/workflows/ci.yml)
[![Node.js >= 22.0.0](https://img.shields.io/badge/node-%3E%3D22.0.0-339933.svg)](package.json)

NoPretend audits, maps, and verifies incomplete functionality in AI-built React, Next.js, and TypeScript applications, and generates structured repair proposals for explicitly approved fixes. Standalone NoPretend runs locally and does not itself upload source code or reports.

---

## Genuine Output in Practice

Running one non-destructive diagnostic command (`nopretend doctor ./fixtures/reality-map-app`) surfaces static stubs, cross-layer feature links, runtime preflight blockers, and pending `PLAN_ONLY` repair proposals together:

![NoPretend doctor diagnostic overview](docs/assets/doctor-overview.png)

---

## The Problem NoPretend Solves

AI coding assistants routinely generate React and TypeScript applications that compile, pass ESLint, and look polished in demos—while core user workflows quietly pretend to work:

- Submitting a checkout form generates `TXN-${Date.now()}` after a `setTimeout` instead of calling Stripe or a backend endpoint.
- Analytics cards and product catalogs render hardcoded in-memory arrays instead of querying an API or database.
- Buttons trigger `console.log`, `alert("Coming soon")`, or nothing at all.
- Profile forms and avatar uploaders only update React state or `URL.createObjectURL` and reset on page refresh.

NoPretend is **not** a generic code-quality linter, SAST security scanner, or TODO counter. Its single goal is to find out which advertised user features are real versus simulated, client-only, or disconnected.

---

## What NoPretend Detects

| Rule Prefix | Classification | Example Pattern |
| --- | --- | --- |
| `NP-MOCK-*` | `MOCKED` | Production components importing mock fixtures, Faker generators, backend-replacing `.json`, or API/auth routes returning static tokens without database or session calls |
| `NP-HARD-*` | `HARDCODED` | Fixed dashboard KPIs, static chart time-series, placeholder user identities, and static product/order arrays rendered dynamically |
| `NP-ACT-*` | `PLACEHOLDER` | Empty event handlers, `console.log`/`alert` stubs, action `TODO`s, permanently disabled buttons, and unwired buttons outside forms/links/wrappers |
| `NP-SIM-*` | `SUSPICIOUS` / `MOCKED` | `setTimeout` delays mimicking async APIs, synchronous success toasts without persistence, and local checkout/auth confirmations |
| `NP-STATE-*` | `CLIENT_ONLY` | Forms, profile settings, collection edits, and `URL.createObjectURL` / `FileReader` previews without traceable API, storage, or callback delegation |

Severity (potential impact) and confidence (`HIGH`, `MEDIUM`, `LOW` evidence strength) are always reported independently.

---

## One-Command Quick Start

Start with one non-destructive diagnostic command in any React, Next.js, or TypeScript project:

```bash
nopretend doctor .
```

**What it does (without editing files, launching a browser, or starting your app):**

1. Scans source files using 5 context-aware TypeScript AST detectors.
2. Reconstructs feature flows (`Page -> Component -> Form -> Handler -> API -> Service -> DB`).
3. Runs runtime safety preflight and explicitly reports every `BLOCKED` or `UNVERIFIED` scenario.
4. Generates `PLAN_ONLY` repair proposals requiring explicit approval before any code change.

---

## Installation for CLI

> **Package Status:** `nopretend` is not yet published to the public npm registry (`npm view nopretend` returns `404`). Install and link directly from GitHub source below.

### Clone, Build, and Link Globally

Requirements: **Node.js `>= 22.0.0`** (verified on Node 22 and 24) and **Git**.

```bash
git clone https://github.com/07adarsh1/NoPretend.git
cd NoPretend
npm install
npm run build
npm link
```

- **Static & Graph Analysis Only (skip optional Playwright):** use `npm install --omit=optional` instead of `npm install`.
- **Optional Live Browser Verification (`nopretend verify`):** install Playwright's Chromium binary with `npx playwright install chromium`.

Verify from any project directory:

```bash
nopretend --version
nopretend doctor . --no-runtime
```

---

## Agent Skill Installation

NoPretend includes a canonical Agent Skill at [`skills/nopretend/SKILL.md`](skills/nopretend/SKILL.md) compatible with **Codex**, **Claude Code**, and **Cursor** via `npx skills`.

> **Skill vs. CLI:** Installing the Agent Skill provides the AI agent with NoPretend's audit instructions, prompt-injection safeguards, and approval gates. The CLI (`nopretend` from the steps above) must still be built and linked in your environment for the agent to run scans.

```bash
# Install for Codex and Cursor (.agents/skills/nopretend/SKILL.md) + Claude Code (.claude/skills/nopretend/SKILL.md):
npx --yes skills add https://github.com/07adarsh1/NoPretend --skill nopretend --agent codex claude-code cursor -p --copy -y
```

See [docs/skills-installation.md](docs/skills-installation.md) for single-agent flags, updating, uninstalling, verified installation output, and example prompts.

---

## Feature Walkthrough

### 1. Reality Audit & Doctor (`scan` / `doctor`)
Context-aware AST detectors trace imported helpers, transitive multi-hop persistence modules, component callback props, AI SDK hooks (`useChat`), reusable `<Button type="submit">` wrappers, conditional loading branches, and `Promise.race` / rate-limit timeouts before flagging a finding.

### 2. Feature Reality Map (`map` / `explain` / `graph`)
Connects frontend pages, components, forms, and handlers across API clients, routes, services, and database models—explicitly labeling `CONFIRMED_STATIC`, `INFERRED_STATIC`, `MISSING_EVIDENCE`, and `RUNTIME_UNVERIFIED`:

![NoPretend feature reality map output](docs/assets/reality-map.png)

### 3. Runtime Reality (`verify` / `runtime-report`)
When authorized against a non-production server URL, Playwright submits real synthetic interactions, inspects non-intercepted network traffic (`NON_INTERCEPTED_HTTP` vs Playwright/MSW/Service Worker mocks), reloads the browser page, and verifies backend readback persistence (`API_READBACK_CONFIRMED`, `DATABASE_READBACK_CONFIRMED`):

![NoPretend runtime verification screenshot and CLI proof](docs/assets/runtime-verification.png)

### 4. Repair Intelligence (`repair` / `repair-report`)
Groups related findings and missing graph links into structured, evidence-backed `PLAN_ONLY` repair proposals distinguishing `HYPOTHESIS` from `CORROBORATED_STATIC_AND_RUNTIME`. NoPretend does **not** contain its own hosted LLM or independently invent application fixes—compatible coding agents or developers review the proposal, supply explicit approval (plus confirmation for sensitive domains such as `AUTH_MODIFICATION`, `PAYMENT_INTEGRATION`, and `DATABASE_MIGRATION`), and NoPretend applies explicitly approved patches inside isolated Git worktrees while blocking `RESOLVED` verdicts until re-verification passes:

![NoPretend repair plan output](docs/assets/repair-plan.png)

---

## CLI Command Reference

| Command | Purpose | Default Safety |
| --- | --- | --- |
| `nopretend doctor <target>` | Unified static + graph + preflight + repair-plan summary | Non-destructive, `PLAN_ONLY` |
| `nopretend scan <target>` | 5-detector AST static audit (`terminal`, `json`, `markdown`) | Read-only static analysis |
| `nopretend map <target>` | Build Feature Reality Map report | Read-only static analysis |
| `nopretend explain --feature <name> <target>` | Inspect full multi-layer evidence chain for one feature | Read-only static analysis |
| `nopretend graph <target>` | Export deterministic versioned Graph IR (`json`) | Read-only static analysis |
| `nopretend verify <target>` | Execute safe Playwright runtime & persistence scenarios | Blocks unknown/prod mutations & payments |
| `nopretend repair <target> --plan` | Propose grouped fixes and risk/approval requirements | `PLAN_ONLY`; Git worktree isolated on `--apply` |

<details>
<summary>Common CLI flags and developer scripts</summary>

```bash
# Unified diagnostic without Playwright runtime checks, exported to Markdown
nopretend doctor ./my-app --no-runtime --format markdown --output ./nopretend-doctor.md

# Static JSON report filtered to high/critical findings
nopretend scan ./my-app --format json --severity high

# Safe runtime scenario dry-run (no browser launched)
nopretend verify ./my-app --dry-run --base-url http://127.0.0.1:3000

# Live local verification without binary trace recording
nopretend verify ./my-app --feature "profile update" --base-url http://127.0.0.1:3000 --allow-local --no-traces

# Isolated approval-gated repair execution
nopretend repair ./my-app --apply repair:profile-draft-page --approve repair:profile-draft-page
```

</details>

---

## Architecture

```mermaid
flowchart LR
  A["Repository\n(React / Next.js / TS)"] --> B["Static Analysis\n(5 AST Detectors + Multi-Hop Index)"]
  B --> C["Feature Reality Graph\n(Page -> Handler -> API -> Service -> DB)"]
  C --> D["Runtime Verification\n(Preflight + Playwright + Persistence Readback)"]
  C --> E["Repair Planning\n(PLAN_ONLY Proposals + Root-Cause Hypothesis)"]
  D --> E
  E --> F["Explicit Approval\n(+ Sensitive-Domain Confirmation)"]
  F --> G["Isolated Execution & Re-verification\n(Git Worktree + Static/Test/Runtime Comparison)"]
```

- **Never edits unapproved code:** All diagnostic commands (`doctor`, `scan`, `map`, `verify`, `repair --plan`) leave application files untouched.
- **No false `RESOLVED` claims:** Disappearance of static warnings alone returns `PARTIALLY_RESOLVED` or `VERIFICATION_BLOCKED` unless targeted runtime/test checks pass.

---

## Runtime Safety & Privacy

- **Local Standalone Execution:** Standalone NoPretend analysis runs locally on your machine and does **not itself** upload repository source files, ASTs, or generated reports to external servers.
- **External Coding-Agent Context:** When NoPretend is used inside an external coding agent (such as Codex, Claude Code, or Cursor), that coding-agent provider's own data handling and privacy policies govern repository content or reports that enter the agent's context.
- **No Hosted Repair LLM:** NoPretend prepares structured repair proposals and applies explicitly approved patches; it does not send code to a built-in hosted LLM or autonomously synthesize unapproved fixes.
- **No Shell String Execution:** Child processes for authorized server startup and Git worktree operations execute explicit commands/arguments with `shell: false`.
- **Network & Environment Guards:** Loopback (`--allow-local`) and private LAN (`--allow-internal`) targets require opt-in flags; production targets and payment/deletion operations block mutations by default (`RUNTIME_BLOCKED`).
- **Redaction & Trace Disclosure:** `Authorization`, `Cookie`, `Set-Cookie`, `x-api-key`, Bearer/JWT secrets, and sensitive query parameters are stripped from JSON/Markdown logs. **Binary Playwright `.zip` trace files are NOT sanitized (`tracesSanitized: false`)**—disable them with `--no-traces` when scanning sensitive apps.

See [SECURITY.md](SECURITY.md) for the complete security model.

---

## Benchmarks & Independent Evaluation

NoPretend strictly separates **synthetic controlled benchmarks** from **external open-source evaluations**. Full tables and line-level adjudications live in [docs/benchmarks.md](docs/benchmarks.md), [evaluation/external/ADJUDICATION.md](evaluation/external/ADJUDICATION.md), and [evaluation/external/METHODOLOGY.md](evaluation/external/METHODOLOGY.md).

| Evaluation Suite | Scope | Files / Cases | Observed Result | Important Scope Note |
| --- | --- | --- | --- | --- |
| **Synthetic Static** (`npm run eval`) | 54 controlled unit cases + 2 fixtures | 54 cases | `TP=25, TN=29, FP=0, FN=0` (**100.0%**) | Controlled synthetic cases only; not production accuracy |
| **Synthetic Runtime** (`npm run eval:runtime`) | 10 local Playwright & safety cases | 10 scenarios | `10/10` (**100.0%**) | Controlled local HTTP fixture scenarios only |
| **External Dev Set Baseline** (Phase 5) | 5 MIT Next.js apps (`crawlseo`, `shopco`, `ollama-ui`, `SprintEase`, `nexdrive`) | 717 files | `TP=17, FP=17` (**50.0%** prec., 2.37% FPR/file) | Initial uncalibrated baseline; archived in [`baseline-phase5.json`](evaluation/external/baseline-phase5.json) |
| **External Dev Set Updated** (Phase 5.1, `npm run eval:external`) | Same 5 pinned MIT repos | 717 files | `TP=17, FP=0, FN=0` (**100.0%** prec., 0.00% FPR/file) | Manually adjudicated error-analysis set tuned in Phase 5.1 |
| **Blind Holdout Set** (Phase 5.1, untuned) | 3 unseen MIT repos (`marketing-dashboard`, `auto-crm`, `enterprise-commerce`) | 493 files | `TP=2, FP=8` (**20.0%** prec., 1.62% FPR/file) | Frozen *before* inspection; exposes real unseen generalization gaps |

- **Per-detector Phase 5.1 precision (external dev set):** `hardcoded-data` `100.0%` (`3/3`), `placeholder-action` `100.0%` (`9/9`), `simulated-success` `100.0%` (`1/1`), `client-only-state` `100.0%` (`4/4`), `mock-data` `N/A` (`0` flagged).
- **Runtime & repair metrics on unstarted external repositories** reflect safety/preflight blocking (`RUNTIME_BLOCKED`, `PERSISTENCE_UNVERIFIED`, `VERIFICATION_BLOCKED`), **not** live execution of third-party backends. No universal production accuracy is claimed.

---

## Known Limitations

- **Untuned blind holdout generalization gaps (`20.0%` precision, `1.62%` FPR/file):**
  - Bare non-relative `tsconfig` `baseUrl` monorepo imports (`import { submitReview } from "app/actions/..."`) do not resolve without `@/`, `~/`, or relative prefixes.
  - External HTML5 `<Button form="formId" type="submit">` controls outside JSX `<form>` elements still trigger `NP-ACT-006`.
  - Imperative `document.querySelector(...)` click listeners in standalone inline scripts and UI-only `useEffect` clock/resize/toast stores (`setLastSync`, `setViewport`, `useToast`) still trigger heuristics.
- **Multi-hop static boundary:** Cross-file persistence propagation stops at 4 hops; dynamic dependency injection requires Playwright runtime verification.
- **Static analysis never proves a feature works:** Passing `scan` or `map` only summarizes static wiring evidence; real correctness requires runtime persistence checks.
- **Optional Playwright dependency:** Live `verify` requires Chromium (`npx playwright install chromium`); environments without browsers should use `--dry-run` or `--no-runtime`.

---

## Contributing & License

Contributions that improve context resolution, strengthen false-positive controls, or add verified benchmark cases are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [SECURITY.md](SECURITY.md), and [CHANGELOG.md](CHANGELOG.md).

Licensed under the [MIT License](LICENSE).
