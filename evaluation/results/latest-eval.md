# NoPretend Evaluation Benchmark Report

> **Timestamp:** 2026-12-18T12:18:08.053Z  
> **Status:** PASSED

## Overall Benchmark Metrics

| Metric | Value |
| --- | ---: |
| Total Labeled Cases | 54 (25 positive, 29 negative) |
| True Positives (TP) | 25 |
| True Negatives (TN) | 29 |
| False Positives (FP) | 0 |
| False Negatives (FN) | 0 |
| Precision | 100.0% |
| Recall | 100.0% |

## Results Grouped by Detector

| Detector | Cases | TP | TN | FP | FN | Precision | Recall |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `mock-data` | 12 | 5 | 7 | 0 | 0 | 100.0% | 100.0% |
| `hardcoded-data` | 12 | 5 | 7 | 0 | 0 | 100.0% | 100.0% |
| `placeholder-action` | 12 | 7 | 5 | 0 | 0 | 100.0% | 100.0% |
| `simulated-success` | 9 | 4 | 5 | 0 | 0 | 100.0% | 100.0% |
| `client-only-state` | 9 | 4 | 5 | 0 | 0 | 100.0% | 100.0% |

## Demo Fixture Regression Checks

| Fixture | Status | Findings | Baseline | Missing Expected | Unexpected |
| --- | --- | ---: | ---: | ---: | ---: |
| `suspicious-app` | PASS | 19 | 19 | 0 | 0 |
| `legitimate-app` | PASS | 0 | 0 | 0 | 0 |

## Limitations

- Precision and recall metrics reflect performance on the curated 54-case synthetic evaluation benchmark and two sample fixtures only; they do not establish production accuracy on unseen real-world repositories.
- Static analysis inspects TypeScript/JavaScript ASTs without executing runtime network requests, state stores, or database queries.
- Cross-file persistence tracing is currently bounded to 1-hop imported helpers and prop callbacks within components.
