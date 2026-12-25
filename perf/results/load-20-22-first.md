# Load test: load-20-22-first

2026-12-25T05:00:50.668Z, commit 3fba624 with uncommitted changes. 6 cores (Intel(R) Core(TM) i5-8400 CPU @ 2.80GHz), 16 GB, shared by the app, Postgres and this script.
Worker concurrency 20, workflow pool 22.

| People | Answers (failed) | First text, s (p50 / p95) | Gap, ms (p50 / p99) | Longest pause, s | Whole answer, s | Health check, ms (p50 / p95) | App CPU, cores | Postgres CPU, cores | App memory, MB | Connections | Jobs running / waiting | Other CPU, cores | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 2 (0) | 3.5 / 3.6 | 62 / 71 | 0.2 | 19.4 | 3 / 5 | 0.04 | 0.04 | 315 | 24 | 1 / 0 | 0.3 | holds |
| 10 | 20 (0) | 3.5 / 3.6 | 63 / 90 | 0.2 | 19.3 | 3 / 8 | 0.29 | 0.31 | 495 | 28 | 11 / 0 | 1.1 | holds |
| 25 | 50 (0) | 7.3 / 11.9 | 62 / 109 | 0.8 | 23.1 | 3 / 21 | 0.61 | 0.61 | 687 | 35 | 20 / 6 | 0.9 | first text 8.4 s late (p95) |
