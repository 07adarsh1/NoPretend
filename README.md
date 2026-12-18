# NoPretend

> **Find out what's real in your AI-built application.**

NoPretend is a local-first static analyzer, feature architecture mapper, Playwright runtime verifier, and approval-gated repair planner for React, Next.js, and TypeScript apps. It flags features that look finished in UI demos but are actually backed by hardcoded arrays, fake `setTimeout` confirmations, dead buttons, mocked auth endpoints, or client-only state.

> **10-Second Summary:** Run `nopretend doctor .` locally (no external AI API required) to reconstruct your app's features (`UI -> Handler -> API -> DB`), catch mock/client-only/placeholder stubs, plan safe Playwright runtime checks, and generate `PLAN_ONLY` repair proposals without touching your code.

---

## Why NoPretend?

AI coding assistants routinely generate polished TypeScript/React interfaces that pass `tsc` and build cleanly while leaving real wiring incomplete:

- **Hardcoded dashboards & catalogs** rendered from static arrays (`newArrivalsData`, `revenueChartData`) instead of API/DB queries.
- **Placeholder actions** (`<Button type="button">Go to Checkout</Button>`, empty `onClick`, or `console.log`-only handlers).
- **Simulated success flows** (`setTimeout` generating synthetic `TXN-...` IDs or `toast.success(...)` without a payment SDK or API call).
- **Client-only mutations** (profile forms or file uploads updating only `useState`, Redux, or `URL.createObjectURL` with no persistence readback).
- **Mocked API routes** returning static tokens or stub payloads without credential checks or database queries.

NoPretend is **not** a generic linter, security scanner, or TODO counter. It combines TypeScript AST inspection, cross-layer feature graphing, and optional Playwright runtime verification while keeping code private and untouched by default.

---

## Quick Demonstration

Running the unified non-destructive diagnostic on the built-in multi-layer fixture (`npm run doctor -- ./fixtures/reality-map-app`):

```text
NoPretend Doctor v0.1.0 (default-non-destructive)
Target: D:\DataThread\fixtures\reality-map-app
Static: 7 finding(s) across 29 file(s) | Features: 10 (confirmed=51, inferred=0, missing=8) | Repair Plans: 7 (PLAN_ONLY)
Runtime Preflight: env=unknown, framework=node-http, playwright=ready, baseUrl=unset

Feature: Checkout Page [feature:checkout-page] (confirmed=4, missing=1, findings=1)
  - [CRITICAL MOCKED] NP-SIM-003 at src/components/checkout/CheckoutPanel.tsx:10 — Payment/checkout handler "handleCheckout" simulates payment completion with a locally generated transaction/order ID without calling Stripe, a payment SDK, or a backend checkout endpoint.
  - [SCENARIO BLOCKED] scen:checkout-page:form_submission (FORM_SUBMISSION, risk=destructive) — No authorized base URL configured (--base-url). Unknown environment restricts mutation scenarios by default. Payment/checkout operation blocked by default to prevent real financial charges.
  - [REPAIR PLAN_ONLY] repair:checkout-page (risk=critical, cause=HYPOTHESIS)
```

Real browser verification (`nopretend verify ./fixtures/reality-map-app --feature "profile update" --base-url http://127.0.0.1:4173 --allow-local --allow-start --start-command "node server.mjs" --no-traces`) independently verifies persistence across reload (`API_READBACK_CONFIRMED`, `NON_INTERCEPTED_HTTP`):

![NoPretend verified profile update screenshot](docs/assets/profile-update-verified.png)

---

## Installation

### Requirements

- **Node.js:** `>= 18.18.0`
- **Playwright (optional):** Declared as an `optionalDependency` for live browser verification (`nopretend verify`).

### Install CLI

```bash
# Project-local dev dependency (full features including Playwright if supported):
npm install -D nopretend

# Static analysis & mapping only (skips optional Playwright dependency):
npm install -D nopretend --omit=optional

# Optional Chromium binary for live runtime verification:
npx playwright install chromium
```

### Install Agent Skill (Codex, Claude Code, Cursor)

NoPretend includes a canonical Agent Skill at [`skills/nopretend/SKILL.md`](skills/nopretend/SKILL.md), tested with `npx skills` (`skills@1.11.0`):

```bash
# Codex & Cursor (installs into .agents/skills/nopretend/SKILL.md):
npx --yes skills add ./skills/nopretend --skill nopretend --agent codex cursor -p --copy -y

# Claude Code (installs into .claude/skills/nopretend/SKILL.md):
npx --yes skills add ./skills/nopretend --skill nopretend --agent claude-code -p --copy -y
```

See [docs/skills-installation.md](docs/skills-installation.md) for updating, uninstalling, verified agent paths, example prompts, and safety boundaries.

---

## Quick-Start Commands

```bash
# 1. Unified non-destructive reality diagnostic across static, graph, preflight, and PLAN_ONLY repairs
nopretend doctor ./my-app
nopretend doctor ./my-app --no-runtime --format markdown --output ./nopretend-doctor.md

# 2. Static reality audit only (terminal summary + JSON + Markdown)
nopretend scan ./my-app
nopretend scan ./my-app --format json --severity high

# 3. Phase 2 Feature Reality Map & Graph IR
nopretend map ./my-app
nopretend explain --feature "profile update" ./my-app
nopretend graph ./my-app --format json

# 4. Phase 3 / 3.1 Runtime Verification (dry-run never launches a browser)
nopretend verify ./my-app --dry-run
nopretend verify ./my-app --feature "profile update" --base-url http://127.0.0.1:3000 --allow-local --no-traces
nopretend runtime-report ./artifacts/runtime/report.json

# 5. Phase 4 Approval-Gated Repair Planning (always defaults to PLAN_ONLY)
nopretend repair ./my-app --plan
nopretend repair ./my-app --feature "profile update" --plan
nopretend repair ./my-app --apply <repair-id> --approve <repair-id> --confirm-sensitive
```

When running directly from this repository during development:

```bash
npm run doctor -- ./fixtures/reality-map-app
npm run scan -- ./fixtures/suspicious-app
npm run map -- ./fixtures/reality-map-app
npm run verify -- ./fixtures/reality-map-app --dry-run
npm run repair -- ./fixtures/reality-map-app --plan
```

---

## Feature List

- **5 AST-Based Static Detectors:** Mock data & stub API endpoints, hardcoded stats/product catalogs/charts, placeholder buttons & dead handlers, simulated `setTimeout`/payment confirmations, and client-only state/upload mutations — with explicit separation between **severity** (impact) and **confidence** (evidence strength).
- **Deterministic Feature Reality Map (`Graph IR v1.0.0`):** Groups pages, components, forms, handlers, API clients, routes, services, and database models/operations into feature slices with `CONFIRMED_STATIC`, `INFERRED_STATIC`, `MISSING_EVIDENCE`, and `RUNTIME_UNVERIFIED` edge statuses.
- **Playwright Runtime Reality Engine (`v1.1.0`):** Distinguishes `NON_INTERCEPTED_HTTP`, `MOCKED_RESPONSE` (Playwright route interception, MSW, Service Workers), and `BACKEND_ORIGIN_UNVERIFIED`, plus `DATABASE_READBACK_CONFIRMED`, `API_READBACK_CONFIRMED`, `UI_PERSISTED_AFTER_RELOAD`, and `PERSISTENCE_UNVERIFIED`.
- **Approval-Gated Repair Intelligence (`v1.0.0`):** Groups findings into `PLAN_ONLY` proposals, distinguishes root-cause `HYPOTHESIS` vs `CORROBORATED_STATIC_AND_RUNTIME`, isolates edits inside temporary Git worktrees, protects uncommitted user modifications, and refuses to mark findings `RESOLVED` when runtime verification is blocked.
- **Non-Destructive `doctor` Command:** Surfaces static findings, feature graph coverage, blocked/unverified runtime scenarios, and pending repair plans in one view without ever mutating code or launching unauthorized commands.

---

## Architecture

```text
src/
├── cli/         # Commander CLI (doctor, scan, map, explain, graph, report, verify, runtime-report, repair, repair-report)
├── config/      # Configuration defaults, loader, suppression matching
├── detectors/   # 5 TypeScript AST detectors (mock, hardcoded, placeholder, simulated-success, client-only)
├── scanner/     # File discovery, role classification, project index, deduplication
├── graph/       # Feature discovery, node extractor, relationship mapper, Graph IR engine
├── runtime/     # Safety preflight, scenario planner, Playwright runner, network & persistence verifiers, evidence collector
├── repair/      # Root-cause analyzer, planner, approval gates, Git worktree change monitor, executor, verifier
├── doctor/      # Unified non-destructive orchestrator (DoctorEngine)
├── reporters/   # Terminal, JSON, and Markdown reporters across static, graph, runtime, repair, and doctor modes
└── types/       # Zod schemas and TypeScript contracts (Zod v4)
```

---

## Example Reality Report Excerpt

```text
NoPretend Runtime Reality Engine v0.1.0 (LIVE)
Target: D:\DataThread\fixtures\reality-map-app
Environment: local | Framework: node-http | Base URL: http://127.0.0.1:4173 | Playwright: ready

Summary (1 scenario(s) in 5029ms): PASS=1 FAIL=0 BLOCKED=0 UNVERIFIED=0 SKIPPED=0

  [RUNTIME_PASS] scen:profile-update-page:refresh_persistence (Profile Update Page)
    Result: Scenario assertions passed using NON_INTERCEPTED_HTTP observation in this environment. Persistence level: API_READBACK_CONFIRMED. Passing does not prove universal production correctness.
    Network: GET http://127.0.0.1:4173/api/profile -> 200 (NON_INTERCEPTED_HTTP); PATCH http://127.0.0.1:4173/api/profile -> 200 (NON_INTERCEPTED_HTTP); GET http://127.0.0.1:4173/api/profile -> 200 (NON_INTERCEPTED_HTTP); GET http://127.0.0.1:4173/api/profile -> 200 (NON_INTERCEPTED_HTTP)
```

---

## Runtime Safety & Privacy

- **Zero External Code Transmission:** Static and graph analyses run 100% locally via the TypeScript Compiler API.
- **No Shell String Execution:** Server startup and Git worktree operations execute explicit binaries/arguments with `shell: false`.
- **Default Environment & Network Blocking:** Unknown and production environments block mutation and payment scenarios (`RUNTIME_BLOCKED`). Loopback and private LAN URLs require explicit `--allow-local` / `--allow-internal` flags.
- **Secret Redaction & Trace Disclosure:** `Authorization`, `Cookie`, `Set-Cookie`, `x-api-key`, Bearer/JWT strings, and sensitive URL query params are stripped from structured JSON/Markdown logs. **Binary Playwright `.zip` trace files are NOT sanitized (`tracesSanitized: false`)** — disable them with `--no-traces` on sensitive apps.
- **Non-Destructive Defaults:** Neither `doctor`, `scan`, `map`, `verify`, nor `repair --plan` modifies application files.

See [SECURITY.md](SECURITY.md) for the full threat model and reporting process.

---

## Benchmark Methodology & Observed Results

NoPretend strictly separates **synthetic controlled benchmarks** from **real-world external repository evaluations**.

### 1. Synthetic Evaluation Suites (Reproducible Offline)

- **Static Benchmark (`npm run eval`):** 54 independently labeled cases (`evaluation/cases/labeled-cases.ts`) across all 5 detectors + `fixtures/suspicious-app` and `fixtures/legitimate-app`:
  - **Result:** `TP=25`, `TN=29`, `FP=0`, `FN=0`, Precision `100.0%`, Recall `100.0%`; `suspicious-app` = `19` findings, `legitimate-app` = `0` findings.
- **Runtime Benchmark (`npm run eval:runtime`):** 10 live/safety runtime cases (`evaluation/runtime-benchmark.ts`) covering real backend persistence, Playwright route mocking, Service Worker responses, `localStorage`-only persistence, UI-only file preview, blocked unknown/production/destructive runs, and unauthorized server startup:
  - **Result:** `10/10` (`100.0%`).

### 2. External Open-Source Repository Evaluation (`npm run eval:external`)

Evaluated read-only across **5 independently developed MIT-licensed Next.js/TypeScript repositories** (`717` total files scanned; zero edits or dependency installations inside evaluated repos). Baseline findings, adjudications, and methodology are preserved in [`evaluation/external/ADJUDICATION.md`](evaluation/external/ADJUDICATION.md), [`evaluation/external/baseline-phase5.json`](evaluation/external/baseline-phase5.json), and [`evaluation/external/METHODOLOGY.md`](evaluation/external/METHODOLOGY.md).

#### Before-and-After Summary (Phase 5 -> Phase 5.1)

| Category | Repository (MIT) | Files | Phase 5 Baseline (TP/FP, Prec.) | Phase 5.1 Updated (TP/FP, Prec.) | Scan Time | Graph Edges (Conf / Inf / Miss) |
| --- | --- | --- | --- | --- | --- | --- |
| SaaS Dashboard | `crawlseo/crawlseo` (`b990609`) | 291 | 12 (`0 / 12`, 0.0%) | **0 (`0 / 0`, N/A)** | 1345 ms | `1145 / 18 / 56` |
| E-commerce | `mohammadoftadeh/next-ecommerce-shopco` (`f360acb`) | 77 | 12 (`12 / 0`, 100.0%) | **12 (`12 / 0`, 100.0%)** | 350 ms | `78 / 0 / 1` |
| AI Chatbot | `jakobhoeg/nextjs-ollama-llm-ui` (`79c53f4`) | 55 | 7 (`3 / 4`, 42.9%) | **3 (`3 / 0`, 100.0%)** | 268 ms | `73 / 0 / 15` |
| Project Management | `RicardoGEsteves/SprintEase` (`42c775d`) | 138 | 3 (`2 / 1`, 66.7%) | **2 (`2 / 0`, 100.0%)** | 508 ms | `182 / 0 / 12` |
| File Management | `DiegoLibonati/nexdrive` (`ff726a4`) | 156 | 0 (`0 / 0`, N/A) | **0 (`0 / 0`, N/A)** | 558 ms | `162 / 42 / 51` |

- **Phase 5.1 Aggregate External Metrics (`717` files, `3029 ms` scan total, `478.08 MB` peak RSS):**
  - Static Precision: **`100.0%`** (`TP=17`, `FP=0`, `FN=0` over adjudicated dev set; up from `50.0%` baseline)
  - False-Positive Rate: **`0.0%` per finding** / **`0.00%` per file** (down from `50.0%` per finding / `2.37%` per file)
  - Per-Detector Precision: `hardcoded-data` **`100.0%`** (`3/3`), `placeholder-action` **`100.0%`** (`9/9`), `simulated-success` **`100.0%`** (`1/1`), `client-only-state` **`100.0%`** (`4/4`), `mock-data` `N/A` (`0/0` findings)
  - Feature Graph, Runtime (unstarted preflight safety), Persistence (unstarted), and Repair (`PLAN_ONLY` / `VERIFICATION_BLOCKED`) Accuracy: **`100.0%`**

### 3. Blind Holdout External Evaluation (Untuned)

To measure generalization without overfitting, NoPretend's detectors were **frozen before inspecting code or findings** across **3 additional MIT-licensed Next.js repositories** (`493` files; see [`evaluation/external/results/latest-holdout-eval.md`](evaluation/external/results/latest-holdout-eval.md)):

| Category | Repository (MIT) | Commit | Files | Findings (TP / FP) | Holdout Precision | FPR / File |
| --- | --- | --- | --- | --- | --- | --- |
| CRM / Marketing Ops | `builderz-labs/marketing-dashboard` | `2017436` | 153 | 2 (`0 / 2`) | 0.0% | 1.31% |
| AI CRM | `soyenriquerocha/auto-crm` | `d8c4666` | 76 | 1 (`1 / 0`) | 100.0% | 0.00% |
| E-commerce Monorepo | `Blazity/enterprise-commerce` | `fda12d6` | 264 | 7 (`1 / 6`) | 14.3% | 2.27% |

- **Blind Holdout Aggregate (`493` files):** `10` findings (`TP=2`, `FP=8`), **`20.0%` holdout precision**, **`1.62%` false-positive rate per file**. NoPretend caught genuine un-wired UI actions (an un-wired notification bell button in `auto-crm` and a `<Button type="submit">` outside `<form>` in `enterprise-commerce`), while exposing 4 real-world generalization gaps listed below.

---

## Known Limitations

- **Unseen monorepo path resolution & HTML patterns (surfaced by Blind Holdout):**
  - Bare non-relative `tsconfig` `baseUrl` imports (e.g. `import { submitReview } from "app/actions/..."`) are treated as external packages rather than resolved transitively.
  - External HTML5 `<Button form="formId" type="submit">` bindings outside JSX `<form>` elements can still trigger `NP-ACT-006`.
  - Imperative DOM event wiring (`document.querySelector(".burger").addEventListener("click", ...)`) in separate scripts and purely visual `useEffect` clock/resize/toast stores (`setLastSync`, `setViewport`) can still produce false positives (`1.62%` FPR per file observed on the blind holdout set).
- **Multi-hop static bounds:** Cross-file persistence resolution propagates up to 4 hops (`export` chains, ORMs, AI SDK hooks, enclosing `fetch` callbacks); dynamic DI or runtime-only handlers remain `INFERRED_STATIC` / `MISSING_EVIDENCE` until verified at runtime.
- **Unstarted apps cannot prove persistence:** Without an authorized running server URL, NoPretend refuses to guess live persistence (`RUNTIME_BLOCKED` / `PERSISTENCE_UNVERIFIED`).
- **Optional Playwright availability:** Live `verify` requires Chromium (`npx playwright install chromium`); CI environments without browsers should use `--dry-run` or `--no-runtime`.
- **No arbitrary trust scores:** NoPretend refuses to assign scalar percentage health scores or claim a feature is production-ready from static inspection alone.

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [SECURITY.md](SECURITY.md), and [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
