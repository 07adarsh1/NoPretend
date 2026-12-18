# Changelog

All notable changes to NoPretend are documented in this file.

## [0.1.0] - 2026-12-18

### Phase 5 — Open Source Productization & Real-World Validation
- Added `nopretend doctor` non-destructive unified diagnostic (`DoctorEngine`, terminal/Markdown/JSON reporting) supporting `--static-only`, `--dry-run`, `--no-runtime`, `--base-url`, and `--output`.
- Added external repository evaluation harness (`npm run eval:external`) benchmarking 5 permissively licensed (MIT) React/Next.js repositories across SaaS Dashboard, E-commerce, AI Chatbot, Project Management, and File Management categories.
- Upgraded `zod` to `4.6.7` (`0` production runtime vulnerabilities in `npm audit --omit=dev`).
- Verified npm `.tgz` packaging (`files`, `bin`, optional Playwright compatibility) and `skills/nopretend/SKILL.md` installation via `npx skills` CLI for Codex, Claude Code, and Cursor.
- Added MIT `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, GitHub issue/PR templates, GitHub Actions CI, and comprehensive `README.md`.

### Phase 4 — AI Repair Intelligence
- Added `RepairPlanner`, `RootCauseAnalyzer`, `RepairApprovalManager` (`PLAN_ONLY` default), `ChangeMonitor` (Git worktree isolation & uncommitted-work protection), `RepairExecutor`, and `RepairVerifier` (`RESOLVED`, `PARTIALLY_RESOLVED`, `UNRESOLVED`, `REGRESSION_INTRODUCED`, `VERIFICATION_BLOCKED`).
- Added `nopretend repair` and `nopretend repair-report` CLI commands.

### Phase 3 & 3.1 — Runtime Reality Engine & Safety Hardening
- Added Playwright browser verification (`RuntimeRealityEngine`, `EnvironmentPreflight`, `ScenarioPlanner`, `BrowserRunner`, `NetworkMonitor`, `PersistenceVerifier`, `EvidenceCollector`, `RuntimeClassifier`).
- Enforced environment safety blocks, `shell: false` process spawning, SSRF/private-network guards, evidence-based HTTP/mock/persistence levels, and secret redaction with explicit trace privacy disclosure (`tracesSanitized: false`).
- Added `nopretend verify`, `nopretend runtime-report`, and 10 independent runtime evaluation cases (`npm run eval:runtime`).

### Phase 2 — Feature Reality Map
- Added feature discovery, node extraction, relationship mapping (`CONFIRMED_STATIC`, `INFERRED_STATIC`, `MISSING_EVIDENCE`, `RUNTIME_UNVERIFIED`), and deterministic Graph IR.
- Added `nopretend map`, `nopretend explain`, `nopretend graph`, and `nopretend report` CLI commands.

### Phase 1 & 1.1 — Reality Audit Engine & Benchmark
- Implemented 5 AST-based static detectors (mock data, hardcoded data, placeholder actions, simulated success, client-only state) with severity/confidence separation and 54 labeled evaluation cases (`npm run eval`).
