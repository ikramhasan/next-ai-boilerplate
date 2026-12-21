# Performance run: final-r4

2026-12-21T09:32:27.248Z · commit af524c2 (uncommitted changes) · full run · 10 min

Machine: Intel(R) Core(TM) i5-8400 CPU @ 2.80GHz, 6 threads, 16 GB, load 1.27 4.49 6.75 at the start. Headless Chromium, 1280×800, production build on localhost (HTTP/1.1). CPU throttling is Chrome's simulation (`Emulation.setCPUThrottlingRate`). Times in ms unless stated. See perf/README.md for what each metric means. Noise: the median's difference between two runs of the same code (perf/results/noise.json); a change smaller than that (or 5%) is not real; "–" for counts (rare events: trust them only for large changes).

## Headlines

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| switch: t4 complete | 1x | 10 | 48.0 | 54.3 | 37.2 | 54.6 | ms | 0.1% |
| switch: t4 first paint | 1x | 10 | 3.7 | 18.5 | 2.8 | 20.7 | ms | 0.0% |
| switch: t30 complete | 1x | 10 | 53.5 | 54.3 | 36.8 | 54.4 | ms | 0.2% |
| switch: t30 first paint | 1x | 10 | 4.1 | 19.9 | 3.2 | 20.5 | ms | 2.4% |
| switch: t200 complete | 1x | 8 | 53.7 | 55.0 | 38.1 | 55.0 | ms | 0.1% |
| switch: t200 first paint | 1x | 8 | 19.4 | 20.5 | 4.3 | 20.5 | ms | 1.0% |
| switch: t200 script (CDP) | 1x | 8 | 12.4 | 13.5 | 11.8 | 13.5 | ms | 0.1% |
| switch: t1000 complete | 1x | 5 | 53.3 | 67.0 | 50.3 | 67.0 | ms | 0.8% |
| switch: t1000 first paint | 1x | 5 | 16.6 | 19.5 | 9.3 | 19.5 | ms | 1.0% |
| switch: t1000 script (CDP) | 1x | 5 | 13.3 | 15.9 | 12.7 | 15.9 | ms | 1.1% |
| switch: t4 complete | 4x | 6 | 102 | 107 | 98.5 | 107 | ms | 0.2% |
| switch: t4 first paint | 4x | 6 | 13.0 | 19.1 | 2.6 | 19.1 | ms | **11.7% noisy** |
| switch: t30 complete | 4x | 6 | 104 | 109 | 100 | 109 | ms | 4.2% |
| switch: t30 first paint | 4x | 6 | 3.9 | 18.0 | 2.6 | 18.0 | ms | **5.5% noisy** |
| switch: t200 complete | 4x | 5 | 112 | 115 | 108 | 115 | ms | 5.0% |
| switch: t200 first paint | 4x | 5 | 10.5 | 17.1 | 2.7 | 17.1 | ms | 1.2% |
| switch: t200 script (CDP) | 4x | 5 | 52.8 | 57.4 | 50.3 | 57.4 | ms | **5.4% noisy** |
| switch: t1000 complete | 4x | 3 | 161 | 161 | 153 | 161 | ms | 1.6% |
| switch: t1000 first paint | 4x | 3 | 8.5 | 8.7 | 2.8 | 8.7 | ms | 0.9% |
| switch: t1000 script (CDP) | 4x | 3 | 62.9 | 64.2 | 58.1 | 64.2 | ms | 1.3% |
| first-open: t30 complete | 1x | 4 | 95.4 | 110 | 92.3 | 110 | ms | – |
| first-open: t30 script (CDP) | 1x | 4 | 43.2 | 46.8 | 42.8 | 46.8 | ms | – |
| first-open: t200 complete | 1x | 4 | 96.0 | 97.1 | 93.9 | 97.1 | ms | – |
| first-open: t200 script (CDP) | 1x | 4 | 41.1 | 42.6 | 40.6 | 42.6 | ms | – |
| first-open: t1000 complete | 1x | 4 | 113 | 134 | 112 | 134 | ms | – |
| first-open: t1000 script (CDP) | 1x | 4 | 47.3 | 61.6 | 43.5 | 61.6 | ms | – |
| first-open: t30 complete | 4x | 3 | 278 | 327 | 269 | 327 | ms | – |
| first-open: t30 script (CDP) | 4x | 3 | 206 | 267 | 197 | 267 | ms | – |
| first-open: t200 complete | 4x | 3 | 293 | 299 | 279 | 299 | ms | – |
| first-open: t200 script (CDP) | 4x | 3 | 196 | 213 | 191 | 213 | ms | – |
| first-open: t1000 complete | 4x | 3 | 364 | 372 | 349 | 372 | ms | – |
| first-open: t1000 script (CDP) | 4x | 3 | 189 | 205 | 177 | 205 | ms | – |
| switch-after-reload: t30 complete | 1x | 6 | 129 | 135 | 129 | 135 | ms | 0.4% |
| switch-after-reload: t200 complete | 1x | 6 | 142 | 212 | 135 | 212 | ms | 0.6% |
| switch-after-reload: t30 complete | 4x | 4 | 395 | 436 | 382 | 436 | ms | 2.2% |
| switch-after-reload: t200 complete | 4x | 4 | 533 | 546 | 531 | 546 | ms | 0.4% |
| hard-load: warm t30 @0ms conversation visible | 1x | 5 | 456 | 460 | 437 | 460 | ms | **22.0% noisy** |
| hard-load: warm t30 @0ms interactive | 1x | 5 | 384 | 389 | 373 | 389 | ms | 3.3% |
| hard-load: warm t200 @0ms conversation visible | 1x | 5 | 453 | 468 | 452 | 468 | ms | **7.2% noisy** |
| hard-load: warm t200 @0ms interactive | 1x | 5 | 385 | 393 | 379 | 393 | ms | 2.5% |
| hard-load: warm t1000 @0ms conversation visible | 1x | 5 | 452 | 460 | 447 | 460 | ms | **6.3% noisy** |
| hard-load: warm t1000 @0ms interactive | 1x | 5 | 390 | 391 | 385 | 391 | ms | **6.6% noisy** |
| hard-load: cold t30 @0ms conversation visible | 1x | 3 | 652 | 660 | 636 | 660 | ms | 2.5% |
| hard-load: cold t30 @0ms interactive | 1x | 3 | 900 | 912 | 892 | 912 | ms | 3.6% |
| hard-load: cold t200 @0ms conversation visible | 1x | 3 | 662 | 662 | 616 | 662 | ms | 1.4% |
| hard-load: cold t200 @0ms interactive | 1x | 3 | 902 | 909 | 897 | 909 | ms | 0.6% |
| hard-load: cold t1000 @0ms conversation visible | 1x | 3 | 662 | 704 | 660 | 704 | ms | 0.3% |
| hard-load: cold t1000 @0ms interactive | 1x | 3 | 969 | 1016 | 963 | 1016 | ms | 0.2% |
| hard-load: warm t30 @0ms conversation visible | 4x | 3 | 977 | 1045 | 943 | 1045 | ms | 0.6% |
| hard-load: warm t30 @0ms interactive | 4x | 3 | 589 | 663 | 565 | 663 | ms | 0.8% |
| hard-load: warm t200 @0ms conversation visible | 4x | 3 | 1040 | 1051 | 974 | 1051 | ms | 0.5% |
| hard-load: warm t200 @0ms interactive | 4x | 3 | 626 | 639 | 594 | 639 | ms | 0.7% |
| hard-load: cold t30 @0ms conversation visible | 4x | 2 | 2112 | 2468 | 2112 | 2468 | ms | 1.3% |
| hard-load: cold t30 @0ms interactive | 4x | 2 | 1169 | 1604 | 1169 | 1604 | ms | 1.5% |
| hard-load: cold t200 @0ms conversation visible | 4x | 2 | 2241 | 2524 | 2241 | 2524 | ms | 1.1% |
| hard-load: cold t200 @0ms interactive | 4x | 2 | 1071 | 1664 | 1071 | 1664 | ms | 1.0% |
| streaming: t200 mock:long frame p95 | 1x | 3 | 16.8 | 16.8 | 16.7 | 16.8 | ms | 0.0% |
| streaming: t200 mock:long script (CDP) | 1x | 3 | 214 | 233 | 206 | 233 | ms | 0.2% |
| streaming: new chat mock:long frame p95 | 1x | 3 | 16.8 | 16.8 | 16.7 | 16.8 | ms | 0.0% |
| streaming: new chat mock:long script (CDP) | 1x | 3 | 253 | 298 | 238 | 298 | ms | 0.7% |
| streaming: t200 mock:long frame p95 | 4x | 3 | 16.8 | 16.8 | 16.8 | 16.8 | ms | **6.6% noisy** |
| streaming: t200 mock:long script (CDP) | 4x | 3 | 874 | 1007 | 842 | 1007 | ms | 0.5% |
| streaming: new chat mock:long frame p95 | 4x | 3 | 16.8 | 16.8 | 16.7 | 16.8 | ms | 0.6% |
| streaming: new chat mock:long script (CDP) | 4x | 3 | 861 | 904 | 847 | 904 | ms | 2.6% |
| scrolling: t200 frame p95 | 1x | 2 | 16.7 | 16.8 | 16.7 | 16.8 | ms | 0.0% |
| scrolling: t200 script (CDP) | 1x | 2 | 302 | 405 | 302 | 405 | ms | 2.0% |
| scrolling: t200 frame p95 | 4x | 2 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.6% |
| scrolling: t200 script (CDP) | 4x | 2 | 1242 | 1303 | 1242 | 1303 | ms | 0.9% |
| scrolling: t1000 frame p95 | 1x | 2 | 16.7 | 16.8 | 16.7 | 16.8 | ms | 0.6% |
| scrolling: t1000 script (CDP) | 1x | 2 | 242 | 243 | 242 | 243 | ms | 1.2% |
| scrolling: t1000 frame p95 | 4x | 2 | 33.3 | 33.3 | 33.3 | 33.3 | ms | 0.0% |
| scrolling: t1000 script (CDP) | 4x | 2 | 1032 | 1139 | 1032 | 1139 | ms | 0.1% |
| typing: t200 key→frame p95 | 1x | 2 | 6.6 | 17.4 | 6.6 | 17.4 | ms | 1.1% |
| typing: t200 key→frame p95 | 4x | 2 | 20.1 | 20.2 | 20.1 | 20.2 | ms | 3.5% |
| typing: t1000 key→frame p95 | 1x | 2 | 15.4 | 17.2 | 15.4 | 17.2 | ms | 2.3% |
| typing: t200 while streaming key→frame p95 | 1x | 2 | 18.8 | 19.7 | 18.8 | 19.7 | ms | 4.3% |
| typing: t200 while streaming key→frame p95 | 4x | 2 | 57.2 | 58.2 | 57.2 | 58.2 | ms | **18.6% noisy** |
| sidebar: warm reload: list visible | 1x | 4 | 344 | 345 | 342 | 345 | ms | **25.4% noisy** |
| sidebar: open row menu | 1x | 4 | 41.1 | 45.1 | 40.5 | 45.1 | ms | 2.9% |
| sidebar: pin (click → row under Pinned) | 1x | 4 | 41.7 | 45.9 | 39.4 | 45.9 | ms | 1.5% |
| sidebar: warm reload: list visible | 4x | 3 | 446 | 586 | 436 | 586 | ms | **27.4% noisy** |
| sidebar: open row menu | 4x | 4 | 76.3 | 117 | 73.1 | 117 | ms | 4.3% |
| sidebar: pin (click → row under Pinned) | 4x | 4 | 69.6 | 105 | 68.9 | 105 | ms | **9.1% noisy** |
| new-chat: from t200: composer ready | 1x | 4 | 51.4 | 59.3 | 50.8 | 59.3 | ms | **5.2% noisy** |
| new-chat: from t200: composer ready | 4x | 4 | 99.9 | 122 | 96.1 | 122 | ms | **9.1% noisy** |
| new-chat: from t1000: composer ready | 1x | 3 | 46.7 | 53.9 | 45.9 | 53.9 | ms | 0.9% |
| memory: 1000-message thread open: JS heap | 1x | 2 | 26.1 MB | 26.1 MB | 26.1 MB | 26.1 MB | MB | 0.0% |
| memory: after 10 more chats: JS heap | 1x | 2 | 33.9 MB | 33.9 MB | 33.9 MB | 33.9 MB | MB | 0.0% |
| bundle: /chat/<id>: JS transferred | 1x | 1 | 988.3 kB | 988.3 kB | 988.3 kB | 988.3 kB | bytes | 0.0% |
| bundle: /chat/<id>: JS decoded | 1x | 1 | 2.88 MB | 2.88 MB | 2.88 MB | 2.88 MB | bytes | 0.0% |

## switch

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t4 complete | 1x | 10 | 48.0 | 54.3 | 37.2 | 54.6 | ms | 0.1% |
| t4 first paint | 1x | 10 | 3.7 | 18.5 | 2.8 | 20.7 | ms | 0.0% |
| t4 settled | 1x | 10 | 48.1 | 54.3 | 37.2 | 54.6 | ms | 0.1% |
| t4 long tasks | 1x | 10 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 longest task | 1x | 10 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 blocking time | 1x | 10 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 script (CDP) | 1x | 10 | 13.2 | 14.4 | 11.6 | 20.1 | ms | 1.7% |
| t4 layout (CDP) | 1x | 10 | 2.1 | 2.3 | 2.0 | 2.6 | ms | 1.8% |
| t4 style (CDP) | 1x | 10 | 7.0 | 7.5 | 6.8 | 7.9 | ms | 0.2% |
| t30 complete | 1x | 10 | 53.5 | 54.3 | 36.8 | 54.4 | ms | 0.2% |
| t30 first paint | 1x | 10 | 4.1 | 19.9 | 3.2 | 20.5 | ms | 2.4% |
| t30 settled | 1x | 10 | 53.5 | 54.3 | 36.8 | 54.4 | ms | 0.2% |
| t30 long tasks | 1x | 10 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t30 longest task | 1x | 10 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t30 blocking time | 1x | 10 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t30 script (CDP) | 1x | 10 | 12.6 | 13.4 | 12.0 | 20.0 | ms | 0.3% |
| t30 layout (CDP) | 1x | 10 | 2.6 | 2.7 | 2.4 | 3.1 | ms | 0.1% |
| t30 style (CDP) | 1x | 10 | 6.3 | 6.4 | 6.1 | 6.9 | ms | 0.8% |
| t200 complete | 1x | 8 | 53.7 | 55.0 | 38.1 | 55.0 | ms | 0.1% |
| t200 first paint | 1x | 8 | 19.4 | 20.5 | 4.3 | 20.5 | ms | 1.0% |
| t200 settled | 1x | 8 | 53.7 | 55.0 | 38.1 | 55.0 | ms | 0.1% |
| t200 long tasks | 1x | 8 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t200 longest task | 1x | 8 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 2.2% |
| t200 blocking time | 1x | 8 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t200 script (CDP) | 1x | 8 | 12.4 | 13.5 | 11.8 | 13.5 | ms | 0.1% |
| t200 layout (CDP) | 1x | 8 | 2.3 | 2.5 | 2.2 | 2.5 | ms | 2.8% |
| t200 style (CDP) | 1x | 8 | 7.8 | 8.2 | 7.7 | 8.2 | ms | 0.8% |
| t1000 complete | 1x | 5 | 53.3 | 67.0 | 50.3 | 67.0 | ms | 0.8% |
| t1000 first paint | 1x | 5 | 16.6 | 19.5 | 9.3 | 19.5 | ms | 1.0% |
| t1000 settled | 1x | 5 | 53.3 | 67.0 | 50.3 | 67.0 | ms | 0.8% |
| t1000 long tasks | 1x | 5 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.8% |
| t1000 longest task | 1x | 5 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.8% |
| t1000 blocking time | 1x | 5 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.2% |
| t1000 script (CDP) | 1x | 5 | 13.3 | 15.9 | 12.7 | 15.9 | ms | 1.1% |
| t1000 layout (CDP) | 1x | 5 | 3.1 | 3.3 | 2.9 | 3.3 | ms | 0.9% |
| t1000 style (CDP) | 1x | 5 | 16.5 | 17.2 | 16.0 | 17.2 | ms | 2.6% |
| t4 complete | 4x | 6 | 102 | 107 | 98.5 | 107 | ms | 0.2% |
| t4 first paint | 4x | 6 | 13.0 | 19.1 | 2.6 | 19.1 | ms | **11.7% noisy** |
| t4 settled | 4x | 6 | 109 | 113 | 106 | 113 | ms | 0.2% |
| t4 long tasks | 4x | 6 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 longest task | 4x | 6 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 blocking time | 4x | 6 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 script (CDP) | 4x | 6 | 51.8 | 54.9 | 50.5 | 54.9 | ms | **5.4% noisy** |
| t4 layout (CDP) | 4x | 6 | 8.5 | 9.0 | 8.1 | 9.0 | ms | 2.8% |
| t4 style (CDP) | 4x | 6 | 28.0 | 29.5 | 26.4 | 29.5 | ms | 2.2% |
| t30 complete | 4x | 6 | 104 | 109 | 100 | 109 | ms | 4.2% |
| t30 first paint | 4x | 6 | 3.9 | 18.0 | 2.6 | 18.0 | ms | **5.5% noisy** |
| t30 settled | 4x | 6 | 112 | 115 | 109 | 115 | ms | 4.2% |
| t30 long tasks | 4x | 6 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **9.0% noisy** |
| t30 longest task | 4x | 6 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **11.7% noisy** |
| t30 blocking time | 4x | 6 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **28.9% noisy** |
| t30 script (CDP) | 4x | 6 | 53.4 | 55.8 | 52.5 | 55.8 | ms | 2.4% |
| t30 layout (CDP) | 4x | 6 | 10.7 | 11.5 | 10.0 | 11.5 | ms | 4.3% |
| t30 style (CDP) | 4x | 6 | 25.5 | 25.8 | 24.0 | 25.8 | ms | **7.1% noisy** |
| t200 complete | 4x | 5 | 112 | 115 | 108 | 115 | ms | 5.0% |
| t200 first paint | 4x | 5 | 10.5 | 17.1 | 2.7 | 17.1 | ms | 1.2% |
| t200 settled | 4x | 5 | 117 | 123 | 115 | 123 | ms | **5.0% noisy** |
| t200 long tasks | 4x | 5 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.6% |
| t200 longest task | 4x | 5 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.4% |
| t200 blocking time | 4x | 5 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 2.1% |
| t200 script (CDP) | 4x | 5 | 52.8 | 57.4 | 50.3 | 57.4 | ms | **5.4% noisy** |
| t200 layout (CDP) | 4x | 5 | 10.2 | 12.2 | 10.1 | 12.2 | ms | 1.0% |
| t200 style (CDP) | 4x | 5 | 32.3 | 32.7 | 31.1 | 32.7 | ms | 0.7% |
| t1000 complete | 4x | 3 | 161 | 161 | 153 | 161 | ms | 1.6% |
| t1000 first paint | 4x | 3 | 8.5 | 8.7 | 2.8 | 8.7 | ms | 0.9% |
| t1000 settled | 4x | 3 | 171 | 176 | 166 | 176 | ms | 1.6% |
| t1000 long tasks | 4x | 3 | 84.0 | 86.0 | 83.0 | 86.0 | ms | 2.3% |
| t1000 longest task | 4x | 3 | 84.0 | 86.0 | 83.0 | 86.0 | ms | 1.3% |
| t1000 blocking time | 4x | 3 | 34.0 | 36.0 | 33.0 | 36.0 | ms | 2.4% |
| t1000 script (CDP) | 4x | 3 | 62.9 | 64.2 | 58.1 | 64.2 | ms | 1.3% |
| t1000 layout (CDP) | 4x | 3 | 12.8 | 13.7 | 12.4 | 13.7 | ms | 1.8% |
| t1000 style (CDP) | 4x | 3 | 67.0 | 67.2 | 65.3 | 67.2 | ms | 0.9% |

## first-open

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t30 complete | 1x | 4 | 95.4 | 110 | 92.3 | 110 | ms | – |
| t30 first paint | 1x | 4 | 45.0 | 59.4 | 41.9 | 59.4 | ms | – |
| t30 settled | 1x | 4 | 95.4 | 110 | 92.3 | 110 | ms | – |
| t30 long tasks | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | – |
| t30 longest task | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | – |
| t30 script (CDP) | 1x | 4 | 43.2 | 46.8 | 42.8 | 46.8 | ms | – |
| t30 layout (CDP) | 1x | 4 | 3.9 | 4.1 | 3.9 | 4.1 | ms | – |
| t30 style (CDP) | 1x | 4 | 12.8 | 13.1 | 12.2 | 13.1 | ms | – |
| t200 complete | 1x | 4 | 96.0 | 97.1 | 93.9 | 97.1 | ms | – |
| t200 first paint | 1x | 4 | 45.7 | 46.8 | 43.4 | 46.8 | ms | – |
| t200 settled | 1x | 4 | 96.0 | 97.2 | 93.9 | 97.2 | ms | – |
| t200 long tasks | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | – |
| t200 longest task | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | – |
| t200 script (CDP) | 1x | 4 | 41.1 | 42.6 | 40.6 | 42.6 | ms | – |
| t200 layout (CDP) | 1x | 4 | 5.0 | 5.4 | 4.9 | 5.4 | ms | – |
| t200 style (CDP) | 1x | 4 | 18.3 | 18.4 | 18.0 | 18.4 | ms | – |
| t1000 complete | 1x | 4 | 113 | 134 | 112 | 134 | ms | – |
| t1000 first paint | 1x | 4 | 62.4 | 81.2 | 61.7 | 81.2 | ms | – |
| t1000 settled | 1x | 4 | 113 | 134 | 112 | 134 | ms | – |
| t1000 long tasks | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | – |
| t1000 longest task | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | – |
| t1000 script (CDP) | 1x | 4 | 47.3 | 61.6 | 43.5 | 61.6 | ms | – |
| t1000 layout (CDP) | 1x | 4 | 5.4 | 6.1 | 5.3 | 6.1 | ms | – |
| t1000 style (CDP) | 1x | 4 | 34.9 | 40.4 | 34.1 | 40.4 | ms | – |
| t30 complete | 4x | 3 | 278 | 327 | 269 | 327 | ms | – |
| t30 first paint | 4x | 3 | 222 | 256 | 212 | 256 | ms | – |
| t30 settled | 4x | 3 | 314 | 392 | 301 | 392 | ms | – |
| t30 long tasks | 4x | 3 | 52.0 | 55.0 | 52.0 | 55.0 | ms | – |
| t30 longest task | 4x | 3 | 52.0 | 55.0 | 52.0 | 55.0 | ms | – |
| t30 script (CDP) | 4x | 3 | 206 | 267 | 197 | 267 | ms | – |
| t30 layout (CDP) | 4x | 3 | 18.3 | 19.1 | 16.6 | 19.1 | ms | – |
| t30 style (CDP) | 4x | 3 | 57.3 | 60.2 | 50.6 | 60.2 | ms | – |
| t200 complete | 4x | 3 | 293 | 299 | 279 | 299 | ms | – |
| t200 first paint | 4x | 3 | 229 | 238 | 211 | 238 | ms | – |
| t200 settled | 4x | 3 | 346 | 371 | 313 | 371 | ms | – |
| t200 long tasks | 4x | 3 | 68.0 | 70.0 | 66.0 | 70.0 | ms | – |
| t200 longest task | 4x | 3 | 68.0 | 70.0 | 66.0 | 70.0 | ms | – |
| t200 script (CDP) | 4x | 3 | 196 | 213 | 191 | 213 | ms | – |
| t200 layout (CDP) | 4x | 3 | 20.7 | 22.0 | 19.6 | 22.0 | ms | – |
| t200 style (CDP) | 4x | 3 | 76.5 | 76.7 | 71.1 | 76.7 | ms | – |
| t1000 complete | 4x | 3 | 364 | 372 | 349 | 372 | ms | – |
| t1000 first paint | 4x | 3 | 272 | 272 | 261 | 272 | ms | – |
| t1000 settled | 4x | 3 | 407 | 439 | 392 | 439 | ms | – |
| t1000 long tasks | 4x | 3 | 126 | 128 | 125 | 128 | ms | – |
| t1000 longest task | 4x | 3 | 126 | 128 | 125 | 128 | ms | – |
| t1000 script (CDP) | 4x | 3 | 189 | 205 | 177 | 205 | ms | – |
| t1000 layout (CDP) | 4x | 3 | 22.6 | 24.0 | 22.0 | 24.0 | ms | – |
| t1000 style (CDP) | 4x | 3 | 144 | 144 | 142 | 144 | ms | – |

## switch-after-reload

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t30 complete | 1x | 6 | 129 | 135 | 129 | 135 | ms | 0.4% |
| t30 first paint | 1x | 6 | 62.0 | 65.2 | 61.6 | 65.2 | ms | 2.2% |
| t30 settled | 1x | 6 | 129 | 135 | 129 | 135 | ms | 0.4% |
| t30 long tasks | 1x | 6 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 3.1% |
| t30 script (CDP) | 1x | 6 | 65.5 | 69.5 | 61.5 | 69.5 | ms | 3.4% |
| t200 complete | 1x | 6 | 142 | 212 | 135 | 212 | ms | 0.6% |
| t200 first paint | 1x | 6 | 64.5 | 110 | 62.6 | 110 | ms | 0.8% |
| t200 settled | 1x | 6 | 209 | 312 | 202 | 312 | ms | 0.6% |
| t200 long tasks | 1x | 6 | 66.0 | 171 | 63.0 | 171 | ms | 4.5% |
| t200 script (CDP) | 1x | 6 | 159 | 233 | 154 | 233 | ms | 0.1% |
| t30 complete | 4x | 4 | 395 | 436 | 382 | 436 | ms | 2.2% |
| t30 first paint | 4x | 4 | 288 | 316 | 275 | 316 | ms | 2.6% |
| t30 settled | 4x | 4 | 406 | 436 | 394 | 436 | ms | 2.1% |
| t30 long tasks | 4x | 4 | 173 | 234 | 166 | 234 | ms | 2.7% |
| t30 script (CDP) | 4x | 4 | 278 | 297 | 258 | 297 | ms | 1.7% |
| t200 complete | 4x | 4 | 533 | 546 | 531 | 546 | ms | 0.4% |
| t200 first paint | 4x | 4 | 290 | 292 | 289 | 292 | ms | 0.2% |
| t200 settled | 4x | 4 | 852 | 868 | 823 | 868 | ms | 0.4% |
| t200 long tasks | 4x | 4 | 560 | 572 | 557 | 572 | ms | 0.4% |
| t200 script (CDP) | 4x | 4 | 617 | 632 | 613 | 632 | ms | 0.2% |

## hard-load

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| warm t30 @0ms conversation visible | 1x | 5 | 456 | 460 | 437 | 460 | ms | **22.0% noisy** |
| warm t30 @0ms chat list visible | 1x | 5 | 342 | 347 | 332 | 347 | ms | **33.9% noisy** |
| warm t30 @0ms interactive | 1x | 5 | 384 | 389 | 373 | 389 | ms | 3.3% |
| warm t30 @0ms blocking time | 1x | 5 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.6% |
| warm t30 @0ms JS requests | 1x | 5 | 42 | 42 | 42 | 42 | count | – |
| warm t30 @0ms JS transferred | 1x | 5 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t30 @0ms JS decoded | 1x | 5 | 2.88 MB | 2.88 MB | 2.88 MB | 2.88 MB | bytes | 0.0% |
| warm t200 @0ms conversation visible | 1x | 5 | 453 | 468 | 452 | 468 | ms | **7.2% noisy** |
| warm t200 @0ms chat list visible | 1x | 5 | 343 | 350 | 334 | 350 | ms | **222.3% noisy** |
| warm t200 @0ms interactive | 1x | 5 | 385 | 393 | 379 | 393 | ms | 2.5% |
| warm t200 @0ms blocking time | 1x | 5 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.5% |
| warm t200 @0ms JS requests | 1x | 5 | 47 | 47 | 46 | 47 | count | – |
| warm t200 @0ms JS transferred | 1x | 5 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t200 @0ms JS decoded | 1x | 5 | 3.13 MB | 3.13 MB | 3.13 MB | 3.13 MB | bytes | 0.0% |
| warm t1000 @0ms conversation visible | 1x | 5 | 452 | 460 | 447 | 460 | ms | **6.3% noisy** |
| warm t1000 @0ms chat list visible | 1x | 5 | 340 | 346 | 335 | 346 | ms | 3.2% |
| warm t1000 @0ms interactive | 1x | 5 | 390 | 391 | 385 | 391 | ms | **6.6% noisy** |
| warm t1000 @0ms blocking time | 1x | 5 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **12.9% noisy** |
| warm t1000 @0ms JS requests | 1x | 5 | 49 | 49 | 49 | 49 | count | – |
| warm t1000 @0ms JS transferred | 1x | 5 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t1000 @0ms JS decoded | 1x | 5 | 3.34 MB | 3.34 MB | 3.34 MB | 3.34 MB | bytes | 0.0% |
| cold t30 @0ms conversation visible | 1x | 3 | 652 | 660 | 636 | 660 | ms | 2.5% |
| cold t30 @0ms chat list visible | 1x | 3 | 436 | 444 | 173 | 444 | ms | 1.2% |
| cold t30 @0ms interactive | 1x | 3 | 900 | 912 | 892 | 912 | ms | 3.6% |
| cold t30 @0ms blocking time | 1x | 3 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **12.6% noisy** |
| cold t30 @0ms JS requests | 1x | 3 | 42 | 42 | 42 | 42 | count | – |
| cold t30 @0ms JS transferred | 1x | 3 | 988.3 kB | 988.3 kB | 988.3 kB | 988.3 kB | bytes | 0.0% |
| cold t30 @0ms JS decoded | 1x | 3 | 2.88 MB | 2.88 MB | 2.88 MB | 2.88 MB | bytes | 0.0% |
| cold t200 @0ms conversation visible | 1x | 3 | 662 | 662 | 616 | 662 | ms | 1.4% |
| cold t200 @0ms chat list visible | 1x | 3 | 424 | 444 | 184 | 444 | ms | 2.9% |
| cold t200 @0ms interactive | 1x | 3 | 902 | 909 | 897 | 909 | ms | 0.6% |
| cold t200 @0ms blocking time | 1x | 3 | 0.0 | 25.0 | 0.0 | 25.0 | ms | 0.1% |
| cold t200 @0ms JS requests | 1x | 3 | 47 | 47 | 47 | 47 | count | – |
| cold t200 @0ms JS transferred | 1x | 3 | 1.04 MB | 1.04 MB | 1.04 MB | 1.04 MB | bytes | 0.0% |
| cold t200 @0ms JS decoded | 1x | 3 | 3.13 MB | 3.13 MB | 3.13 MB | 3.13 MB | bytes | 0.0% |
| cold t1000 @0ms conversation visible | 1x | 3 | 662 | 704 | 660 | 704 | ms | 0.3% |
| cold t1000 @0ms chat list visible | 1x | 3 | 466 | 500 | 459 | 500 | ms | 1.6% |
| cold t1000 @0ms interactive | 1x | 3 | 969 | 1016 | 963 | 1016 | ms | 0.2% |
| cold t1000 @0ms blocking time | 1x | 3 | 117 | 119 | 83.0 | 119 | ms | 0.4% |
| cold t1000 @0ms JS requests | 1x | 3 | 49 | 49 | 49 | 49 | count | – |
| cold t1000 @0ms JS transferred | 1x | 3 | 1.06 MB | 1.06 MB | 1.06 MB | 1.06 MB | bytes | 0.0% |
| cold t1000 @0ms JS decoded | 1x | 3 | 3.34 MB | 3.34 MB | 3.34 MB | 3.34 MB | bytes | 0.0% |
| warm t30 @100ms conversation visible | 1x | 4 | 305 | 323 | 300 | 323 | ms | 1.2% |
| warm t30 @100ms chat list visible | 1x | 4 | 185 | 189 | 185 | 189 | ms | 2.7% |
| warm t30 @100ms interactive | 1x | 4 | 220 | 224 | 218 | 224 | ms | 2.2% |
| warm t30 @100ms blocking time | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| warm t30 @100ms JS requests | 1x | 4 | 41 | 41 | 41 | 41 | count | – |
| warm t30 @100ms JS transferred | 1x | 4 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t30 @100ms JS decoded | 1x | 4 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| warm t200 @100ms conversation visible | 1x | 4 | 326 | 572 | 310 | 572 | ms | 0.2% |
| warm t200 @100ms chat list visible | 1x | 4 | 174 | 193 | 173 | 193 | ms | 0.3% |
| warm t200 @100ms interactive | 1x | 4 | 233 | 501 | 214 | 501 | ms | 0.2% |
| warm t200 @100ms blocking time | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.4% |
| warm t200 @100ms JS requests | 1x | 4 | 46 | 47 | 46 | 47 | count | – |
| warm t200 @100ms JS transferred | 1x | 4 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t200 @100ms JS decoded | 1x | 4 | 3.13 MB | 3.13 MB | 3.13 MB | 3.13 MB | bytes | 0.0% |
| cold t30 @100ms conversation visible | 1x | 3 | 1315 | 1323 | 1305 | 1323 | ms | 0.3% |
| cold t30 @100ms chat list visible | 1x | 3 | 297 | 579 | 294 | 579 | ms | 0.3% |
| cold t30 @100ms interactive | 1x | 3 | 1116 | 1120 | 1109 | 1120 | ms | 0.1% |
| cold t30 @100ms blocking time | 1x | 3 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 4.0% |
| cold t30 @100ms JS requests | 1x | 3 | 41 | 41 | 41 | 41 | count | – |
| cold t30 @100ms JS transferred | 1x | 3 | 984.9 kB | 984.9 kB | 984.9 kB | 984.9 kB | bytes | 0.0% |
| cold t30 @100ms JS decoded | 1x | 3 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| cold t200 @100ms conversation visible | 1x | 3 | 1312 | 1339 | 1312 | 1339 | ms | 0.8% |
| cold t200 @100ms chat list visible | 1x | 3 | 290 | 293 | 288 | 293 | ms | 0.8% |
| cold t200 @100ms interactive | 1x | 3 | 1106 | 1110 | 1104 | 1110 | ms | 0.9% |
| cold t200 @100ms blocking time | 1x | 3 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.7% |
| cold t200 @100ms JS requests | 1x | 3 | 43 | 43 | 41 | 43 | count | – |
| cold t200 @100ms JS transferred | 1x | 3 | 1.02 MB | 1.02 MB | 984.9 kB | 1.02 MB | bytes | 0.0% |
| cold t200 @100ms JS decoded | 1x | 3 | 3.04 MB | 3.04 MB | 2.87 MB | 3.04 MB | bytes | 0.0% |
| warm t30 @0ms conversation visible | 4x | 3 | 977 | 1045 | 943 | 1045 | ms | 0.6% |
| warm t30 @0ms chat list visible | 4x | 3 | 471 | 502 | 457 | 502 | ms | 0.0% |
| warm t30 @0ms interactive | 4x | 3 | 589 | 663 | 565 | 663 | ms | 0.8% |
| warm t30 @0ms blocking time | 4x | 3 | 48.0 | 369 | 48.0 | 369 | ms | 1.3% |
| warm t30 @0ms JS requests | 4x | 3 | 41 | 41 | 41 | 41 | count | – |
| warm t30 @0ms JS transferred | 4x | 3 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t30 @0ms JS decoded | 4x | 3 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| warm t200 @0ms conversation visible | 4x | 3 | 1040 | 1051 | 974 | 1051 | ms | 0.5% |
| warm t200 @0ms chat list visible | 4x | 3 | 457 | 471 | 440 | 471 | ms | 1.5% |
| warm t200 @0ms interactive | 4x | 3 | 626 | 639 | 594 | 639 | ms | 0.7% |
| warm t200 @0ms blocking time | 4x | 3 | 79.0 | 440 | 58.0 | 440 | ms | 0.7% |
| warm t200 @0ms JS requests | 4x | 3 | 46 | 46 | 46 | 46 | count | – |
| warm t200 @0ms JS transferred | 4x | 3 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t200 @0ms JS decoded | 4x | 3 | 3.13 MB | 3.13 MB | 3.13 MB | 3.13 MB | bytes | 0.0% |
| cold t30 @0ms conversation visible | 4x | 2 | 2112 | 2468 | 2112 | 2468 | ms | 1.3% |
| cold t30 @0ms chat list visible | 4x | 2 | 691 | 723 | 691 | 723 | ms | 3.5% |
| cold t30 @0ms interactive | 4x | 2 | 1169 | 1604 | 1169 | 1604 | ms | 1.5% |
| cold t30 @0ms blocking time | 4x | 2 | 208 | 332 | 208 | 332 | ms | 0.5% |
| cold t30 @0ms JS requests | 4x | 2 | 41 | 41 | 41 | 41 | count | – |
| cold t30 @0ms JS transferred | 4x | 2 | 984.9 kB | 984.9 kB | 984.9 kB | 984.9 kB | bytes | 0.0% |
| cold t30 @0ms JS decoded | 4x | 2 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| cold t200 @0ms conversation visible | 4x | 2 | 2241 | 2524 | 2241 | 2524 | ms | 1.1% |
| cold t200 @0ms chat list visible | 4x | 2 | 757 | 805 | 757 | 805 | ms | 0.7% |
| cold t200 @0ms interactive | 4x | 2 | 1071 | 1664 | 1071 | 1664 | ms | 1.0% |
| cold t200 @0ms blocking time | 4x | 2 | 132 | 292 | 132 | 292 | ms | 0.9% |
| cold t200 @0ms JS requests | 4x | 2 | 46 | 46 | 46 | 46 | count | – |
| cold t200 @0ms JS transferred | 4x | 2 | 1.04 MB | 1.04 MB | 1.04 MB | 1.04 MB | bytes | 0.0% |
| cold t200 @0ms JS decoded | 4x | 2 | 3.13 MB | 3.13 MB | 3.13 MB | 3.13 MB | bytes | 0.0% |

## streaming

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t200 mock:long frame median | 1x | 3 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 mock:long frame p95 | 1x | 3 | 16.8 | 16.8 | 16.7 | 16.8 | ms | 0.0% |
| t200 mock:long frame p99 | 1x | 3 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 mock:long frame max | 1x | 3 | 16.8 | 16.8 | 16.8 | 16.8 | ms | **32.9% noisy** |
| t200 mock:long frames over 50ms | 1x | 3 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:long long tasks | 1x | 3 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **43.3% noisy** |
| t200 mock:long script (CDP) | 1x | 3 | 214 | 233 | 206 | 233 | ms | 0.2% |
| t200 mock:long stream duration | 1x | 3 | 3237 | 3249 | 3203 | 3249 | ms | 0.3% |
| t200 mock:long view jumps up | 1x | 3 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:long largest scroll move | 1x | 3 | 472 px | 472 px | 472 px | 472 px | px | 0.0% |
| t200 mock:long end from bottom | 1x | 3 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| t200 mock:long frames | 1x | 3 | 194 | 195 | 192 | 195 | count | – |
| t200 mock:markdown frame median | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 mock:markdown frame p95 | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 mock:markdown frame p99 | 1x | 2 | 16.8 | 33.3 | 16.8 | 33.3 | ms | **33.1% noisy** |
| t200 mock:markdown frame max | 1x | 2 | 16.8 | 33.3 | 16.8 | 33.3 | ms | **33.1% noisy** |
| t200 mock:markdown frames over 50ms | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:markdown long tasks | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **48.0% noisy** |
| t200 mock:markdown script (CDP) | 1x | 2 | 134 | 212 | 134 | 212 | ms | 3.0% |
| t200 mock:markdown stream duration | 1x | 2 | 1664 | 1667 | 1664 | 1667 | ms | 2.4% |
| t200 mock:markdown view jumps up | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:markdown largest scroll move | 1x | 2 | 472 px | 472 px | 472 px | 472 px | px | 0.0% |
| t200 mock:markdown end from bottom | 1x | 2 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| t200 mock:markdown frames | 1x | 2 | 99 | 100 | 99 | 100 | count | – |
| new chat mock:long frame median | 1x | 3 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:long frame p95 | 1x | 3 | 16.8 | 16.8 | 16.7 | 16.8 | ms | 0.0% |
| new chat mock:long frame p99 | 1x | 3 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| new chat mock:long frame max | 1x | 3 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| new chat mock:long frames over 50ms | 1x | 3 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:long long tasks | 1x | 3 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| new chat mock:long script (CDP) | 1x | 3 | 253 | 298 | 238 | 298 | ms | 0.7% |
| new chat mock:long stream duration | 1x | 3 | 3270 | 3296 | 3234 | 3296 | ms | 0.9% |
| new chat mock:long view jumps up | 1x | 3 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:long largest scroll move | 1x | 3 | 35 px | 57 px | 35 px | 57 px | px | 0.0% |
| new chat mock:long end from bottom | 1x | 3 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| new chat mock:long frames | 1x | 3 | 196 | 198 | 194 | 198 | count | – |
| new chat mock:markdown frame median | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:markdown frame p95 | 1x | 2 | 16.7 | 16.8 | 16.7 | 16.8 | ms | 0.0% |
| new chat mock:markdown frame p99 | 1x | 2 | 33.3 | 66.7 | 33.3 | 66.7 | ms | **49.5% noisy** |
| new chat mock:markdown frame max | 1x | 2 | 33.3 | 66.7 | 33.3 | 66.7 | ms | **49.5% noisy** |
| new chat mock:markdown frames over 50ms | 1x | 2 | 0 | 1 | 0 | 1 | count | – |
| new chat mock:markdown long tasks | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| new chat mock:markdown script (CDP) | 1x | 2 | 197 | 209 | 197 | 209 | ms | 1.1% |
| new chat mock:markdown stream duration | 1x | 2 | 1666 | 1683 | 1666 | 1683 | ms | 0.0% |
| new chat mock:markdown view jumps up | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:markdown largest scroll move | 1x | 2 | 75 px | 96 px | 75 px | 96 px | px | **21.9% noisy** |
| new chat mock:markdown end from bottom | 1x | 2 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| new chat mock:markdown frames | 1x | 2 | 97 | 99 | 97 | 99 | count | – |
| t200 mock:long frame median | 4x | 3 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 mock:long frame p95 | 4x | 3 | 16.8 | 16.8 | 16.8 | 16.8 | ms | **6.6% noisy** |
| t200 mock:long frame p99 | 4x | 3 | 33.3 | 33.4 | 33.3 | 33.4 | ms | **6.6% noisy** |
| t200 mock:long frame max | 4x | 3 | 33.4 | 50.0 | 33.4 | 50.0 | ms | **6.6% noisy** |
| t200 mock:long frames over 50ms | 4x | 3 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:long long tasks | 4x | 3 | 64.0 | 67.0 | 56.0 | 67.0 | ms | 0.5% |
| t200 mock:long script (CDP) | 4x | 3 | 874 | 1007 | 842 | 1007 | ms | 0.5% |
| t200 mock:long stream duration | 4x | 3 | 3228 | 3572 | 3226 | 3572 | ms | **5.8% noisy** |
| t200 mock:long view jumps up | 4x | 3 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:long largest scroll move | 4x | 3 | 472 px | 472 px | 472 px | 472 px | px | 0.0% |
| t200 mock:long end from bottom | 4x | 3 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| t200 mock:long frames | 4x | 3 | 192 | 210 | 190 | 210 | count | – |
| t200 mock:markdown frame median | 4x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 mock:markdown frame p95 | 4x | 2 | 16.8 | 16.8 | 16.8 | 16.8 | ms | **7.1% noisy** |
| t200 mock:markdown frame p99 | 4x | 2 | 50.0 | 183 | 50.0 | 183 | ms | **7.1% noisy** |
| t200 mock:markdown frame max | 4x | 2 | 50.0 | 183 | 50.0 | 183 | ms | **7.1% noisy** |
| t200 mock:markdown frames over 50ms | 4x | 2 | 0 | 2 | 0 | 2 | count | – |
| t200 mock:markdown long tasks | 4x | 2 | 60.0 | 180 | 60.0 | 180 | ms | 1.8% |
| t200 mock:markdown script (CDP) | 4x | 2 | 604 | 727 | 604 | 727 | ms | 1.8% |
| t200 mock:markdown stream duration | 4x | 2 | 1688 | 1716 | 1688 | 1716 | ms | 2.2% |
| t200 mock:markdown view jumps up | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:markdown largest scroll move | 4x | 2 | 472 px | 472 px | 472 px | 472 px | px | 0.0% |
| t200 mock:markdown end from bottom | 4x | 2 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| t200 mock:markdown frames | 4x | 2 | 86 | 96 | 86 | 96 | count | – |
| new chat mock:long frame median | 4x | 3 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:long frame p95 | 4x | 3 | 16.8 | 16.8 | 16.7 | 16.8 | ms | 0.6% |
| new chat mock:long frame p99 | 4x | 3 | 33.3 | 33.4 | 33.3 | 33.4 | ms | 0.0% |
| new chat mock:long frame max | 4x | 3 | 33.4 | 50.1 | 33.3 | 50.1 | ms | 0.1% |
| new chat mock:long frames over 50ms | 4x | 3 | 0 | 1 | 0 | 1 | count | – |
| new chat mock:long long tasks | 4x | 3 | 58.0 | 60.0 | 58.0 | 60.0 | ms | 4.3% |
| new chat mock:long script (CDP) | 4x | 3 | 861 | 904 | 847 | 904 | ms | 2.6% |
| new chat mock:long stream duration | 4x | 3 | 3216 | 3253 | 3211 | 3253 | ms | 1.7% |
| new chat mock:long view jumps up | 4x | 3 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:long largest scroll move | 4x | 3 | 35 px | 35 px | 35 px | 35 px | px | 0.0% |
| new chat mock:long end from bottom | 4x | 3 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| new chat mock:long frames | 4x | 3 | 191 | 194 | 191 | 194 | count | – |
| new chat mock:markdown frame median | 4x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:markdown frame p95 | 4x | 2 | 16.8 | 33.3 | 16.8 | 33.3 | ms | **33.4% noisy** |
| new chat mock:markdown frame p99 | 4x | 2 | 217 | 317 | 217 | 317 | ms | **18.8% noisy** |
| new chat mock:markdown frame max | 4x | 2 | 217 | 317 | 217 | 317 | ms | **18.8% noisy** |
| new chat mock:markdown frames over 50ms | 4x | 2 | 1 | 2 | 1 | 2 | count | – |
| new chat mock:markdown long tasks | 4x | 2 | 244 | 354 | 244 | 354 | ms | **30.7% noisy** |
| new chat mock:markdown script (CDP) | 4x | 2 | 771 | 858 | 771 | 858 | ms | **21.2% noisy** |
| new chat mock:markdown stream duration | 4x | 2 | 1679 | 1787 | 1679 | 1787 | ms | 4.0% |
| new chat mock:markdown view jumps up | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:markdown largest scroll move | 4x | 2 | 104 px | 138 px | 104 px | 138 px | px | 0.0% |
| new chat mock:markdown end from bottom | 4x | 2 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| new chat mock:markdown frames | 4x | 2 | 78 | 83 | 78 | 83 | count | – |

## scrolling

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t200 frame median | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 frame p95 | 1x | 2 | 16.7 | 16.8 | 16.7 | 16.8 | ms | 0.0% |
| t200 frame p99 | 1x | 2 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 frame max | 1x | 2 | 66.7 | 100 | 66.7 | 100 | ms | 0.0% |
| t200 frames over 50ms | 1x | 2 | 1 | 2 | 1 | 2 | count | – |
| t200 long tasks | 1x | 2 | 114 | 196 | 114 | 196 | ms | 0.0% |
| t200 script (CDP) | 1x | 2 | 302 | 405 | 302 | 405 | ms | 2.0% |
| t200 layout+style (CDP) | 1x | 2 | 214 | 235 | 214 | 235 | ms | 1.6% |
| t200 items painted late | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shifts | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shift score | 1x | 2 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t200 distance scrolled | 1x | 2 | 11164 px | 11166 px | 11164 px | 11166 px | px | 0.0% |
| t200 scroll speed | 1x | 2 | 1762 px | 1767 px | 1762 px | 1767 px | px | 1.1% |
| t200 frame median | 4x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 frame p95 | 4x | 2 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.6% |
| t200 frame p99 | 4x | 2 | 33.4 | 33.4 | 33.4 | 33.4 | ms | 0.0% |
| t200 frame max | 4x | 2 | 267 | 267 | 267 | 267 | ms | 0.0% |
| t200 frames over 50ms | 4x | 2 | 2 | 2 | 2 | 2 | count | – |
| t200 long tasks | 4x | 2 | 445 | 490 | 445 | 490 | ms | **100.0% noisy** |
| t200 script (CDP) | 4x | 2 | 1242 | 1303 | 1242 | 1303 | ms | 0.9% |
| t200 layout+style (CDP) | 4x | 2 | 882 | 908 | 882 | 908 | ms | 1.2% |
| t200 items painted late | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shifts | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shift score | 4x | 2 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t200 distance scrolled | 4x | 2 | 11164 px | 11166 px | 11164 px | 11166 px | px | 0.0% |
| t200 scroll speed | 4x | 2 | 1480 px | 1487 px | 1480 px | 1487 px | px | 0.3% |
| t1000 frame median | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t1000 frame p95 | 1x | 2 | 16.7 | 16.8 | 16.7 | 16.8 | ms | 0.6% |
| t1000 frame p99 | 1x | 2 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t1000 frame max | 1x | 2 | 49.9 | 50.1 | 49.9 | 50.1 | ms | 0.0% |
| t1000 frames over 50ms | 1x | 2 | 0 | 1 | 0 | 1 | count | – |
| t1000 long tasks | 1x | 2 | 0.0 | 50.0 | 0.0 | 50.0 | ms | 0.0% |
| t1000 script (CDP) | 1x | 2 | 242 | 243 | 242 | 243 | ms | 1.2% |
| t1000 layout+style (CDP) | 1x | 2 | 321 | 321 | 321 | 321 | ms | 0.2% |
| t1000 items painted late | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shifts | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shift score | 1x | 2 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t1000 distance scrolled | 1x | 2 | 11512 px | 11512 px | 11512 px | 11512 px | px | 0.0% |
| t1000 scroll speed | 1x | 2 | 1833 px | 1843 px | 1833 px | 1843 px | px | 0.4% |
| t1000 frame median | 4x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t1000 frame p95 | 4x | 2 | 33.3 | 33.3 | 33.3 | 33.3 | ms | 0.0% |
| t1000 frame p99 | 4x | 2 | 50.0 | 50.0 | 50.0 | 50.0 | ms | **25.0% noisy** |
| t1000 frame max | 4x | 2 | 217 | 283 | 217 | 283 | ms | 0.0% |
| t1000 frames over 50ms | 4x | 2 | 4 | 4 | 4 | 4 | count | – |
| t1000 long tasks | 4x | 2 | 548 | 694 | 548 | 694 | ms | 2.6% |
| t1000 script (CDP) | 4x | 2 | 1032 | 1139 | 1032 | 1139 | ms | 0.1% |
| t1000 layout+style (CDP) | 4x | 2 | 1317 | 1366 | 1317 | 1366 | ms | 0.5% |
| t1000 items painted late | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shifts | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shift score | 4x | 2 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t1000 distance scrolled | 4x | 2 | 11565 px | 11565 px | 11565 px | 11565 px | px | 0.0% |
| t1000 scroll speed | 4x | 2 | 1487 px | 1500 px | 1487 px | 1500 px | px | 1.6% |

## typing

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t200 key→frame median | 1x | 2 | 5.1 | 5.3 | 5.1 | 5.3 | ms | 2.5% |
| t200 key→frame p95 | 1x | 2 | 6.6 | 17.4 | 6.6 | 17.4 | ms | 1.1% |
| t200 key→frame max | 1x | 2 | 17.8 | 17.9 | 17.8 | 17.9 | ms | 2.9% |
| t200 keys with event ≥16ms | 1x | 2 | 0.013 | 0.300 | 0.013 | 0.300 | ratio | 0.0% |
| t200 event duration p95 (≥16ms only) | 1x | 2 | 16.0 | 16.0 | 16.0 | 16.0 | ms | **16.7% noisy** |
| t200 event duration max | 1x | 2 | 16.0 | 16.0 | 16.0 | 16.0 | ms | 0.0% |
| t200 event processing max | 1x | 2 | 0.1 | 0.5 | 0.1 | 0.5 | ms | 0.0% |
| t200 frame p95 | 1x | 2 | 16.7 | 16.8 | 16.7 | 16.8 | ms | 0.0% |
| t200 frames over 50ms | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 long tasks | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t200 script (CDP) | 1x | 2 | 139 | 158 | 139 | 158 | ms | 2.2% |
| t200 key→frame median | 4x | 2 | 14.4 | 14.6 | 14.4 | 14.6 | ms | 3.0% |
| t200 key→frame p95 | 4x | 2 | 20.1 | 20.2 | 20.1 | 20.2 | ms | 3.5% |
| t200 key→frame max | 4x | 2 | 21.8 | 21.8 | 21.8 | 21.8 | ms | 4.8% |
| t200 keys with event ≥16ms | 4x | 2 | 1.000 | 1.000 | 1.000 | 1.000 | ratio | 0.0% |
| t200 event duration p95 (≥16ms only) | 4x | 2 | 24.0 | 24.0 | 24.0 | 24.0 | ms | 4.5% |
| t200 event duration max | 4x | 2 | 24.0 | 24.0 | 24.0 | 24.0 | ms | 4.3% |
| t200 event processing max | 4x | 2 | 0.8 | 0.8 | 0.8 | 0.8 | ms | **33.3% noisy** |
| t200 frame p95 | 4x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 frames over 50ms | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 long tasks | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 3.5% |
| t200 script (CDP) | 4x | 2 | 519 | 523 | 519 | 523 | ms | 3.7% |
| t1000 key→frame median | 1x | 2 | 7.7 | 12.8 | 7.7 | 12.8 | ms | 0.9% |
| t1000 key→frame p95 | 1x | 2 | 15.4 | 17.2 | 15.4 | 17.2 | ms | 2.3% |
| t1000 key→frame max | 1x | 2 | 17.8 | 18.0 | 17.8 | 18.0 | ms | 2.5% |
| t1000 keys with event ≥16ms | 1x | 2 | 0.300 | 0.688 | 0.300 | 0.688 | ratio | 0.0% |
| t1000 event duration p95 (≥16ms only) | 1x | 2 | 16.0 | 16.0 | 16.0 | 16.0 | ms | **27.5% noisy** |
| t1000 event duration max | 1x | 2 | 16.0 | 16.0 | 16.0 | 16.0 | ms | 0.0% |
| t1000 event processing max | 1x | 2 | 0.2 | 0.3 | 0.2 | 0.3 | ms | 0.0% |
| t1000 frame p95 | 1x | 2 | 16.7 | 16.8 | 16.7 | 16.8 | ms | **9.9% noisy** |
| t1000 frames over 50ms | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t1000 long tasks | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.5% |
| t1000 script (CDP) | 1x | 2 | 144 | 153 | 144 | 153 | ms | 1.6% |
| t200 while streaming key→frame median | 1x | 2 | 12.5 | 12.9 | 12.5 | 12.9 | ms | 0.1% |
| t200 while streaming key→frame p95 | 1x | 2 | 18.8 | 19.7 | 18.8 | 19.7 | ms | 4.3% |
| t200 while streaming key→frame max | 1x | 2 | 24.2 | 35.8 | 24.2 | 35.8 | ms | **40.6% noisy** |
| t200 while streaming keys with event ≥16ms | 1x | 2 | 0.651 | 0.674 | 0.651 | 0.674 | ratio | 0.0% |
| t200 while streaming event duration p95 (≥16ms only) | 1x | 2 | 24.0 | 32.0 | 24.0 | 32.0 | ms | **18.2% noisy** |
| t200 while streaming event duration max | 1x | 2 | 32.0 | 72.0 | 32.0 | 72.0 | ms | **8.3% noisy** |
| t200 while streaming event processing max | 1x | 2 | 0.6 | 2.2 | 0.6 | 2.2 | ms | **33.3% noisy** |
| t200 while streaming frame p95 | 1x | 2 | 16.7 | 16.8 | 16.7 | 16.8 | ms | 0.1% |
| t200 while streaming frames over 50ms | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 while streaming long tasks | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.4% |
| t200 while streaming script (CDP) | 1x | 2 | 325 | 361 | 325 | 361 | ms | 0.4% |
| t200 while streaming key→frame median | 4x | 2 | 31.6 | 31.8 | 31.6 | 31.8 | ms | 2.6% |
| t200 while streaming key→frame p95 | 4x | 2 | 57.2 | 58.2 | 57.2 | 58.2 | ms | **18.6% noisy** |
| t200 while streaming key→frame max | 4x | 2 | 59.3 | 67.3 | 59.3 | 67.3 | ms | **18.6% noisy** |
| t200 while streaming keys with event ≥16ms | 4x | 2 | 1.000 | 1.000 | 1.000 | 1.000 | ratio | 0.0% |
| t200 while streaming event duration p95 (≥16ms only) | 4x | 2 | 40.0 | 48.0 | 40.0 | 48.0 | ms | **14.0% noisy** |
| t200 while streaming event duration max | 4x | 2 | 48.0 | 72.0 | 48.0 | 72.0 | ms | **14.0% noisy** |
| t200 while streaming event processing max | 4x | 2 | 1.2 | 1.6 | 1.2 | 1.6 | ms | **25.0% noisy** |
| t200 while streaming frame p95 | 4x | 2 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 while streaming frames over 50ms | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 while streaming long tasks | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **7.4% noisy** |
| t200 while streaming script (CDP) | 4x | 2 | 1078 | 1157 | 1078 | 1157 | ms | **7.7% noisy** |

## sidebar

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| warm reload: list visible | 1x | 4 | 344 | 345 | 342 | 345 | ms | **25.4% noisy** |
| list scroll frame median | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| list scroll frame p95 | 1x | 2 | 16.8 | 16.8 | 16.8 | 16.8 | ms | **33.2% noisy** |
| list scroll frame max | 1x | 2 | 50.0 | 50.1 | 50.0 | 50.1 | ms | **33.4% noisy** |
| list scroll frames over 50ms | 1x | 2 | 0 | 1 | 0 | 1 | count | – |
| list scroll long tasks | 1x | 2 | 51.0 | 52.0 | 51.0 | 52.0 | ms | **10.0% noisy** |
| list scroll script (CDP) | 1x | 2 | 432 | 456 | 432 | 456 | ms | 4.5% |
| list scroll rows before | 1x | 2 | 30 | 30 | 30 | 30 | count | – |
| list scroll rows after | 1x | 2 | 930 | 930 | 930 | 930 | count | – |
| open row menu | 1x | 4 | 41.1 | 45.1 | 40.5 | 45.1 | ms | 2.9% |
| pin (click → row under Pinned) | 1x | 4 | 41.7 | 45.9 | 39.4 | 45.9 | ms | 1.5% |
| warm reload: list visible | 4x | 3 | 446 | 586 | 436 | 586 | ms | **27.4% noisy** |
| list scroll frame median | 4x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| list scroll frame p95 | 4x | 1 | 83.3 | 83.3 | 83.3 | 83.3 | ms | **15.3% noisy** |
| list scroll frame max | 4x | 1 | 300 | 300 | 300 | 300 | ms | **12.5% noisy** |
| list scroll frames over 50ms | 4x | 1 | 25 | 25 | 25 | 25 | count | – |
| list scroll long tasks | 4x | 1 | 1136 | 1136 | 1136 | 1136 | ms | **6.5% noisy** |
| list scroll script (CDP) | 4x | 1 | 1681 | 1681 | 1681 | 1681 | ms | **10.6% noisy** |
| list scroll rows before | 4x | 1 | 30 | 30 | 30 | 30 | count | – |
| list scroll rows after | 4x | 1 | 780 | 780 | 780 | 780 | count | – |
| open row menu | 4x | 4 | 76.3 | 117 | 73.1 | 117 | ms | 4.3% |
| pin (click → row under Pinned) | 4x | 4 | 69.6 | 105 | 68.9 | 105 | ms | **9.1% noisy** |

## new-chat

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| from t200: composer ready | 1x | 4 | 51.4 | 59.3 | 50.8 | 59.3 | ms | **5.2% noisy** |
| from t200: script (CDP) | 1x | 4 | 21.2 | 34.5 | 20.7 | 34.5 | ms | 1.2% |
| from t200: composer ready | 4x | 4 | 99.9 | 122 | 96.1 | 122 | ms | **9.1% noisy** |
| from t200: script (CDP) | 4x | 4 | 72.7 | 94.0 | 67.8 | 94.0 | ms | **8.0% noisy** |
| from t1000: composer ready | 1x | 3 | 46.7 | 53.9 | 45.9 | 53.9 | ms | 0.9% |
| from t1000: script (CDP) | 1x | 3 | 24.2 | 24.3 | 18.1 | 24.3 | ms | **8.7% noisy** |
| first message: first text on screen | 1x | 2 | 303 | 404 | 303 | 404 | ms | 4.4% |

- first message: first text on screen: mock model pacing dominates; not app-bound

## memory

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| small chat: JS heap | 1x | 2 | 17.3 MB | 17.3 MB | 17.3 MB | 17.3 MB | MB | 0.0% |
| small chat: DOM nodes (CDP) | 1x | 2 | 713 | 715 | 713 | 715 | count | – |
| small chat: elements in document | 1x | 2 | 501 | 502 | 501 | 502 | count | – |
| 1000-message thread open: JS heap | 1x | 2 | 26.1 MB | 26.1 MB | 26.1 MB | 26.1 MB | MB | 0.0% |
| 1000-message thread open: DOM nodes (CDP) | 1x | 2 | 3742 | 3744 | 3742 | 3744 | count | – |
| 1000-message thread open: elements in document | 1x | 2 | 2177 | 2178 | 2177 | 2178 | count | – |
| after 10 more chats: JS heap | 1x | 2 | 33.9 MB | 33.9 MB | 33.9 MB | 33.9 MB | MB | 0.0% |
| after 10 more chats: DOM nodes (CDP) | 1x | 2 | 5595 | 5597 | 5595 | 5597 | count | – |
| after 10 more chats: elements in document | 1x | 2 | 3483 | 3484 | 3483 | 3484 | count | – |
| elements per assistant message (t200) | 1x | 2 | 192.8 | 192.8 | 192.8 | 192.8 | count | – |
| elements per user message (t200) | 1x | 2 | 4 | 4 | 4 | 4 | count | – |
| largest assistant message (t200) | 1x | 2 | 267 | 267 | 267 | 267 | count | – |

## bundle

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| /: JS requests | 1x | 1 | 41 | 41 | 41 | 41 | count | – |
| /: JS transferred | 1x | 1 | 986.2 kB | 986.2 kB | 986.2 kB | 986.2 kB | bytes | 0.0% |
| /: JS decoded | 1x | 1 | 2.88 MB | 2.88 MB | 2.88 MB | 2.88 MB | bytes | 0.0% |
| /chat/<id>: JS requests | 1x | 1 | 42 | 42 | 42 | 42 | count | – |
| /chat/<id>: JS transferred | 1x | 1 | 988.3 kB | 988.3 kB | 988.3 kB | 988.3 kB | bytes | 0.0% |
| /chat/<id>: JS decoded | 1x | 1 | 2.88 MB | 2.88 MB | 2.88 MB | 2.88 MB | bytes | 0.0% |
| /settings: JS requests | 1x | 1 | 44 | 44 | 44 | 44 | count | – |
| /settings: JS transferred | 1x | 1 | 1018.4 kB | 1018.4 kB | 1018.4 kB | 1018.4 kB | bytes | 0.0% |
| /settings: JS decoded | 1x | 1 | 2.96 MB | 2.96 MB | 2.96 MB | 2.96 MB | bytes | 0.0% |
| /chat/<id>: largest chunk | 1x | 1 | 462.4 kB | 462.4 kB | 462.4 kB | 462.4 kB | bytes | 0.0% |

- /chat/<id>: largest chunk: 0da6dcpbo5f0v.js 462 kB (143 kB gz): katex, mermaid, streamdown, micromark/remark; 2n7jjiy84-xlr.js 307 kB (95 kB gz): shiki, mermaid, streamdown, micromark/remark; 0ud2irfn56hfu.js 302 kB (104 kB gz): @base-ui; 25vxfirkjz91b.js 285 kB (77 kB gz): zod, ai sdk; 1z_mdlz3wyx3v.js 229 kB (72 kB gz): react-dom
