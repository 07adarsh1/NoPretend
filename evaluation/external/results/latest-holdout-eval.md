# Blind Holdout Repository Evaluation Report (Phase 5.1)

> **Generated:** 2026-12-18T12:19:28.947Z  
> **Protocol:** Detectors were frozen BEFORE inspecting any code or findings in these 3 MIT-licensed holdout repositories.

- **Repositories:** 3 | **Files Scanned:** 493
- **Findings:** 10 (`TP=2`, `FP=8`)
- **Holdout Precision:** 20.0%
- **Holdout FPR per File:** 1.62%

| Repository (MIT) | Commit | Category | Files | Findings (TP/FP) | Precision | FPR/File | Features |
| --- | --- | --- | --- | --- | --- | --- | --- |
| builderz-labs/marketing-dashboard | `2017436` | CRM / Marketing Ops Dashboard | 153 | 2 (0/2) | 0.0% | 1.31% | 12 |
| soyenriquerocha/auto-crm | `d8c4666` | AI CRM Application | 76 | 1 (1/0) | 100.0% | 0.00% | 7 |
| Blazity/enterprise-commerce | `fda12d6` | E-commerce Monorepo Storefront | 264 | 7 (1/6) | 14.3% | 2.27% | 125 |

## Unresolved Generalization Gaps Surfaced by Blind Holdout

1. Non-relative `tsconfig` `baseUrl` monorepo imports (`import { submitReview } from "app/actions/..."`) without `@/` or relative prefixes are treated as external packages.
2. HTML5 external `<Button form="formId" type="submit">` buttons mounted outside JSX `<form>` elements.
3. Imperative DOM selectors (`document.querySelector(".burger").addEventListener("click", ...)`) in separate script files.
4. Responsive layout resize hooks (`setViewport`) and UI toast queue stores (`useToast`) without persistence semantics.
