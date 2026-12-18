# External Repository Evaluation Methodology

NoPretend separates real-world external repository validation (`evaluation/external/`) from synthetic benchmark suites (`evaluation/cases/`, `evaluation/runtime/`).

## 1. Repository Selection & Licensing

All five evaluated external repositories are independently authored open-source Next.js/TypeScript applications under the **MIT License**:

| Category | Repository | License | Pinned Commit |
| --- | --- | --- | --- |
| SaaS Dashboard | [crawlseo/crawlseo](https://github.com/crawlseo/crawlseo) | MIT | `b990609` |
| E-commerce | [mohammadoftadeh/next-ecommerce-shopco](https://github.com/mohammadoftadeh/next-ecommerce-shopco) | MIT | `f360acb` |
| AI Chatbot | [jakobhoeg/nextjs-ollama-llm-ui](https://github.com/jakobhoeg/nextjs-ollama-llm-ui) | MIT | `79c53f4` |
| Project Management | [RicardoGEsteves/SprintEase](https://github.com/RicardoGEsteves/SprintEase) | MIT | `42c775d` |
| File Management | [DiegoLibonati/nexdrive](https://github.com/DiegoLibonati/nexdrive) | MIT | `ff726a4` |

### Separate Blind Holdout Set (Phase 5.1)

To test generalization independently without overfitting, 3 additional MIT-licensed repositories were cloned read-only and frozen **prior to** running scans; detector code was frozen before inspecting holdout findings (`evaluation/external/holdout-eval.ts`):

| Category | Repository | License | Pinned Commit |
| --- | --- | --- | --- |
| CRM / Marketing Ops | [builderz-labs/marketing-dashboard](https://github.com/builderz-labs/marketing-dashboard) | MIT | `2017436` |
| AI CRM | [soyenriquerocha/auto-crm](https://github.com/soyenriquerocha/auto-crm) | MIT | `d8c4666` |
| E-commerce Monorepo | [Blazity/enterprise-commerce](https://github.com/Blazity/enterprise-commerce) | MIT | `fda12d6` |

## 2. Read-Only Isolation Rules

- Repositories are cloned shallowly (`git clone --depth 1`) into `.external-repos/` (gitignored).
- No source files, lockfiles, or dependencies inside `.external-repos/` are installed, edited, or executed.
- All runtime, artifact, and evaluation outputs are written strictly outside the cloned repositories.

## 3. Ground-Truth Labeling & Metrics

- **Static Precision & False-Positive Rate:** Every finding reported by `RealityAuditEngine` across all 5 repos was manually inspected in source context and labeled as True Positive (`TP`, genuine unimplemented button, static replacement dataset, browser-local persistence without backend sync, or synchronous fake toast) or False Positive (`FP`, e.g., legitimate crawl rate-limit `setTimeout`, reusable `<SubmitButton type="submit">`, or wrapper-provided dropzone triggers). Precision = `TP / (TP + FP)`. Both per-finding (`FP / (TP + FP)`) and per-file (`FP / filesScanned`) rates are reported.
- **Static Recall:** Computed strictly over inspected ground-truth defects (`TP / (TP + FN)`). Exhaustive line-by-line review of all ~700 external source files is not claimed; recall scope is documented explicitly.
- **Feature Graph Relationship Accuracy:** Verifies presence of expected domain pages, API routes, and confirmed/inferred architectural connections per repository.
- **Runtime & Persistence Classification Accuracy:** Evaluated in non-destructive unstarted safety mode (`allowStartApp: false`), verifying NoPretend accurately classifies framework/environment, blocks unconfigured/destructive browser runs (`RUNTIME_BLOCKED`), and classifies persistence as `PERSISTENCE_UNVERIFIED` rather than fabricating backend confirmation.
- **Repair Verification Outcomes:** Verifies every generated repair proposal defaults to `PLAN_ONLY` and that running `RepairVerifier` when runtime checks are blocked reports `VERIFICATION_BLOCKED` rather than `RESOLVED`.
- **Performance:** Measures per-repository static scan wall-clock latency (`ms`), feature graph duration (`ms`), and process RSS/heap consumption (`MB`).
