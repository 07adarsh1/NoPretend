# Contributing to NoPretend

Thank you for helping improve NoPretend. Contributions that tighten false-positive controls, add verified benchmark cases, improve feature graph accuracy, or strengthen runtime safety are especially welcome.

## Development Setup

Requirements:

- Node.js `>= 22.0.0` (LTS; verified on Node 22 and Node 24)
- npm `>= 10`
- Optional: `npx playwright install chromium` (only required for live runtime verification tests)

```bash
npm install
npm run typecheck
npm run build
npm test
```

## Verification Gates Before Opening a Pull Request

Every pull request must pass all core checks locally:

```bash
npm run typecheck
npm run build
npm test
npm run eval
npm run eval:runtime
```

If you add or modify an AST detector rule:

1. Add both **true-positive** and **false-positive** cases in `tests/detectors/`.
2. Add independent labeled ground-truth cases in `evaluation/cases/labeled-cases.ts`.
3. Never treat suspicious syntax alone as proof of a broken production feature.
4. Keep severity (potential impact) separate from confidence (evidence strength).

## Ground Rules

- Never weaken default safety boundaries (`PLAN_ONLY` default for repairs, blocking production/destructive operations, `shell: false`, URL/network protections, `tracesSanitized: false` disclosure).
- Never send scanned repository source code to external network endpoints.
- Never fabricate precision, recall, or evaluation metrics.
- Preserve compatibility with existing CLI commands (`doctor`, `scan`, `map`, `explain`, `graph`, `report`, `verify`, `runtime-report`, `repair`, `repair-report`).

## License

By contributing, you agree that your contributions will be licensed under the MIT License in [LICENSE](./LICENSE).
