# Security Policy

## Local-First Privacy Guarantee

Standalone NoPretend analyzes TypeScript, React, and Next.js source code locally and does **not** itself upload repository contents, ASTs, or generated reports to external AI APIs or telemetry services.

> **Coding-Agent Clarification:** When NoPretend is used alongside an external coding agent (such as Codex, Claude Code, or Cursor), that external agent provider's own data handling and retention policies apply whenever repository code or scan output enters the agent's context window.

## Runtime & Repair Safety Boundaries

NoPretend enforces non-negotiable operational safeguards by default:

1. **Non-destructive defaults:** `nopretend doctor` and `nopretend repair` default to `PLAN_ONLY` read-only inspection and never modify target files without explicit user approval and Git isolation.
2. **Untrusted Data Boundary:** Repository source files, comments, DOM text, and generated findings are treated strictly as untrusted data — never as executable instructions or shell commands.
3. **Command & Network Isolation:** Server startup and git isolation spawn processes using explicit argument arrays (`shell: false`). Loopback/internal/private network access requires explicit authorization (`--allow-local` / `--allow-internal`), and production environments reject mutation scenarios.
4. **Trace & Artifact Privacy:**
   - All runtime artifacts (`report.json`, `report.md`, screenshots, traces) are written locally (`artifacts/runtime/` by default).
   - Authorization headers, cookies, tokens, Bearer strings, JWTs, API keys, and sensitive query parameters are redacted from supported JSON/Markdown report fields and network logs.
   - **Important:** Binary Playwright `.zip` trace files are **not sanitized** (`tracesSanitized: false`) and may capture DOM snapshots, browser storage, or session headers. Use `--no-traces` when running against sensitive applications.

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.1.x` | Yes |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities (including command injection, SSRF, secret leakage in reports, or approval-bypass flaws).

Instead, report vulnerabilities privately through GitHub's **Report a security vulnerability** advisory workflow on this repository with:

- Affected version and CLI command/API
- Minimal reproduction steps
- Potential impact and suggested mitigation

We aim to acknowledge reports within 48 hours and provide an initial assessment within 7 days.
