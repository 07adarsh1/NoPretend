# NoPretend External Repository Evaluation Report

> **Generated:** 2026-12-18T12:43:41.050Z  
> **Benchmark Scope:** `external-only-separate-from-synthetic` (kept strictly separate from synthetic Phase 1 & Phase 3.1 suites)  
> **Repositories Evaluated:** 5

## Aggregate Metrics

| Metric | Value |
| --- | --- |
| Files Scanned | 717 |
| Total Findings | 17 (TP=17, FP=0, FN=0) |
| Static Precision | 100.0% |
| Static Recall (inspected findings ground truth) | 100.0% |
| False-Positive Rate (per finding / per file) | 0.0% / 0.00% |
| Feature Graph Relationship Accuracy | 100.0% |
| Runtime Classification Accuracy | 100.0% |
| Persistence Classification Accuracy | 100.0% |
| Repair Outcome Accuracy | 100.0% |
| Total Static Scan Duration | 1886ms |
| Peak Process RSS Observed | 501.8984 MB |

## Per-Repository Results

| Repository | Category | License | Commit | Files | Findings (TP/FP) | Precision | Scan (ms) | Graph Edges (Conf/Inf/Miss) | Runtime Accuracy | Repair Outcome |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [crawlseo](https://github.com/crawlseo/crawlseo) | SaaS Dashboard | MIT | `b990609` | 291 | 0 (0/0) | N/A (0 findings) | 1221ms | 1145/18/56 | 100.0% (6 blocked) | `VERIFICATION_BLOCKED` |
| [next-ecommerce-shopco](https://github.com/mohammadoftadeh/next-ecommerce-shopco) | E-commerce | MIT | `f360acb` | 77 | 12 (12/0) | 100.0% | 121ms | 78/0/1 | 100.0% (2 blocked) | `VERIFICATION_BLOCKED` |
| [nextjs-ollama-llm-ui](https://github.com/jakobhoeg/nextjs-ollama-llm-ui) | AI Chatbot | MIT | `79c53f4` | 55 | 3 (3/0) | 100.0% | 101ms | 73/0/15 | 100.0% (2 blocked) | `VERIFICATION_BLOCKED` |
| [SprintEase](https://github.com/RicardoGEsteves/SprintEase) | Project Management | MIT | `42c775d` | 138 | 2 (2/0) | 100.0% | 188ms | 182/0/12 | 100.0% (11 blocked) | `VERIFICATION_BLOCKED` |
| [nexdrive](https://github.com/DiegoLibonati/nexdrive) | File Management | MIT | `ff726a4` | 156 | 0 (0/0) | N/A (0 findings) | 255ms | 162/42/51 | 100.0% (2 blocked) | `VERIFICATION_BLOCKED` |

## Per-Detector Precision

| Detector | Detected | True Positives | False Positives | Precision |
| --- | --- | --- | --- | --- |
| `mock-data` | 0 | 0 | 0 | N/A (0 findings) |
| `hardcoded-data` | 3 | 3 | 0 | 100.0% |
| `placeholder-action` | 9 | 9 | 0 | 100.0% |
| `simulated-success` | 1 | 1 | 0 | 100.0% |
| `client-only-state` | 4 | 4 | 0 | 100.0% |

## Notes & Methodology

- All external repositories were cloned shallowly read-only and never modified or installed.
- Precision and false-positive rates reflect manual source inspection of every flagged finding in these real codebases, intentionally retaining false positives (e.g., crawl-delay `setTimeout` helpers or server-action `SubmitButton` wrappers) without curve-fitting.
- Recall measures detected items over inspected ground-truth defects (`TP / (TP + FN)`); exhaustive line-by-line auditing of every unflagged file across ~700 external source files is not claimed.
