# Performance run: fo-w4

2026-12-21T08:09:21.157Z · commit af524c2 (uncommitted changes) · quick run · 4 min

Machine: Intel(R) Core(TM) i5-8400 CPU @ 2.80GHz, 6 threads, 16 GB, load 2.63 5.85 10.01 at the start. Headless Chromium, 1280×800, production build on localhost (HTTP/1.1). CPU throttling is Chrome's simulation (`Emulation.setCPUThrottlingRate`). Times in ms unless stated. See perf/README.md for what each metric means. Noise: the median's difference between two runs of the same code (perf/results/noise.json); a change smaller than that (or 5%) is not real; "–" for counts (rare events: trust them only for large changes).

## Headlines

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| switch: t4 complete | 1x | 4 | 52.9 | 53.7 | 36.3 | 53.7 | ms | 0.1% |
| switch: t4 first paint | 1x | 4 | 19.3 | 20.1 | 2.5 | 20.1 | ms | 0.0% |
| switch: t30 complete | 1x | 4 | 38.4 | 56.7 | 37.6 | 56.7 | ms | 0.2% |
| switch: t30 first paint | 1x | 4 | 4.7 | 21.6 | 4.0 | 21.6 | ms | 2.4% |
| switch: t200 complete | 1x | 3 | 48.1 | 50.3 | 47.3 | 50.3 | ms | 0.1% |
| switch: t200 first paint | 1x | 3 | 14.5 | 16.6 | 13.7 | 16.6 | ms | 1.0% |
| switch: t200 script (CDP) | 1x | 3 | 11.6 | 17.4 | 11.5 | 17.4 | ms | 0.1% |
| switch: t1000 complete | 1x | 2 | 48.3 | 55.8 | 48.3 | 55.8 | ms | 0.8% |
| switch: t1000 first paint | 1x | 2 | 10.6 | 14.5 | 10.6 | 14.5 | ms | 1.0% |
| switch: t1000 script (CDP) | 1x | 2 | 13.3 | 26.4 | 13.3 | 26.4 | ms | 1.1% |
| switch: t4 complete | 4x | 2 | 107 | 108 | 107 | 108 | ms | 0.2% |
| switch: t4 first paint | 4x | 2 | 4.5 | 13.9 | 4.5 | 13.9 | ms | **11.7% noisy** |
| switch: t30 complete | 4x | 2 | 112 | 130 | 112 | 130 | ms | 4.2% |
| switch: t30 first paint | 4x | 2 | 3.8 | 17.4 | 3.8 | 17.4 | ms | **5.5% noisy** |
| switch: t200 complete | 4x | 2 | 110 | 136 | 110 | 136 | ms | 5.0% |
| switch: t200 first paint | 4x | 2 | 7.9 | 15.2 | 7.9 | 15.2 | ms | 1.2% |
| switch: t200 script (CDP) | 4x | 2 | 54.2 | 66.5 | 54.2 | 66.5 | ms | **5.4% noisy** |
| switch: t1000 complete | 4x | 2 | 179 | 209 | 179 | 209 | ms | 1.6% |
| switch: t1000 first paint | 4x | 2 | 4.3 | 16.4 | 4.3 | 16.4 | ms | 0.9% |
| switch: t1000 script (CDP) | 4x | 2 | 60.4 | 75.6 | 60.4 | 75.6 | ms | 1.3% |
| first-open: t30 complete | 1x | 1 | 93.9 | 93.9 | 93.9 | 93.9 | ms | – |
| first-open: t30 script (CDP) | 1x | 1 | 52.4 | 52.4 | 52.4 | 52.4 | ms | – |
| first-open: t200 complete | 1x | 1 | 108 | 108 | 108 | 108 | ms | – |
| first-open: t200 script (CDP) | 1x | 1 | 50.7 | 50.7 | 50.7 | 50.7 | ms | – |
| first-open: t1000 complete | 1x | 1 | 121 | 121 | 121 | 121 | ms | – |
| first-open: t1000 script (CDP) | 1x | 1 | 45.7 | 45.7 | 45.7 | 45.7 | ms | – |
| first-open: t30 complete | 4x | 1 | 474 | 474 | 474 | 474 | ms | – |
| first-open: t30 script (CDP) | 4x | 1 | 335 | 335 | 335 | 335 | ms | – |
| first-open: t200 complete | 4x | 1 | 475 | 475 | 475 | 475 | ms | – |
| first-open: t200 script (CDP) | 4x | 1 | 335 | 335 | 335 | 335 | ms | – |
| first-open: t1000 complete | 4x | 1 | 580 | 580 | 580 | 580 | ms | – |
| first-open: t1000 script (CDP) | 4x | 1 | 343 | 343 | 343 | 343 | ms | – |
| hard-load: warm t30 @0ms conversation visible | 1x | 2 | 445 | 495 | 445 | 495 | ms | **22.0% noisy** |
| hard-load: warm t30 @0ms interactive | 1x | 2 | 384 | 427 | 384 | 427 | ms | 3.3% |
| hard-load: warm t200 @0ms conversation visible | 1x | 2 | 455 | 483 | 455 | 483 | ms | **7.2% noisy** |
| hard-load: warm t200 @0ms interactive | 1x | 2 | 396 | 412 | 396 | 412 | ms | 2.5% |
| hard-load: warm t1000 @0ms conversation visible | 1x | 2 | 481 | 573 | 481 | 573 | ms | **6.3% noisy** |
| hard-load: warm t1000 @0ms interactive | 1x | 2 | 427 | 499 | 427 | 499 | ms | **6.6% noisy** |
| hard-load: cold t30 @0ms conversation visible | 1x | 2 | 619 | 635 | 619 | 635 | ms | 2.5% |
| hard-load: cold t30 @0ms interactive | 1x | 2 | 927 | 957 | 927 | 957 | ms | 3.6% |
| hard-load: cold t200 @0ms conversation visible | 1x | 2 | 579 | 640 | 579 | 640 | ms | 1.4% |
| hard-load: cold t200 @0ms interactive | 1x | 2 | 928 | 949 | 928 | 949 | ms | 0.6% |
| hard-load: cold t1000 @0ms conversation visible | 1x | 2 | 678 | 760 | 678 | 760 | ms | 0.3% |
| hard-load: cold t1000 @0ms interactive | 1x | 2 | 981 | 1113 | 981 | 1113 | ms | 0.2% |
| hard-load: warm t30 @0ms conversation visible | 4x | 2 | 1130 | 1228 | 1130 | 1228 | ms | 0.6% |
| hard-load: warm t30 @0ms interactive | 4x | 2 | 627 | 806 | 627 | 806 | ms | 0.8% |
| hard-load: warm t200 @0ms conversation visible | 4x | 2 | 1042 | 1304 | 1042 | 1304 | ms | 0.5% |
| hard-load: warm t200 @0ms interactive | 4x | 2 | 707 | 765 | 707 | 765 | ms | 0.7% |
| hard-load: cold t30 @0ms conversation visible | 4x | 2 | 2066 | 2632 | 2066 | 2632 | ms | 1.3% |
| hard-load: cold t30 @0ms interactive | 4x | 2 | 1162 | 1819 | 1162 | 1819 | ms | 1.5% |
| hard-load: cold t200 @0ms conversation visible | 4x | 2 | 2398 | 2643 | 2398 | 2643 | ms | 1.1% |
| hard-load: cold t200 @0ms interactive | 4x | 2 | 1551 | 1864 | 1551 | 1864 | ms | 1.0% |
| scrolling: t200 frame p95 | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| scrolling: t200 script (CDP) | 1x | 1 | 508 | 508 | 508 | 508 | ms | 2.0% |
| scrolling: t200 frame p95 | 4x | 1 | 33.3 | 33.3 | 33.3 | 33.3 | ms | 0.6% |
| scrolling: t200 script (CDP) | 4x | 1 | 1863 | 1863 | 1863 | 1863 | ms | 0.9% |
| scrolling: t1000 frame p95 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.6% |
| scrolling: t1000 script (CDP) | 1x | 1 | 401 | 401 | 401 | 401 | ms | 1.2% |
| scrolling: t1000 frame p95 | 4x | 1 | 33.4 | 33.4 | 33.4 | 33.4 | ms | 0.0% |
| scrolling: t1000 script (CDP) | 4x | 1 | 1252 | 1252 | 1252 | 1252 | ms | 0.1% |

## switch

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t4 complete | 1x | 4 | 52.9 | 53.7 | 36.3 | 53.7 | ms | 0.1% |
| t4 first paint | 1x | 4 | 19.3 | 20.1 | 2.5 | 20.1 | ms | 0.0% |
| t4 settled | 1x | 4 | 53.0 | 53.7 | 36.3 | 53.7 | ms | 0.1% |
| t4 long tasks | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 longest task | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 blocking time | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 script (CDP) | 1x | 4 | 12.5 | 12.9 | 11.6 | 12.9 | ms | 1.7% |
| t4 layout (CDP) | 1x | 4 | 2.0 | 2.3 | 2.0 | 2.3 | ms | 1.8% |
| t4 style (CDP) | 1x | 4 | 7.2 | 7.6 | 6.9 | 7.6 | ms | 0.2% |
| t30 complete | 1x | 4 | 38.4 | 56.7 | 37.6 | 56.7 | ms | 0.2% |
| t30 first paint | 1x | 4 | 4.7 | 21.6 | 4.0 | 21.6 | ms | 2.4% |
| t30 settled | 1x | 4 | 38.4 | 56.7 | 37.6 | 56.7 | ms | 0.2% |
| t30 long tasks | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t30 longest task | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t30 blocking time | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t30 script (CDP) | 1x | 4 | 12.1 | 13.9 | 12.0 | 13.9 | ms | 0.3% |
| t30 layout (CDP) | 1x | 4 | 2.6 | 2.7 | 2.6 | 2.7 | ms | 0.1% |
| t30 style (CDP) | 1x | 4 | 6.3 | 6.7 | 6.3 | 6.7 | ms | 0.8% |
| t200 complete | 1x | 3 | 48.1 | 50.3 | 47.3 | 50.3 | ms | 0.1% |
| t200 first paint | 1x | 3 | 14.5 | 16.6 | 13.7 | 16.6 | ms | 1.0% |
| t200 settled | 1x | 3 | 48.1 | 50.3 | 47.3 | 50.3 | ms | 0.1% |
| t200 long tasks | 1x | 3 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t200 longest task | 1x | 3 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 2.2% |
| t200 blocking time | 1x | 3 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t200 script (CDP) | 1x | 3 | 11.6 | 17.4 | 11.5 | 17.4 | ms | 0.1% |
| t200 layout (CDP) | 1x | 3 | 2.5 | 2.6 | 2.4 | 2.6 | ms | 2.8% |
| t200 style (CDP) | 1x | 3 | 7.9 | 8.9 | 7.8 | 8.9 | ms | 0.8% |
| t1000 complete | 1x | 2 | 48.3 | 55.8 | 48.3 | 55.8 | ms | 0.8% |
| t1000 first paint | 1x | 2 | 10.6 | 14.5 | 10.6 | 14.5 | ms | 1.0% |
| t1000 settled | 1x | 2 | 48.3 | 60.4 | 48.3 | 60.4 | ms | 0.8% |
| t1000 long tasks | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.8% |
| t1000 longest task | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.8% |
| t1000 blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.2% |
| t1000 script (CDP) | 1x | 2 | 13.3 | 26.4 | 13.3 | 26.4 | ms | 1.1% |
| t1000 layout (CDP) | 1x | 2 | 3.6 | 4.0 | 3.6 | 4.0 | ms | 0.9% |
| t1000 style (CDP) | 1x | 2 | 19.5 | 20.6 | 19.5 | 20.6 | ms | 2.6% |
| t4 complete | 4x | 2 | 107 | 108 | 107 | 108 | ms | 0.2% |
| t4 first paint | 4x | 2 | 4.5 | 13.9 | 4.5 | 13.9 | ms | **11.7% noisy** |
| t4 settled | 4x | 2 | 111 | 118 | 111 | 118 | ms | 0.2% |
| t4 long tasks | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 longest task | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 blocking time | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 script (CDP) | 4x | 2 | 53.6 | 56.6 | 53.6 | 56.6 | ms | **5.4% noisy** |
| t4 layout (CDP) | 4x | 2 | 8.2 | 8.8 | 8.2 | 8.8 | ms | 2.8% |
| t4 style (CDP) | 4x | 2 | 28.6 | 29.4 | 28.6 | 29.4 | ms | 2.2% |
| t30 complete | 4x | 2 | 112 | 130 | 112 | 130 | ms | 4.2% |
| t30 first paint | 4x | 2 | 3.8 | 17.4 | 3.8 | 17.4 | ms | **5.5% noisy** |
| t30 settled | 4x | 2 | 124 | 135 | 124 | 135 | ms | 4.2% |
| t30 long tasks | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **9.0% noisy** |
| t30 longest task | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **11.7% noisy** |
| t30 blocking time | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **28.9% noisy** |
| t30 script (CDP) | 4x | 2 | 57.3 | 63.6 | 57.3 | 63.6 | ms | 2.4% |
| t30 layout (CDP) | 4x | 2 | 12.7 | 13.2 | 12.7 | 13.2 | ms | 4.3% |
| t30 style (CDP) | 4x | 2 | 30.2 | 31.9 | 30.2 | 31.9 | ms | **7.1% noisy** |
| t200 complete | 4x | 2 | 110 | 136 | 110 | 136 | ms | 5.0% |
| t200 first paint | 4x | 2 | 7.9 | 15.2 | 7.9 | 15.2 | ms | 1.2% |
| t200 settled | 4x | 2 | 120 | 144 | 120 | 144 | ms | **5.0% noisy** |
| t200 long tasks | 4x | 2 | 0.0 | 52.0 | 0.0 | 52.0 | ms | 1.6% |
| t200 longest task | 4x | 2 | 0.0 | 52.0 | 0.0 | 52.0 | ms | 1.4% |
| t200 blocking time | 4x | 2 | 0.0 | 2.0 | 0.0 | 2.0 | ms | 2.1% |
| t200 script (CDP) | 4x | 2 | 54.2 | 66.5 | 54.2 | 66.5 | ms | **5.4% noisy** |
| t200 layout (CDP) | 4x | 2 | 10.8 | 11.5 | 10.8 | 11.5 | ms | 1.0% |
| t200 style (CDP) | 4x | 2 | 31.4 | 40.8 | 31.4 | 40.8 | ms | 0.7% |
| t1000 complete | 4x | 2 | 179 | 209 | 179 | 209 | ms | 1.6% |
| t1000 first paint | 4x | 2 | 4.3 | 16.4 | 4.3 | 16.4 | ms | 0.9% |
| t1000 settled | 4x | 2 | 188 | 219 | 188 | 219 | ms | 1.6% |
| t1000 long tasks | 4x | 2 | 97.0 | 108 | 97.0 | 108 | ms | 2.3% |
| t1000 longest task | 4x | 2 | 97.0 | 108 | 97.0 | 108 | ms | 1.3% |
| t1000 blocking time | 4x | 2 | 47.0 | 58.0 | 47.0 | 58.0 | ms | 2.4% |
| t1000 script (CDP) | 4x | 2 | 60.4 | 75.6 | 60.4 | 75.6 | ms | 1.3% |
| t1000 layout (CDP) | 4x | 2 | 14.7 | 20.1 | 14.7 | 20.1 | ms | 1.8% |
| t1000 style (CDP) | 4x | 2 | 75.8 | 80.7 | 75.8 | 80.7 | ms | 0.9% |

## first-open

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t30 complete | 1x | 1 | 93.9 | 93.9 | 93.9 | 93.9 | ms | – |
| t30 first paint | 1x | 1 | 43.3 | 43.3 | 43.3 | 43.3 | ms | – |
| t30 settled | 1x | 1 | 94.0 | 94.0 | 94.0 | 94.0 | ms | – |
| t30 long tasks | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | – |
| t30 longest task | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | – |
| t30 script (CDP) | 1x | 1 | 52.4 | 52.4 | 52.4 | 52.4 | ms | – |
| t30 layout (CDP) | 1x | 1 | 4.4 | 4.4 | 4.4 | 4.4 | ms | – |
| t30 style (CDP) | 1x | 1 | 13.7 | 13.7 | 13.7 | 13.7 | ms | – |
| t200 complete | 1x | 1 | 108 | 108 | 108 | 108 | ms | – |
| t200 first paint | 1x | 1 | 58.1 | 58.1 | 58.1 | 58.1 | ms | – |
| t200 settled | 1x | 1 | 108 | 108 | 108 | 108 | ms | – |
| t200 long tasks | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | – |
| t200 longest task | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | – |
| t200 script (CDP) | 1x | 1 | 50.7 | 50.7 | 50.7 | 50.7 | ms | – |
| t200 layout (CDP) | 1x | 1 | 6.0 | 6.0 | 6.0 | 6.0 | ms | – |
| t200 style (CDP) | 1x | 1 | 19.4 | 19.4 | 19.4 | 19.4 | ms | – |
| t1000 complete | 1x | 1 | 121 | 121 | 121 | 121 | ms | – |
| t1000 first paint | 1x | 1 | 53.3 | 53.3 | 53.3 | 53.3 | ms | – |
| t1000 settled | 1x | 1 | 121 | 121 | 121 | 121 | ms | – |
| t1000 long tasks | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | – |
| t1000 longest task | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | – |
| t1000 script (CDP) | 1x | 1 | 45.7 | 45.7 | 45.7 | 45.7 | ms | – |
| t1000 layout (CDP) | 1x | 1 | 6.2 | 6.2 | 6.2 | 6.2 | ms | – |
| t1000 style (CDP) | 1x | 1 | 37.1 | 37.1 | 37.1 | 37.1 | ms | – |
| t30 complete | 4x | 1 | 474 | 474 | 474 | 474 | ms | – |
| t30 first paint | 4x | 1 | 391 | 391 | 391 | 391 | ms | – |
| t30 settled | 4x | 1 | 528 | 528 | 528 | 528 | ms | – |
| t30 long tasks | 4x | 1 | 188 | 188 | 188 | 188 | ms | – |
| t30 longest task | 4x | 1 | 112 | 112 | 112 | 112 | ms | – |
| t30 script (CDP) | 4x | 1 | 335 | 335 | 335 | 335 | ms | – |
| t30 layout (CDP) | 4x | 1 | 30.2 | 30.2 | 30.2 | 30.2 | ms | – |
| t30 style (CDP) | 4x | 1 | 80.5 | 80.5 | 80.5 | 80.5 | ms | – |
| t200 complete | 4x | 1 | 475 | 475 | 475 | 475 | ms | – |
| t200 first paint | 4x | 1 | 375 | 375 | 375 | 375 | ms | – |
| t200 settled | 4x | 1 | 569 | 569 | 569 | 569 | ms | – |
| t200 long tasks | 4x | 1 | 219 | 219 | 219 | 219 | ms | – |
| t200 longest task | 4x | 1 | 114 | 114 | 114 | 114 | ms | – |
| t200 script (CDP) | 4x | 1 | 335 | 335 | 335 | 335 | ms | – |
| t200 layout (CDP) | 4x | 1 | 33.5 | 33.5 | 33.5 | 33.5 | ms | – |
| t200 style (CDP) | 4x | 1 | 109 | 109 | 109 | 109 | ms | – |
| t1000 complete | 4x | 1 | 580 | 580 | 580 | 580 | ms | – |
| t1000 first paint | 4x | 1 | 450 | 450 | 450 | 450 | ms | – |
| t1000 settled | 4x | 1 | 736 | 736 | 736 | 736 | ms | – |
| t1000 long tasks | 4x | 1 | 336 | 336 | 336 | 336 | ms | – |
| t1000 longest task | 4x | 1 | 173 | 173 | 173 | 173 | ms | – |
| t1000 script (CDP) | 4x | 1 | 343 | 343 | 343 | 343 | ms | – |
| t1000 layout (CDP) | 4x | 1 | 41.6 | 41.6 | 41.6 | 41.6 | ms | – |
| t1000 style (CDP) | 4x | 1 | 208 | 208 | 208 | 208 | ms | – |

## hard-load

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| warm t30 @0ms conversation visible | 1x | 2 | 445 | 495 | 445 | 495 | ms | **22.0% noisy** |
| warm t30 @0ms chat list visible | 1x | 2 | 341 | 353 | 341 | 353 | ms | **33.9% noisy** |
| warm t30 @0ms interactive | 1x | 2 | 384 | 427 | 384 | 427 | ms | 3.3% |
| warm t30 @0ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.6% |
| warm t30 @0ms JS requests | 1x | 2 | 42 | 42 | 42 | 42 | count | – |
| warm t30 @0ms JS transferred | 1x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t30 @0ms JS decoded | 1x | 2 | 2.88 MB | 2.88 MB | 2.88 MB | 2.88 MB | bytes | 0.0% |
| warm t200 @0ms conversation visible | 1x | 2 | 455 | 483 | 455 | 483 | ms | **7.2% noisy** |
| warm t200 @0ms chat list visible | 1x | 2 | 357 | 380 | 357 | 380 | ms | **222.3% noisy** |
| warm t200 @0ms interactive | 1x | 2 | 396 | 412 | 396 | 412 | ms | 2.5% |
| warm t200 @0ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.5% |
| warm t200 @0ms JS requests | 1x | 2 | 46 | 47 | 46 | 47 | count | – |
| warm t200 @0ms JS transferred | 1x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t200 @0ms JS decoded | 1x | 2 | 3.13 MB | 3.13 MB | 3.13 MB | 3.13 MB | bytes | 0.0% |
| warm t1000 @0ms conversation visible | 1x | 2 | 481 | 573 | 481 | 573 | ms | **6.3% noisy** |
| warm t1000 @0ms chat list visible | 1x | 2 | 342 | 437 | 342 | 437 | ms | 3.2% |
| warm t1000 @0ms interactive | 1x | 2 | 427 | 499 | 427 | 499 | ms | **6.6% noisy** |
| warm t1000 @0ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **12.9% noisy** |
| warm t1000 @0ms JS requests | 1x | 2 | 47 | 48 | 47 | 48 | count | – |
| warm t1000 @0ms JS transferred | 1x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t1000 @0ms JS decoded | 1x | 2 | 3.30 MB | 3.30 MB | 3.30 MB | 3.30 MB | bytes | 0.0% |
| cold t30 @0ms conversation visible | 1x | 2 | 619 | 635 | 619 | 635 | ms | 2.5% |
| cold t30 @0ms chat list visible | 1x | 2 | 173 | 458 | 173 | 458 | ms | 1.2% |
| cold t30 @0ms interactive | 1x | 2 | 927 | 957 | 927 | 957 | ms | 3.6% |
| cold t30 @0ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **12.6% noisy** |
| cold t30 @0ms JS requests | 1x | 2 | 42 | 42 | 42 | 42 | count | – |
| cold t30 @0ms JS transferred | 1x | 2 | 987.9 kB | 987.9 kB | 987.9 kB | 987.9 kB | bytes | 0.0% |
| cold t30 @0ms JS decoded | 1x | 2 | 2.88 MB | 2.88 MB | 2.88 MB | 2.88 MB | bytes | 0.0% |
| cold t200 @0ms conversation visible | 1x | 2 | 579 | 640 | 579 | 640 | ms | 1.4% |
| cold t200 @0ms chat list visible | 1x | 2 | 428 | 448 | 428 | 448 | ms | 2.9% |
| cold t200 @0ms interactive | 1x | 2 | 928 | 949 | 928 | 949 | ms | 0.6% |
| cold t200 @0ms blocking time | 1x | 2 | 9.0 | 11.0 | 9.0 | 11.0 | ms | 0.1% |
| cold t200 @0ms JS requests | 1x | 2 | 47 | 47 | 47 | 47 | count | – |
| cold t200 @0ms JS transferred | 1x | 2 | 1.04 MB | 1.04 MB | 1.04 MB | 1.04 MB | bytes | 0.0% |
| cold t200 @0ms JS decoded | 1x | 2 | 3.13 MB | 3.13 MB | 3.13 MB | 3.13 MB | bytes | 0.0% |
| cold t1000 @0ms conversation visible | 1x | 2 | 678 | 760 | 678 | 760 | ms | 0.3% |
| cold t1000 @0ms chat list visible | 1x | 2 | 514 | 558 | 514 | 558 | ms | 1.6% |
| cold t1000 @0ms interactive | 1x | 2 | 981 | 1113 | 981 | 1113 | ms | 0.2% |
| cold t1000 @0ms blocking time | 1x | 2 | 100 | 117 | 100 | 117 | ms | 0.4% |
| cold t1000 @0ms JS requests | 1x | 2 | 48 | 48 | 48 | 48 | count | – |
| cold t1000 @0ms JS transferred | 1x | 2 | 1.06 MB | 1.06 MB | 1.06 MB | 1.06 MB | bytes | 0.0% |
| cold t1000 @0ms JS decoded | 1x | 2 | 3.30 MB | 3.30 MB | 3.30 MB | 3.30 MB | bytes | 0.0% |
| warm t30 @100ms conversation visible | 1x | 2 | 307 | 309 | 307 | 309 | ms | 1.2% |
| warm t30 @100ms chat list visible | 1x | 2 | 185 | 195 | 185 | 195 | ms | 2.7% |
| warm t30 @100ms interactive | 1x | 2 | 216 | 232 | 216 | 232 | ms | 2.2% |
| warm t30 @100ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| warm t30 @100ms JS requests | 1x | 2 | 41 | 41 | 41 | 41 | count | – |
| warm t30 @100ms JS transferred | 1x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t30 @100ms JS decoded | 1x | 2 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| warm t200 @100ms conversation visible | 1x | 2 | 536 | 614 | 536 | 614 | ms | 0.2% |
| warm t200 @100ms chat list visible | 1x | 2 | 182 | 206 | 182 | 206 | ms | 0.3% |
| warm t200 @100ms interactive | 1x | 2 | 538 | 579 | 538 | 579 | ms | 0.2% |
| warm t200 @100ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.4% |
| warm t200 @100ms JS requests | 1x | 2 | 47 | 47 | 47 | 47 | count | – |
| warm t200 @100ms JS transferred | 1x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t200 @100ms JS decoded | 1x | 2 | 3.13 MB | 3.13 MB | 3.13 MB | 3.13 MB | bytes | 0.0% |
| cold t30 @100ms conversation visible | 1x | 2 | 1333 | 1395 | 1333 | 1395 | ms | 0.3% |
| cold t30 @100ms chat list visible | 1x | 2 | 593 | 596 | 593 | 596 | ms | 0.3% |
| cold t30 @100ms interactive | 1x | 2 | 1125 | 1145 | 1125 | 1145 | ms | 0.1% |
| cold t30 @100ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 4.0% |
| cold t30 @100ms JS requests | 1x | 2 | 41 | 41 | 41 | 41 | count | – |
| cold t30 @100ms JS transferred | 1x | 2 | 984.6 kB | 984.6 kB | 984.6 kB | 984.6 kB | bytes | 0.0% |
| cold t30 @100ms JS decoded | 1x | 2 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| cold t200 @100ms conversation visible | 1x | 2 | 1253 | 1294 | 1253 | 1294 | ms | 0.8% |
| cold t200 @100ms chat list visible | 1x | 2 | 579 | 598 | 579 | 598 | ms | 0.8% |
| cold t200 @100ms interactive | 1x | 2 | 1039 | 1046 | 1039 | 1046 | ms | 0.9% |
| cold t200 @100ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.7% |
| cold t200 @100ms JS requests | 1x | 2 | 43 | 43 | 43 | 43 | count | – |
| cold t200 @100ms JS transferred | 1x | 2 | 1.02 MB | 1.02 MB | 1.02 MB | 1.02 MB | bytes | 0.0% |
| cold t200 @100ms JS decoded | 1x | 2 | 3.04 MB | 3.04 MB | 3.04 MB | 3.04 MB | bytes | 0.0% |
| warm t30 @0ms conversation visible | 4x | 2 | 1130 | 1228 | 1130 | 1228 | ms | 0.6% |
| warm t30 @0ms chat list visible | 4x | 2 | 473 | 618 | 473 | 618 | ms | 0.0% |
| warm t30 @0ms interactive | 4x | 2 | 627 | 806 | 627 | 806 | ms | 0.8% |
| warm t30 @0ms blocking time | 4x | 2 | 34.0 | 95.0 | 34.0 | 95.0 | ms | 1.3% |
| warm t30 @0ms JS requests | 4x | 2 | 41 | 41 | 41 | 41 | count | – |
| warm t30 @0ms JS transferred | 4x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t30 @0ms JS decoded | 4x | 2 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| warm t200 @0ms conversation visible | 4x | 2 | 1042 | 1304 | 1042 | 1304 | ms | 0.5% |
| warm t200 @0ms chat list visible | 4x | 2 | 574 | 604 | 574 | 604 | ms | 1.5% |
| warm t200 @0ms interactive | 4x | 2 | 707 | 765 | 707 | 765 | ms | 0.7% |
| warm t200 @0ms blocking time | 4x | 2 | 69.0 | 87.0 | 69.0 | 87.0 | ms | 0.7% |
| warm t200 @0ms JS requests | 4x | 2 | 46 | 46 | 46 | 46 | count | – |
| warm t200 @0ms JS transferred | 4x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t200 @0ms JS decoded | 4x | 2 | 3.13 MB | 3.13 MB | 3.13 MB | 3.13 MB | bytes | 0.0% |
| cold t30 @0ms conversation visible | 4x | 2 | 2066 | 2632 | 2066 | 2632 | ms | 1.3% |
| cold t30 @0ms chat list visible | 4x | 2 | 696 | 919 | 696 | 919 | ms | 3.5% |
| cold t30 @0ms interactive | 4x | 2 | 1162 | 1819 | 1162 | 1819 | ms | 1.5% |
| cold t30 @0ms blocking time | 4x | 2 | 206 | 322 | 206 | 322 | ms | 0.5% |
| cold t30 @0ms JS requests | 4x | 2 | 41 | 41 | 41 | 41 | count | – |
| cold t30 @0ms JS transferred | 4x | 2 | 984.6 kB | 984.6 kB | 984.6 kB | 984.6 kB | bytes | 0.0% |
| cold t30 @0ms JS decoded | 4x | 2 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| cold t200 @0ms conversation visible | 4x | 2 | 2398 | 2643 | 2398 | 2643 | ms | 1.1% |
| cold t200 @0ms chat list visible | 4x | 2 | 827 | 1487 | 827 | 1487 | ms | 0.7% |
| cold t200 @0ms interactive | 4x | 2 | 1551 | 1864 | 1551 | 1864 | ms | 1.0% |
| cold t200 @0ms blocking time | 4x | 2 | 227 | 322 | 227 | 322 | ms | 0.9% |
| cold t200 @0ms JS requests | 4x | 2 | 46 | 46 | 46 | 46 | count | – |
| cold t200 @0ms JS transferred | 4x | 2 | 1.04 MB | 1.04 MB | 1.04 MB | 1.04 MB | bytes | 0.0% |
| cold t200 @0ms JS decoded | 4x | 2 | 3.13 MB | 3.13 MB | 3.13 MB | 3.13 MB | bytes | 0.0% |

## scrolling

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t200 frame median | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 frame p95 | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 frame p99 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 frame max | 1x | 1 | 100 | 100 | 100 | 100 | ms | 0.0% |
| t200 frames over 50ms | 1x | 1 | 2 | 2 | 2 | 2 | count | – |
| t200 long tasks | 1x | 1 | 209 | 209 | 209 | 209 | ms | 0.0% |
| t200 script (CDP) | 1x | 1 | 508 | 508 | 508 | 508 | ms | 2.0% |
| t200 layout+style (CDP) | 1x | 1 | 288 | 288 | 288 | 288 | ms | 1.6% |
| t200 items painted late | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shifts | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shift score | 1x | 1 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t200 distance scrolled | 1x | 1 | 10305 px | 10305 px | 10305 px | 10305 px | px | 0.0% |
| t200 scroll speed | 1x | 1 | 1579 px | 1579 px | 1579 px | 1579 px | px | 1.1% |
| t200 frame median | 4x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 frame p95 | 4x | 1 | 33.3 | 33.3 | 33.3 | 33.3 | ms | 0.6% |
| t200 frame p99 | 4x | 1 | 50.1 | 50.1 | 50.1 | 50.1 | ms | 0.0% |
| t200 frame max | 4x | 1 | 467 | 467 | 467 | 467 | ms | 0.0% |
| t200 frames over 50ms | 4x | 1 | 6 | 6 | 6 | 6 | count | – |
| t200 long tasks | 4x | 1 | 1008 | 1008 | 1008 | 1008 | ms | **100.0% noisy** |
| t200 script (CDP) | 4x | 1 | 1863 | 1863 | 1863 | 1863 | ms | 0.9% |
| t200 layout+style (CDP) | 4x | 1 | 1142 | 1142 | 1142 | 1142 | ms | 1.2% |
| t200 items painted late | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shifts | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shift score | 4x | 1 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t200 distance scrolled | 4x | 1 | 10383 px | 10383 px | 10383 px | 10383 px | px | 0.0% |
| t200 scroll speed | 4x | 1 | 1222 px | 1222 px | 1222 px | 1222 px | px | 0.3% |
| t1000 frame median | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t1000 frame p95 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.6% |
| t1000 frame p99 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t1000 frame max | 1x | 1 | 417 | 417 | 417 | 417 | ms | 0.0% |
| t1000 frames over 50ms | 1x | 1 | 2 | 2 | 2 | 2 | count | – |
| t1000 long tasks | 1x | 1 | 119 | 119 | 119 | 119 | ms | 0.0% |
| t1000 script (CDP) | 1x | 1 | 401 | 401 | 401 | 401 | ms | 1.2% |
| t1000 layout+style (CDP) | 1x | 1 | 364 | 364 | 364 | 364 | ms | 0.2% |
| t1000 items painted late | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shifts | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shift score | 1x | 1 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t1000 distance scrolled | 1x | 1 | 10234 px | 10234 px | 10234 px | 10234 px | px | 0.0% |
| t1000 scroll speed | 1x | 1 | 1492 px | 1492 px | 1492 px | 1492 px | px | 0.4% |
| t1000 frame median | 4x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t1000 frame p95 | 4x | 1 | 33.4 | 33.4 | 33.4 | 33.4 | ms | 0.0% |
| t1000 frame p99 | 4x | 1 | 50.1 | 50.1 | 50.1 | 50.1 | ms | **25.0% noisy** |
| t1000 frame max | 4x | 1 | 233 | 233 | 233 | 233 | ms | 0.0% |
| t1000 frames over 50ms | 4x | 1 | 7 | 7 | 7 | 7 | count | – |
| t1000 long tasks | 4x | 1 | 687 | 687 | 687 | 687 | ms | 2.6% |
| t1000 script (CDP) | 4x | 1 | 1252 | 1252 | 1252 | 1252 | ms | 0.1% |
| t1000 layout+style (CDP) | 4x | 1 | 1476 | 1476 | 1476 | 1476 | ms | 0.5% |
| t1000 items painted late | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shifts | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shift score | 4x | 1 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t1000 distance scrolled | 4x | 1 | 10287 px | 10287 px | 10287 px | 10287 px | px | 0.0% |
| t1000 scroll speed | 4x | 1 | 1282 px | 1282 px | 1282 px | 1282 px | px | 1.6% |
