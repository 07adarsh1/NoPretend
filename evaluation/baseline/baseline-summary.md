# Phase 1.1 Baseline Snapshot

Captured prior to Phase 1.1 reliability and reporting improvements.

- **Typecheck (`npm run typecheck`):** Passed (0 errors)
- **Production Build (`npm run build`):** Passed
- **Automated Tests (`npm test`):** 6 test files passed, 22/22 tests passed
- **`fixtures/suspicious-app` (`evaluation/baseline/suspicious-app.json`):**
  - Files scanned: `14`
  - Total findings: `19` (`critical: 2`, `high: 15`, `medium: 2`, `low: 0`)
  - By classification: `MOCKED: 5`, `HARDCODED: 5`, `PLACEHOLDER: 6`, `CLIENT_ONLY: 2`, `SUSPICIOUS: 1`, `UNVERIFIED: 0`
- **`fixtures/legitimate-app` (`evaluation/baseline/legitimate-app.json`):**
  - Files scanned: `12` (ignored `2` test files, `1` demo file)
  - Total findings: `0`
