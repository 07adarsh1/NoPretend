# Benchmarks & Independent Evaluation

NoPretend separates **synthetic controlled benchmarks** (used for deterministic unit regression checking) from **external open-source repository benchmarks** and an **untuned blind holdout evaluation**.

> **Important Scope Notice:** External runtime and repair evaluations were conducted against unstarted external repositories (`allowStartApp: false`), meaning those checks measure **environment safety, preflight blocking, and `VERIFICATION_BLOCKED` enforcement**—not live end-to-end execution of third-party application backends. No universal production accuracy is claimed.

---

## 1. Synthetic Evaluation Suites (Reproducible Offline)

### Static Benchmark (`npm run eval`)

54 synthetic TypeScript/React cases ([`evaluation/cases/labeled-cases.ts`](../evaluation/cases/labeled-cases.ts)) plus bundled fixtures (`fixtures/suspicious-app` and `fixtures/legitimate-app`):

- **Aggregate Synthetic Static Result:** `54/54` (`TP=25`, `TN=29`, `FP=0`, `FN=0`, Precision `100.0%`, Recall `100.0%`)
- **Fixtures:** `suspicious-app` = `19` findings; `legitimate-app` = `0` findings

| Detector | Cases | TP | TN | FP | FN | Precision | Recall |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `mock-data` | 12 | 5 | 7 | 0 | 0 | 100.0% | 100.0% |
| `hardcoded-data` | 12 | 5 | 7 | 0 | 0 | 100.0% | 100.0% |
| `placeholder-action` | 12 | 7 | 5 | 0 | 0 | 100.0% | 100.0% |
| `simulated-success` | 9 | 4 | 5 | 0 | 0 | 100.0% | 100.0% |
| `client-only-state` | 9 | 4 | 5 | 0 | 0 | 100.0% | 100.0% |

*Disclaimer: Synthetic cases measure controlled rule behavior and do not represent real-world precision.*

### Runtime Verification Benchmark (`npm run eval:runtime`)

10 controlled Playwright scenarios ([`evaluation/runtime-benchmark.ts`](../evaluation/runtime-benchmark.ts)) against the local HTTP fixture server: **10/10 (`100.0%`)** covering real persistence readback, route/SW mock detection, `localStorage`-only persistence failure, UI-only file preview failure, and blocked unknown/production/unauthorized runs.

---

## 2. External Development Set (5 Pinned MIT Repositories, Phase 5 -> Phase 5.1)

5 independently developed MIT-licensed Next.js/TypeScript repositories (`717` files) scanned read-only with zero modifications or dependency installs ([`evaluation/external/ADJUDICATION.md`](../evaluation/external/ADJUDICATION.md)):

| Category | Repository (MIT, Commit) | Files | Phase 5 Baseline (TP/FP, Prec.) | Phase 5.1 Updated (TP/FP, Prec.) | Graph Edges (Conf/Inf/Miss) |
| --- | --- | --- | --- | --- | --- |
| SaaS Dashboard | `crawlseo/crawlseo` (`b990609`) | 291 | 12 (`0 / 12`, 0.0%) | **0 (`0 / 0`, N/A)** | `1145 / 18 / 56` |
| E-commerce | `mohammadoftadeh/next-ecommerce-shopco` (`f360acb`) | 77 | 12 (`12 / 0`, 100.0%) | **12 (`12 / 0`, 100.0%)** | `78 / 0 / 1` |
| AI Chatbot | `jakobhoeg/nextjs-ollama-llm-ui` (`79c53f4`) | 55 | 7 (`3 / 4`, 42.9%) | **3 (`3 / 0`, 100.0%)** | `73 / 0 / 15` |
| Project Management | `RicardoGEsteves/SprintEase` (`42c775d`) | 138 | 3 (`2 / 1`, 66.7%) | **2 (`2 / 0`, 100.0%)** | `182 / 0 / 12` |
| File Management | `DiegoLibonati/nexdrive` (`ff726a4`) | 156 | 0 (`0 / 0`, N/A) | **0 (`0 / 0`, N/A)** | `162 / 42 / 51` |
| **Aggregate** | **5 repositories** | **717** | **34 (`17 / 17`, 50.0%)** | **17 (`17 / 0`, 100.0%)** | **`1640 / 60 / 135`** |

- **Per-Detector Precision (Phase 5.1, adjudicated set):** `hardcoded-data` `100.0%` (`3/3`), `placeholder-action` `100.0%` (`9/9`), `simulated-success` `100.0%` (`1/1`), `client-only-state` `100.0%` (`4/4`), `mock-data` `N/A` (`0` detected).
- **Important Caveat:** Findings on this 5-repo set were manually adjudicated after Phase 5, and detector context improvements were designed directly from those error patterns (`50.0% -> 100.0%`). Therefore this set measures **error-fix effectiveness**, not unseen generalization.

---

## 3. Blind Holdout Evaluation (3 Unseen MIT Repositories, Untuned)

To test real-world generalization honestly, detectors were **frozen before inspecting any code or findings** across 3 additional MIT-licensed repositories (`493` files; [`evaluation/external/holdout-eval.ts`](../evaluation/external/holdout-eval.ts)):

| Category | Repository (MIT, Commit) | Files | Findings (TP / FP) | Holdout Precision | FPR / File |
| --- | --- | --- | --- | --- | --- |
| CRM / Marketing Ops | `builderz-labs/marketing-dashboard` (`2017436`) | 153 | 2 (`0 / 2`) | 0.0% | 1.31% |
| AI CRM | `soyenriquerocha/auto-crm` (`d8c4666`) | 76 | 1 (`1 / 0`) | 100.0% | 0.00% |
| E-commerce Monorepo | `Blazity/enterprise-commerce` (`fda12d6`) | 264 | 7 (`1 / 6`) | 14.3% | 2.27% |
| **Blind Holdout Total** | **3 repositories** | **493** | **10 (`2 / 8`)** | **20.0%** | **1.62%** |

The blind holdout caught genuine unwired UI controls (`Header.tsx:41` notification bell button in `auto-crm`; newsletter `<Button type="submit">` outside any `<form>` in `enterprise-commerce`) while exposing four real-world generalization gaps:

1. Bare non-relative `tsconfig` `baseUrl` monorepo imports (`import { submitReview } from "app/actions/..."`).
2. External HTML5 `<Button form="formId" type="submit">` bindings outside JSX `<form>` trees.
3. Imperative DOM selectors (`document.querySelector(".burger").addEventListener("click", ...)`) in standalone inline scripts.
4. UI-only `useEffect` clock/resize/toast stores (`setLastSync`, `setViewport`, `useToast`).
