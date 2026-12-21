# Performance run: w1-window

2026-12-21T03:41:51.781Z · commit af524c2 (uncommitted changes) · quick run · 5 min

Machine: Intel(R) Core(TM) i5-8400 CPU @ 2.80GHz, 6 threads, 16 GB, load 3.10 3.61 3.81 at the start. Headless Chromium, 1280×800, production build on localhost (HTTP/1.1). CPU throttling is Chrome's simulation (`Emulation.setCPUThrottlingRate`). Times in ms unless stated. See perf/README.md for what each metric means. Noise: the median's difference between two runs of the same code (perf/results/noise.json); a change smaller than that (or 5%) is not real; "–" for counts (rare events: trust them only for large changes).

## Headlines

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| switch: t4 complete | 1x | 4 | 46.3 | 53.0 | 36.5 | 53.0 | ms | 0.1% |
| switch: t4 first paint | 1x | 4 | 2.8 | 17.3 | 2.8 | 17.3 | ms | 0.0% |
| switch: t30 complete | 1x | 4 | 49.6 | 54.3 | 38.7 | 54.3 | ms | 0.2% |
| switch: t30 first paint | 1x | 4 | 4.1 | 15.9 | 3.9 | 15.9 | ms | 2.4% |
| switch: t200 complete | 1x | 3 | 54.1 | 54.2 | 41.2 | 54.2 | ms | 0.1% |
| switch: t200 first paint | 1x | 3 | 20.5 | 20.6 | 7.6 | 20.6 | ms | 1.0% |
| switch: t200 script (CDP) | 1x | 3 | 10.9 | 11.4 | 10.9 | 11.4 | ms | 0.1% |
| switch: t1000 complete | 1x | 2 | 50.8 | 60.8 | 50.8 | 60.8 | ms | 0.8% |
| switch: t1000 first paint | 1x | 2 | 15.3 | 17.2 | 15.3 | 17.2 | ms | 1.0% |
| switch: t1000 script (CDP) | 1x | 2 | 11.2 | 12.0 | 11.2 | 12.0 | ms | 1.1% |
| switch: t4 complete | 4x | 2 | 94.6 | 102 | 94.6 | 102 | ms | 0.2% |
| switch: t4 first paint | 4x | 2 | 4.6 | 18.8 | 4.6 | 18.8 | ms | **11.7% noisy** |
| switch: t30 complete | 4x | 2 | 95.5 | 105 | 95.5 | 105 | ms | 4.2% |
| switch: t30 first paint | 4x | 2 | 7.9 | 15.0 | 7.9 | 15.0 | ms | **5.5% noisy** |
| switch: t200 complete | 4x | 2 | 106 | 106 | 106 | 106 | ms | 5.0% |
| switch: t200 first paint | 4x | 2 | 16.0 | 16.7 | 16.0 | 16.7 | ms | 1.2% |
| switch: t200 script (CDP) | 4x | 2 | 46.5 | 51.0 | 46.5 | 51.0 | ms | **5.4% noisy** |
| switch: t1000 complete | 4x | 2 | 149 | 152 | 149 | 152 | ms | 1.6% |
| switch: t1000 first paint | 4x | 2 | 3.1 | 13.1 | 3.1 | 13.1 | ms | 0.9% |
| switch: t1000 script (CDP) | 4x | 2 | 48.1 | 48.1 | 48.1 | 48.1 | ms | 1.3% |
| switch-after-reload: t30 complete | 1x | 2 | 135 | 150 | 135 | 150 | ms | 0.4% |
| switch-after-reload: t200 complete | 1x | 2 | 266 | 279 | 266 | 279 | ms | 0.6% |
| switch-after-reload: t30 complete | 4x | 2 | 448 | 468 | 448 | 468 | ms | 2.2% |
| switch-after-reload: t200 complete | 4x | 2 | 980 | 1013 | 980 | 1013 | ms | 0.4% |
| hard-load: warm t30 @0ms conversation visible | 1x | 2 | 326 | 372 | 326 | 372 | ms | **22.0% noisy** |
| hard-load: warm t30 @0ms interactive | 1x | 2 | 370 | 383 | 370 | 383 | ms | 3.3% |
| hard-load: warm t200 @0ms conversation visible | 1x | 2 | 441 | 535 | 441 | 535 | ms | **7.2% noisy** |
| hard-load: warm t200 @0ms interactive | 1x | 2 | 522 | 551 | 522 | 551 | ms | 2.5% |
| hard-load: warm t1000 @0ms conversation visible | 1x | 2 | 494 | 509 | 494 | 509 | ms | **6.3% noisy** |
| hard-load: warm t1000 @0ms interactive | 1x | 2 | 876 | 884 | 876 | 884 | ms | **6.6% noisy** |
| hard-load: cold t30 @0ms conversation visible | 1x | 2 | 664 | 690 | 664 | 690 | ms | 2.5% |
| hard-load: cold t30 @0ms interactive | 1x | 2 | 886 | 902 | 886 | 902 | ms | 3.6% |
| hard-load: cold t200 @0ms conversation visible | 1x | 2 | 671 | 712 | 671 | 712 | ms | 1.4% |
| hard-load: cold t200 @0ms interactive | 1x | 2 | 889 | 953 | 889 | 953 | ms | 0.6% |
| hard-load: cold t1000 @0ms conversation visible | 1x | 2 | 837 | 843 | 837 | 843 | ms | 0.3% |
| hard-load: cold t1000 @0ms interactive | 1x | 2 | 1196 | 1208 | 1196 | 1208 | ms | 0.2% |
| hard-load: warm t30 @0ms conversation visible | 4x | 2 | 1095 | 1102 | 1095 | 1102 | ms | 0.6% |
| hard-load: warm t30 @0ms interactive | 4x | 2 | 597 | 607 | 597 | 607 | ms | 0.8% |
| hard-load: warm t200 @0ms conversation visible | 4x | 2 | 1242 | 1284 | 1242 | 1284 | ms | 0.5% |
| hard-load: warm t200 @0ms interactive | 4x | 2 | 703 | 735 | 703 | 735 | ms | 0.7% |
| hard-load: cold t30 @0ms conversation visible | 4x | 2 | 2120 | 2137 | 2120 | 2137 | ms | 1.3% |
| hard-load: cold t30 @0ms interactive | 4x | 2 | 1080 | 1083 | 1080 | 1083 | ms | 1.5% |
| hard-load: cold t200 @0ms conversation visible | 4x | 2 | 2237 | 2310 | 2237 | 2310 | ms | 1.1% |
| hard-load: cold t200 @0ms interactive | 4x | 2 | 1213 | 1328 | 1213 | 1328 | ms | 1.0% |
| streaming: t200 mock:long frame p95 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| streaming: t200 mock:long script (CDP) | 1x | 1 | 232 | 232 | 232 | 232 | ms | 0.2% |
| streaming: new chat mock:long frame p95 | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| streaming: new chat mock:long script (CDP) | 1x | 1 | 211 | 211 | 211 | 211 | ms | 0.7% |
| streaming: t200 mock:long frame p95 | 4x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | **6.6% noisy** |
| streaming: t200 mock:long script (CDP) | 4x | 1 | 882 | 882 | 882 | 882 | ms | 0.5% |
| streaming: new chat mock:long frame p95 | 4x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.6% |
| streaming: new chat mock:long script (CDP) | 4x | 1 | 912 | 912 | 912 | 912 | ms | 2.6% |
| scrolling: t200 frame p95 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| scrolling: t200 script (CDP) | 1x | 1 | 289 | 289 | 289 | 289 | ms | 2.0% |
| scrolling: t200 frame p95 | 4x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.6% |
| scrolling: t200 script (CDP) | 4x | 1 | 856 | 856 | 856 | 856 | ms | 0.9% |
| scrolling: t1000 frame p95 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.6% |
| scrolling: t1000 script (CDP) | 1x | 1 | 168 | 168 | 168 | 168 | ms | 1.2% |
| scrolling: t1000 frame p95 | 4x | 1 | 33.3 | 33.3 | 33.3 | 33.3 | ms | 0.0% |
| scrolling: t1000 script (CDP) | 4x | 1 | 730 | 730 | 730 | 730 | ms | 0.1% |
| typing: t200 key→frame p95 | 1x | 1 | 16.2 | 16.2 | 16.2 | 16.2 | ms | 1.1% |
| typing: t200 key→frame p95 | 4x | 1 | 20.1 | 20.1 | 20.1 | 20.1 | ms | 3.5% |
| typing: t1000 key→frame p95 | 1x | 1 | 17.2 | 17.2 | 17.2 | 17.2 | ms | 2.3% |
| typing: t200 while streaming key→frame p95 | 1x | 1 | 20.5 | 20.5 | 20.5 | 20.5 | ms | 4.3% |
| typing: t200 while streaming key→frame p95 | 4x | 1 | 45.9 | 45.9 | 45.9 | 45.9 | ms | **18.6% noisy** |
| new-chat: from t200: composer ready | 1x | 2 | 48.2 | 61.2 | 48.2 | 61.2 | ms | **5.2% noisy** |
| new-chat: from t200: composer ready | 4x | 2 | 92.8 | 109 | 92.8 | 109 | ms | **9.1% noisy** |
| new-chat: from t1000: composer ready | 1x | 2 | 54.3 | 56.7 | 54.3 | 56.7 | ms | 0.9% |
| memory: 1000-message thread open: JS heap | 1x | 1 | 27.2 MB | 27.2 MB | 27.2 MB | 27.2 MB | MB | 0.0% |
| memory: after 10 more chats: JS heap | 1x | 1 | 34.6 MB | 34.6 MB | 34.6 MB | 34.6 MB | MB | 0.0% |

## switch

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t4 complete | 1x | 4 | 46.3 | 53.0 | 36.5 | 53.0 | ms | 0.1% |
| t4 first paint | 1x | 4 | 2.8 | 17.3 | 2.8 | 17.3 | ms | 0.0% |
| t4 settled | 1x | 4 | 46.3 | 53.0 | 36.5 | 53.0 | ms | 0.1% |
| t4 long tasks | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 longest task | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 blocking time | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 script (CDP) | 1x | 4 | 11.3 | 19.8 | 10.9 | 19.8 | ms | 1.7% |
| t4 layout (CDP) | 1x | 4 | 2.3 | 2.9 | 2.2 | 2.9 | ms | 1.8% |
| t4 style (CDP) | 1x | 4 | 7.6 | 9.7 | 7.5 | 9.7 | ms | 0.2% |
| t30 complete | 1x | 4 | 49.6 | 54.3 | 38.7 | 54.3 | ms | 0.2% |
| t30 first paint | 1x | 4 | 4.1 | 15.9 | 3.9 | 15.9 | ms | 2.4% |
| t30 settled | 1x | 4 | 49.6 | 54.3 | 38.7 | 54.3 | ms | 0.2% |
| t30 long tasks | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t30 longest task | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t30 blocking time | 1x | 4 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t30 script (CDP) | 1x | 4 | 10.2 | 11.1 | 9.9 | 11.1 | ms | 0.3% |
| t30 layout (CDP) | 1x | 4 | 2.8 | 2.9 | 2.8 | 2.9 | ms | 0.1% |
| t30 style (CDP) | 1x | 4 | 6.6 | 7.5 | 6.5 | 7.5 | ms | 0.8% |
| t200 complete | 1x | 3 | 54.1 | 54.2 | 41.2 | 54.2 | ms | 0.1% |
| t200 first paint | 1x | 3 | 20.5 | 20.6 | 7.6 | 20.6 | ms | 1.0% |
| t200 settled | 1x | 3 | 54.1 | 54.2 | 41.2 | 54.2 | ms | 0.1% |
| t200 long tasks | 1x | 3 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t200 longest task | 1x | 3 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 2.2% |
| t200 blocking time | 1x | 3 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t200 script (CDP) | 1x | 3 | 10.9 | 11.4 | 10.9 | 11.4 | ms | 0.1% |
| t200 layout (CDP) | 1x | 3 | 2.7 | 2.7 | 2.7 | 2.7 | ms | 2.8% |
| t200 style (CDP) | 1x | 3 | 8.6 | 8.8 | 8.5 | 8.8 | ms | 0.8% |
| t1000 complete | 1x | 2 | 50.8 | 60.8 | 50.8 | 60.8 | ms | 0.8% |
| t1000 first paint | 1x | 2 | 15.3 | 17.2 | 15.3 | 17.2 | ms | 1.0% |
| t1000 settled | 1x | 2 | 50.8 | 60.8 | 50.8 | 60.8 | ms | 0.8% |
| t1000 long tasks | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.8% |
| t1000 longest task | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.8% |
| t1000 blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.2% |
| t1000 script (CDP) | 1x | 2 | 11.2 | 12.0 | 11.2 | 12.0 | ms | 1.1% |
| t1000 layout (CDP) | 1x | 2 | 3.5 | 3.6 | 3.5 | 3.6 | ms | 0.9% |
| t1000 style (CDP) | 1x | 2 | 17.2 | 17.2 | 17.2 | 17.2 | ms | 2.6% |
| t4 complete | 4x | 2 | 94.6 | 102 | 94.6 | 102 | ms | 0.2% |
| t4 first paint | 4x | 2 | 4.6 | 18.8 | 4.6 | 18.8 | ms | **11.7% noisy** |
| t4 settled | 4x | 2 | 104 | 112 | 104 | 112 | ms | 0.2% |
| t4 long tasks | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 longest task | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 blocking time | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 script (CDP) | 4x | 2 | 44.2 | 48.2 | 44.2 | 48.2 | ms | **5.4% noisy** |
| t4 layout (CDP) | 4x | 2 | 8.9 | 10.2 | 8.9 | 10.2 | ms | 2.8% |
| t4 style (CDP) | 4x | 2 | 29.9 | 33.0 | 29.9 | 33.0 | ms | 2.2% |
| t30 complete | 4x | 2 | 95.5 | 105 | 95.5 | 105 | ms | 4.2% |
| t30 first paint | 4x | 2 | 7.9 | 15.0 | 7.9 | 15.0 | ms | **5.5% noisy** |
| t30 settled | 4x | 2 | 106 | 116 | 106 | 116 | ms | 4.2% |
| t30 long tasks | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **9.0% noisy** |
| t30 longest task | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **11.7% noisy** |
| t30 blocking time | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **28.9% noisy** |
| t30 script (CDP) | 4x | 2 | 47.8 | 48.5 | 47.8 | 48.5 | ms | 2.4% |
| t30 layout (CDP) | 4x | 2 | 12.4 | 13.9 | 12.4 | 13.9 | ms | 4.3% |
| t30 style (CDP) | 4x | 2 | 26.9 | 28.6 | 26.9 | 28.6 | ms | **7.1% noisy** |
| t200 complete | 4x | 2 | 106 | 106 | 106 | 106 | ms | 5.0% |
| t200 first paint | 4x | 2 | 16.0 | 16.7 | 16.0 | 16.7 | ms | 1.2% |
| t200 settled | 4x | 2 | 115 | 117 | 115 | 117 | ms | **5.0% noisy** |
| t200 long tasks | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.6% |
| t200 longest task | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.4% |
| t200 blocking time | 4x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 2.1% |
| t200 script (CDP) | 4x | 2 | 46.5 | 51.0 | 46.5 | 51.0 | ms | **5.4% noisy** |
| t200 layout (CDP) | 4x | 2 | 11.3 | 11.4 | 11.3 | 11.4 | ms | 1.0% |
| t200 style (CDP) | 4x | 2 | 32.3 | 35.5 | 32.3 | 35.5 | ms | 0.7% |
| t1000 complete | 4x | 2 | 149 | 152 | 149 | 152 | ms | 1.6% |
| t1000 first paint | 4x | 2 | 3.1 | 13.1 | 3.1 | 13.1 | ms | 0.9% |
| t1000 settled | 4x | 2 | 158 | 161 | 158 | 161 | ms | 1.6% |
| t1000 long tasks | 4x | 2 | 83.0 | 86.0 | 83.0 | 86.0 | ms | 2.3% |
| t1000 longest task | 4x | 2 | 83.0 | 86.0 | 83.0 | 86.0 | ms | 1.3% |
| t1000 blocking time | 4x | 2 | 33.0 | 36.0 | 33.0 | 36.0 | ms | 2.4% |
| t1000 script (CDP) | 4x | 2 | 48.1 | 48.1 | 48.1 | 48.1 | ms | 1.3% |
| t1000 layout (CDP) | 4x | 2 | 14.0 | 14.2 | 14.0 | 14.2 | ms | 1.8% |
| t1000 style (CDP) | 4x | 2 | 68.5 | 69.4 | 68.5 | 69.4 | ms | 0.9% |

## switch-after-reload

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t30 complete | 1x | 2 | 135 | 150 | 135 | 150 | ms | 0.4% |
| t30 first paint | 1x | 2 | 67.9 | 82.5 | 67.9 | 82.5 | ms | 2.2% |
| t30 settled | 1x | 2 | 135 | 150 | 135 | 150 | ms | 0.4% |
| t30 long tasks | 1x | 2 | 0.0 | 63.0 | 0.0 | 63.0 | ms | 3.1% |
| t30 script (CDP) | 1x | 2 | 60.4 | 75.3 | 60.4 | 75.3 | ms | 3.4% |
| t200 complete | 1x | 2 | 266 | 279 | 266 | 279 | ms | 0.6% |
| t200 first paint | 1x | 2 | 79.1 | 82.2 | 79.1 | 82.2 | ms | 0.8% |
| t200 settled | 1x | 2 | 266 | 279 | 266 | 279 | ms | 0.6% |
| t200 long tasks | 1x | 2 | 138 | 139 | 138 | 139 | ms | 4.5% |
| t200 script (CDP) | 1x | 2 | 159 | 160 | 159 | 160 | ms | 0.1% |
| t30 complete | 4x | 2 | 448 | 468 | 448 | 468 | ms | 2.2% |
| t30 first paint | 4x | 2 | 330 | 334 | 330 | 334 | ms | 2.6% |
| t30 settled | 4x | 2 | 448 | 468 | 448 | 468 | ms | 2.1% |
| t30 long tasks | 4x | 2 | 277 | 337 | 277 | 337 | ms | 2.7% |
| t30 script (CDP) | 4x | 2 | 255 | 281 | 255 | 281 | ms | 1.7% |
| t200 complete | 4x | 2 | 980 | 1013 | 980 | 1013 | ms | 0.4% |
| t200 first paint | 4x | 2 | 379 | 379 | 379 | 379 | ms | 0.2% |
| t200 settled | 4x | 2 | 980 | 1013 | 980 | 1013 | ms | 0.4% |
| t200 long tasks | 4x | 2 | 729 | 768 | 729 | 768 | ms | 0.4% |
| t200 script (CDP) | 4x | 2 | 643 | 669 | 643 | 669 | ms | 0.2% |

## hard-load

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| warm t30 @0ms conversation visible | 1x | 2 | 326 | 372 | 326 | 372 | ms | **22.0% noisy** |
| warm t30 @0ms chat list visible | 1x | 2 | 325 | 326 | 325 | 326 | ms | **33.9% noisy** |
| warm t30 @0ms interactive | 1x | 2 | 370 | 383 | 370 | 383 | ms | 3.3% |
| warm t30 @0ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.6% |
| warm t30 @0ms JS requests | 1x | 2 | 42 | 42 | 42 | 42 | count | – |
| warm t30 @0ms JS transferred | 1x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t30 @0ms JS decoded | 1x | 2 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| warm t200 @0ms conversation visible | 1x | 2 | 441 | 535 | 441 | 535 | ms | **7.2% noisy** |
| warm t200 @0ms chat list visible | 1x | 2 | 335 | 341 | 335 | 341 | ms | **222.3% noisy** |
| warm t200 @0ms interactive | 1x | 2 | 522 | 551 | 522 | 551 | ms | 2.5% |
| warm t200 @0ms blocking time | 1x | 2 | 31.0 | 43.0 | 31.0 | 43.0 | ms | 1.5% |
| warm t200 @0ms JS requests | 1x | 2 | 49 | 49 | 49 | 49 | count | – |
| warm t200 @0ms JS transferred | 1x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t200 @0ms JS decoded | 1x | 2 | 3.19 MB | 3.19 MB | 3.19 MB | 3.19 MB | bytes | 0.0% |
| warm t1000 @0ms conversation visible | 1x | 2 | 494 | 509 | 494 | 509 | ms | **6.3% noisy** |
| warm t1000 @0ms chat list visible | 1x | 2 | 194 | 493 | 194 | 493 | ms | 3.2% |
| warm t1000 @0ms interactive | 1x | 2 | 876 | 884 | 876 | 884 | ms | **6.6% noisy** |
| warm t1000 @0ms blocking time | 1x | 2 | 94.0 | 104 | 94.0 | 104 | ms | **12.9% noisy** |
| warm t1000 @0ms JS requests | 1x | 2 | 51 | 51 | 51 | 51 | count | – |
| warm t1000 @0ms JS transferred | 1x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t1000 @0ms JS decoded | 1x | 2 | 3.36 MB | 3.36 MB | 3.36 MB | 3.36 MB | bytes | 0.0% |
| cold t30 @0ms conversation visible | 1x | 2 | 664 | 690 | 664 | 690 | ms | 2.5% |
| cold t30 @0ms chat list visible | 1x | 2 | 471 | 489 | 471 | 489 | ms | 1.2% |
| cold t30 @0ms interactive | 1x | 2 | 886 | 902 | 886 | 902 | ms | 3.6% |
| cold t30 @0ms blocking time | 1x | 2 | 44.0 | 97.0 | 44.0 | 97.0 | ms | **12.6% noisy** |
| cold t30 @0ms JS requests | 1x | 2 | 42 | 42 | 42 | 42 | count | – |
| cold t30 @0ms JS transferred | 1x | 2 | 986.7 kB | 986.7 kB | 986.7 kB | 986.7 kB | bytes | 0.0% |
| cold t30 @0ms JS decoded | 1x | 2 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| cold t200 @0ms conversation visible | 1x | 2 | 671 | 712 | 671 | 712 | ms | 1.4% |
| cold t200 @0ms chat list visible | 1x | 2 | 445 | 507 | 445 | 507 | ms | 2.9% |
| cold t200 @0ms interactive | 1x | 2 | 889 | 953 | 889 | 953 | ms | 0.6% |
| cold t200 @0ms blocking time | 1x | 2 | 76.0 | 188 | 76.0 | 188 | ms | 0.1% |
| cold t200 @0ms JS requests | 1x | 2 | 49 | 49 | 49 | 49 | count | – |
| cold t200 @0ms JS transferred | 1x | 2 | 1.05 MB | 1.05 MB | 1.05 MB | 1.05 MB | bytes | 0.0% |
| cold t200 @0ms JS decoded | 1x | 2 | 3.19 MB | 3.19 MB | 3.19 MB | 3.19 MB | bytes | 0.0% |
| cold t1000 @0ms conversation visible | 1x | 2 | 837 | 843 | 837 | 843 | ms | 0.3% |
| cold t1000 @0ms chat list visible | 1x | 2 | 547 | 572 | 547 | 572 | ms | 1.6% |
| cold t1000 @0ms interactive | 1x | 2 | 1196 | 1208 | 1196 | 1208 | ms | 0.2% |
| cold t1000 @0ms blocking time | 1x | 2 | 186 | 199 | 186 | 199 | ms | 0.4% |
| cold t1000 @0ms JS requests | 1x | 2 | 51 | 51 | 51 | 51 | count | – |
| cold t1000 @0ms JS transferred | 1x | 2 | 1.07 MB | 1.07 MB | 1.07 MB | 1.07 MB | bytes | 0.0% |
| cold t1000 @0ms JS decoded | 1x | 2 | 3.36 MB | 3.36 MB | 3.36 MB | 3.36 MB | bytes | 0.0% |
| warm t30 @100ms conversation visible | 1x | 2 | 352 | 357 | 352 | 357 | ms | 1.2% |
| warm t30 @100ms chat list visible | 1x | 2 | 195 | 197 | 195 | 197 | ms | 2.7% |
| warm t30 @100ms interactive | 1x | 2 | 229 | 231 | 229 | 231 | ms | 2.2% |
| warm t30 @100ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| warm t30 @100ms JS requests | 1x | 2 | 41 | 41 | 41 | 41 | count | – |
| warm t30 @100ms JS transferred | 1x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t30 @100ms JS decoded | 1x | 2 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| warm t200 @100ms conversation visible | 1x | 2 | 368 | 420 | 368 | 420 | ms | 0.2% |
| warm t200 @100ms chat list visible | 1x | 2 | 227 | 258 | 227 | 258 | ms | 0.3% |
| warm t200 @100ms interactive | 1x | 2 | 264 | 289 | 264 | 289 | ms | 0.2% |
| warm t200 @100ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.4% |
| warm t200 @100ms JS requests | 1x | 2 | 48 | 48 | 48 | 48 | count | – |
| warm t200 @100ms JS transferred | 1x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t200 @100ms JS decoded | 1x | 2 | 3.18 MB | 3.18 MB | 3.18 MB | 3.18 MB | bytes | 0.0% |
| cold t30 @100ms conversation visible | 1x | 2 | 1357 | 1360 | 1357 | 1360 | ms | 0.3% |
| cold t30 @100ms chat list visible | 1x | 2 | 290 | 291 | 290 | 291 | ms | 0.3% |
| cold t30 @100ms interactive | 1x | 2 | 1108 | 1119 | 1108 | 1119 | ms | 0.1% |
| cold t30 @100ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 4.0% |
| cold t30 @100ms JS requests | 1x | 2 | 41 | 41 | 41 | 41 | count | – |
| cold t30 @100ms JS transferred | 1x | 2 | 983.4 kB | 983.4 kB | 983.4 kB | 983.4 kB | bytes | 0.0% |
| cold t30 @100ms JS decoded | 1x | 2 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| cold t200 @100ms conversation visible | 1x | 2 | 1364 | 1374 | 1364 | 1374 | ms | 0.8% |
| cold t200 @100ms chat list visible | 1x | 2 | 295 | 304 | 295 | 304 | ms | 0.8% |
| cold t200 @100ms interactive | 1x | 2 | 1108 | 1116 | 1108 | 1116 | ms | 0.9% |
| cold t200 @100ms blocking time | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.7% |
| cold t200 @100ms JS requests | 1x | 2 | 41 | 41 | 41 | 41 | count | – |
| cold t200 @100ms JS transferred | 1x | 2 | 983.4 kB | 983.4 kB | 983.4 kB | 983.4 kB | bytes | 0.0% |
| cold t200 @100ms JS decoded | 1x | 2 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| warm t30 @0ms conversation visible | 4x | 2 | 1095 | 1102 | 1095 | 1102 | ms | 0.6% |
| warm t30 @0ms chat list visible | 4x | 2 | 464 | 473 | 464 | 473 | ms | 0.0% |
| warm t30 @0ms interactive | 4x | 2 | 597 | 607 | 597 | 607 | ms | 0.8% |
| warm t30 @0ms blocking time | 4x | 2 | 61.0 | 67.0 | 61.0 | 67.0 | ms | 1.3% |
| warm t30 @0ms JS requests | 4x | 2 | 42 | 42 | 42 | 42 | count | – |
| warm t30 @0ms JS transferred | 4x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t30 @0ms JS decoded | 4x | 2 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| warm t200 @0ms conversation visible | 4x | 2 | 1242 | 1284 | 1242 | 1284 | ms | 0.5% |
| warm t200 @0ms chat list visible | 4x | 2 | 479 | 551 | 479 | 551 | ms | 1.5% |
| warm t200 @0ms interactive | 4x | 2 | 703 | 735 | 703 | 735 | ms | 0.7% |
| warm t200 @0ms blocking time | 4x | 2 | 94.0 | 113 | 94.0 | 113 | ms | 0.7% |
| warm t200 @0ms JS requests | 4x | 2 | 49 | 49 | 49 | 49 | count | – |
| warm t200 @0ms JS transferred | 4x | 2 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t200 @0ms JS decoded | 4x | 2 | 3.19 MB | 3.19 MB | 3.19 MB | 3.19 MB | bytes | 0.0% |
| cold t30 @0ms conversation visible | 4x | 2 | 2120 | 2137 | 2120 | 2137 | ms | 1.3% |
| cold t30 @0ms chat list visible | 4x | 2 | 669 | 692 | 669 | 692 | ms | 3.5% |
| cold t30 @0ms interactive | 4x | 2 | 1080 | 1083 | 1080 | 1083 | ms | 1.5% |
| cold t30 @0ms blocking time | 4x | 2 | 210 | 211 | 210 | 211 | ms | 0.5% |
| cold t30 @0ms JS requests | 4x | 2 | 41 | 42 | 41 | 42 | count | – |
| cold t30 @0ms JS transferred | 4x | 2 | 983.4 kB | 986.7 kB | 983.4 kB | 986.7 kB | bytes | 0.0% |
| cold t30 @0ms JS decoded | 4x | 2 | 2.87 MB | 2.87 MB | 2.87 MB | 2.87 MB | bytes | 0.0% |
| cold t200 @0ms conversation visible | 4x | 2 | 2237 | 2310 | 2237 | 2310 | ms | 1.1% |
| cold t200 @0ms chat list visible | 4x | 2 | 738 | 754 | 738 | 754 | ms | 0.7% |
| cold t200 @0ms interactive | 4x | 2 | 1213 | 1328 | 1213 | 1328 | ms | 1.0% |
| cold t200 @0ms blocking time | 4x | 2 | 218 | 224 | 218 | 224 | ms | 0.9% |
| cold t200 @0ms JS requests | 4x | 2 | 48 | 48 | 48 | 48 | count | – |
| cold t200 @0ms JS transferred | 4x | 2 | 1.05 MB | 1.05 MB | 1.05 MB | 1.05 MB | bytes | 0.0% |
| cold t200 @0ms JS decoded | 4x | 2 | 3.18 MB | 3.18 MB | 3.18 MB | 3.18 MB | bytes | 0.0% |

## streaming

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t200 mock:long frame median | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 mock:long frame p95 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 mock:long frame p99 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 mock:long frame max | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | **32.9% noisy** |
| t200 mock:long frames over 50ms | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:long long tasks | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **43.3% noisy** |
| t200 mock:long script (CDP) | 1x | 1 | 232 | 232 | 232 | 232 | ms | 0.2% |
| t200 mock:long stream duration | 1x | 1 | 3236 | 3236 | 3236 | 3236 | ms | 0.3% |
| t200 mock:long view jumps up | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:long largest scroll move | 1x | 1 | 472 px | 472 px | 472 px | 472 px | px | 0.0% |
| t200 mock:long end from bottom | 1x | 1 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| t200 mock:long frames | 1x | 1 | 194 | 194 | 194 | 194 | count | – |
| t200 mock:markdown frame median | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 mock:markdown frame p95 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 mock:markdown frame p99 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | **33.1% noisy** |
| t200 mock:markdown frame max | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | **33.1% noisy** |
| t200 mock:markdown frames over 50ms | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:markdown long tasks | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **48.0% noisy** |
| t200 mock:markdown script (CDP) | 1x | 1 | 164 | 164 | 164 | 164 | ms | 3.0% |
| t200 mock:markdown stream duration | 1x | 1 | 1648 | 1648 | 1648 | 1648 | ms | 2.4% |
| t200 mock:markdown view jumps up | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:markdown largest scroll move | 1x | 1 | 472 px | 472 px | 472 px | 472 px | px | 0.0% |
| t200 mock:markdown end from bottom | 1x | 1 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| t200 mock:markdown frames | 1x | 1 | 99 | 99 | 99 | 99 | count | – |
| new chat mock:long frame median | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:long frame p95 | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:long frame p99 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| new chat mock:long frame max | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| new chat mock:long frames over 50ms | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:long long tasks | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| new chat mock:long script (CDP) | 1x | 1 | 211 | 211 | 211 | 211 | ms | 0.7% |
| new chat mock:long stream duration | 1x | 1 | 3238 | 3238 | 3238 | 3238 | ms | 0.9% |
| new chat mock:long view jumps up | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:long largest scroll move | 1x | 1 | 35 px | 35 px | 35 px | 35 px | px | 0.0% |
| new chat mock:long end from bottom | 1x | 1 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| new chat mock:long frames | 1x | 1 | 194 | 194 | 194 | 194 | count | – |
| new chat mock:markdown frame median | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:markdown frame p95 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| new chat mock:markdown frame p99 | 1x | 1 | 33.4 | 33.4 | 33.4 | 33.4 | ms | **49.5% noisy** |
| new chat mock:markdown frame max | 1x | 1 | 33.4 | 33.4 | 33.4 | 33.4 | ms | **49.5% noisy** |
| new chat mock:markdown frames over 50ms | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:markdown long tasks | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| new chat mock:markdown script (CDP) | 1x | 1 | 218 | 218 | 218 | 218 | ms | 1.1% |
| new chat mock:markdown stream duration | 1x | 1 | 1691 | 1691 | 1691 | 1691 | ms | 0.0% |
| new chat mock:markdown view jumps up | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:markdown largest scroll move | 1x | 1 | 96 px | 96 px | 96 px | 96 px | px | **21.9% noisy** |
| new chat mock:markdown end from bottom | 1x | 1 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| new chat mock:markdown frames | 1x | 1 | 99 | 99 | 99 | 99 | count | – |
| t200 mock:long frame median | 4x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 mock:long frame p95 | 4x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | **6.6% noisy** |
| t200 mock:long frame p99 | 4x | 1 | 33.4 | 33.4 | 33.4 | 33.4 | ms | **6.6% noisy** |
| t200 mock:long frame max | 4x | 1 | 50.0 | 50.0 | 50.0 | 50.0 | ms | **6.6% noisy** |
| t200 mock:long frames over 50ms | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:long long tasks | 4x | 1 | 59.0 | 59.0 | 59.0 | 59.0 | ms | 0.5% |
| t200 mock:long script (CDP) | 4x | 1 | 882 | 882 | 882 | 882 | ms | 0.5% |
| t200 mock:long stream duration | 4x | 1 | 3222 | 3222 | 3222 | 3222 | ms | **5.8% noisy** |
| t200 mock:long view jumps up | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:long largest scroll move | 4x | 1 | 472 px | 472 px | 472 px | 472 px | px | 0.0% |
| t200 mock:long end from bottom | 4x | 1 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| t200 mock:long frames | 4x | 1 | 190 | 190 | 190 | 190 | count | – |
| t200 mock:markdown frame median | 4x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 mock:markdown frame p95 | 4x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | **7.1% noisy** |
| t200 mock:markdown frame p99 | 4x | 1 | 33.4 | 33.4 | 33.4 | 33.4 | ms | **7.1% noisy** |
| t200 mock:markdown frame max | 4x | 1 | 33.4 | 33.4 | 33.4 | 33.4 | ms | **7.1% noisy** |
| t200 mock:markdown frames over 50ms | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:markdown long tasks | 4x | 1 | 50.0 | 50.0 | 50.0 | 50.0 | ms | 1.8% |
| t200 mock:markdown script (CDP) | 4x | 1 | 608 | 608 | 608 | 608 | ms | 1.8% |
| t200 mock:markdown stream duration | 4x | 1 | 1694 | 1694 | 1694 | 1694 | ms | 2.2% |
| t200 mock:markdown view jumps up | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 mock:markdown largest scroll move | 4x | 1 | 472 px | 472 px | 472 px | 472 px | px | 0.0% |
| t200 mock:markdown end from bottom | 4x | 1 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| t200 mock:markdown frames | 4x | 1 | 97 | 97 | 97 | 97 | count | – |
| new chat mock:long frame median | 4x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:long frame p95 | 4x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.6% |
| new chat mock:long frame p99 | 4x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| new chat mock:long frame max | 4x | 1 | 50.0 | 50.0 | 50.0 | 50.0 | ms | 0.1% |
| new chat mock:long frames over 50ms | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:long long tasks | 4x | 1 | 60.0 | 60.0 | 60.0 | 60.0 | ms | 4.3% |
| new chat mock:long script (CDP) | 4x | 1 | 912 | 912 | 912 | 912 | ms | 2.6% |
| new chat mock:long stream duration | 4x | 1 | 3246 | 3246 | 3246 | 3246 | ms | 1.7% |
| new chat mock:long view jumps up | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:long largest scroll move | 4x | 1 | 35 px | 35 px | 35 px | 35 px | px | 0.0% |
| new chat mock:long end from bottom | 4x | 1 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| new chat mock:long frames | 4x | 1 | 194 | 194 | 194 | 194 | count | – |
| new chat mock:markdown frame median | 4x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:markdown frame p95 | 4x | 1 | 33.3 | 33.3 | 33.3 | 33.3 | ms | **33.4% noisy** |
| new chat mock:markdown frame p99 | 4x | 1 | 233 | 233 | 233 | 233 | ms | **18.8% noisy** |
| new chat mock:markdown frame max | 4x | 1 | 233 | 233 | 233 | 233 | ms | **18.8% noisy** |
| new chat mock:markdown frames over 50ms | 4x | 1 | 1 | 1 | 1 | 1 | count | – |
| new chat mock:markdown long tasks | 4x | 1 | 255 | 255 | 255 | 255 | ms | **30.7% noisy** |
| new chat mock:markdown script (CDP) | 4x | 1 | 736 | 736 | 736 | 736 | ms | **21.2% noisy** |
| new chat mock:markdown stream duration | 4x | 1 | 1700 | 1700 | 1700 | 1700 | ms | 4.0% |
| new chat mock:markdown view jumps up | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:markdown largest scroll move | 4x | 1 | 104 px | 104 px | 104 px | 104 px | px | 0.0% |
| new chat mock:markdown end from bottom | 4x | 1 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| new chat mock:markdown frames | 4x | 1 | 83 | 83 | 83 | 83 | count | – |

## scrolling

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t200 frame median | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 frame p95 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 frame p99 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 frame max | 1x | 1 | 100 | 100 | 100 | 100 | ms | 0.0% |
| t200 frames over 50ms | 1x | 1 | 1 | 1 | 1 | 1 | count | – |
| t200 long tasks | 1x | 1 | 102 | 102 | 102 | 102 | ms | 0.0% |
| t200 script (CDP) | 1x | 1 | 289 | 289 | 289 | 289 | ms | 2.0% |
| t200 layout+style (CDP) | 1x | 1 | 228 | 228 | 228 | 228 | ms | 1.6% |
| t200 items painted late | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shifts | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shift score | 1x | 1 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t200 distance scrolled | 1x | 1 | 13478 px | 13478 px | 13478 px | 13478 px | px | 0.0% |
| t200 scroll speed | 1x | 1 | 2142 px | 2142 px | 2142 px | 2142 px | px | 1.1% |
| t200 frame median | 4x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 frame p95 | 4x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.6% |
| t200 frame p99 | 4x | 1 | 49.9 | 49.9 | 49.9 | 49.9 | ms | 0.0% |
| t200 frame max | 4x | 1 | 217 | 217 | 217 | 217 | ms | 0.0% |
| t200 frames over 50ms | 4x | 1 | 2 | 2 | 2 | 2 | count | – |
| t200 long tasks | 4x | 1 | 292 | 292 | 292 | 292 | ms | **100.0% noisy** |
| t200 script (CDP) | 4x | 1 | 856 | 856 | 856 | 856 | ms | 0.9% |
| t200 layout+style (CDP) | 4x | 1 | 874 | 874 | 874 | 874 | ms | 1.2% |
| t200 items painted late | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shifts | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shift score | 4x | 1 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t200 distance scrolled | 4x | 1 | 13846 px | 13846 px | 13846 px | 13846 px | px | 0.0% |
| t200 scroll speed | 4x | 1 | 1889 px | 1889 px | 1889 px | 1889 px | px | 0.3% |
| t1000 frame median | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t1000 frame p95 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.6% |
| t1000 frame p99 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t1000 frame max | 1x | 1 | 33.3 | 33.3 | 33.3 | 33.3 | ms | 0.0% |
| t1000 frames over 50ms | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t1000 long tasks | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t1000 script (CDP) | 1x | 1 | 168 | 168 | 168 | 168 | ms | 1.2% |
| t1000 layout+style (CDP) | 1x | 1 | 320 | 320 | 320 | 320 | ms | 0.2% |
| t1000 items painted late | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shifts | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shift score | 1x | 1 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t1000 distance scrolled | 1x | 1 | 14551 px | 14551 px | 14551 px | 14551 px | px | 0.0% |
| t1000 scroll speed | 1x | 1 | 2337 px | 2337 px | 2337 px | 2337 px | px | 0.4% |
| t1000 frame median | 4x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t1000 frame p95 | 4x | 1 | 33.3 | 33.3 | 33.3 | 33.3 | ms | 0.0% |
| t1000 frame p99 | 4x | 1 | 50.0 | 50.0 | 50.0 | 50.0 | ms | **25.0% noisy** |
| t1000 frame max | 4x | 1 | 633 | 633 | 633 | 633 | ms | 0.0% |
| t1000 frames over 50ms | 4x | 1 | 4 | 4 | 4 | 4 | count | – |
| t1000 long tasks | 4x | 1 | 449 | 449 | 449 | 449 | ms | 2.6% |
| t1000 script (CDP) | 4x | 1 | 730 | 730 | 730 | 730 | ms | 0.1% |
| t1000 layout+style (CDP) | 4x | 1 | 1324 | 1324 | 1324 | 1324 | ms | 0.5% |
| t1000 items painted late | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shifts | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shift score | 4x | 1 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t1000 distance scrolled | 4x | 1 | 14552 px | 14552 px | 14552 px | 14552 px | px | 0.0% |
| t1000 scroll speed | 4x | 1 | 1770 px | 1770 px | 1770 px | 1770 px | px | 1.6% |

## typing

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t200 key→frame median | 1x | 1 | 8.7 | 8.7 | 8.7 | 8.7 | ms | 2.5% |
| t200 key→frame p95 | 1x | 1 | 16.2 | 16.2 | 16.2 | 16.2 | ms | 1.1% |
| t200 key→frame max | 1x | 1 | 17.5 | 17.5 | 17.5 | 17.5 | ms | 2.9% |
| t200 keys with event ≥16ms | 1x | 1 | 0.388 | 0.388 | 0.388 | 0.388 | ratio | 0.0% |
| t200 event duration p95 (≥16ms only) | 1x | 1 | 16.0 | 16.0 | 16.0 | 16.0 | ms | **16.7% noisy** |
| t200 event duration max | 1x | 1 | 16.0 | 16.0 | 16.0 | 16.0 | ms | 0.0% |
| t200 event processing max | 1x | 1 | 0.6 | 0.6 | 0.6 | 0.6 | ms | 0.0% |
| t200 frame p95 | 1x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 frames over 50ms | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 long tasks | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t200 script (CDP) | 1x | 1 | 166 | 166 | 166 | 166 | ms | 2.2% |
| t200 key→frame median | 4x | 1 | 16.1 | 16.1 | 16.1 | 16.1 | ms | 3.0% |
| t200 key→frame p95 | 4x | 1 | 20.1 | 20.1 | 20.1 | 20.1 | ms | 3.5% |
| t200 key→frame max | 4x | 1 | 20.9 | 20.9 | 20.9 | 20.9 | ms | 4.8% |
| t200 keys with event ≥16ms | 4x | 1 | 1.000 | 1.000 | 1.000 | 1.000 | ratio | 0.0% |
| t200 event duration p95 (≥16ms only) | 4x | 1 | 24.0 | 24.0 | 24.0 | 24.0 | ms | 4.5% |
| t200 event duration max | 4x | 1 | 24.0 | 24.0 | 24.0 | 24.0 | ms | 4.3% |
| t200 event processing max | 4x | 1 | 0.9 | 0.9 | 0.9 | 0.9 | ms | **33.3% noisy** |
| t200 frame p95 | 4x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 frames over 50ms | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 long tasks | 4x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 3.5% |
| t200 script (CDP) | 4x | 1 | 549 | 549 | 549 | 549 | ms | 3.7% |
| t1000 key→frame median | 1x | 1 | 10.3 | 10.3 | 10.3 | 10.3 | ms | 0.9% |
| t1000 key→frame p95 | 1x | 1 | 17.2 | 17.2 | 17.2 | 17.2 | ms | 2.3% |
| t1000 key→frame max | 1x | 1 | 17.9 | 17.9 | 17.9 | 17.9 | ms | 2.5% |
| t1000 keys with event ≥16ms | 1x | 1 | 0.463 | 0.463 | 0.463 | 0.463 | ratio | 0.0% |
| t1000 event duration p95 (≥16ms only) | 1x | 1 | 16.0 | 16.0 | 16.0 | 16.0 | ms | **27.5% noisy** |
| t1000 event duration max | 1x | 1 | 16.0 | 16.0 | 16.0 | 16.0 | ms | 0.0% |
| t1000 event processing max | 1x | 1 | 0.3 | 0.3 | 0.3 | 0.3 | ms | 0.0% |
| t1000 frame p95 | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | **9.9% noisy** |
| t1000 frames over 50ms | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t1000 long tasks | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.5% |
| t1000 script (CDP) | 1x | 1 | 171 | 171 | 171 | 171 | ms | 1.6% |
| t200 while streaming key→frame median | 1x | 1 | 12.2 | 12.2 | 12.2 | 12.2 | ms | 0.1% |
| t200 while streaming key→frame p95 | 1x | 1 | 20.5 | 20.5 | 20.5 | 20.5 | ms | 4.3% |
| t200 while streaming key→frame max | 1x | 1 | 21.6 | 21.6 | 21.6 | 21.6 | ms | **40.6% noisy** |
| t200 while streaming keys with event ≥16ms | 1x | 1 | 0.571 | 0.571 | 0.571 | 0.571 | ratio | 0.0% |
| t200 while streaming event duration p95 (≥16ms only) | 1x | 1 | 32.0 | 32.0 | 32.0 | 32.0 | ms | **18.2% noisy** |
| t200 while streaming event duration max | 1x | 1 | 40.0 | 40.0 | 40.0 | 40.0 | ms | **8.3% noisy** |
| t200 while streaming event processing max | 1x | 1 | 0.3 | 0.3 | 0.3 | 0.3 | ms | **33.3% noisy** |
| t200 while streaming frame p95 | 1x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.1% |
| t200 while streaming frames over 50ms | 1x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 while streaming long tasks | 1x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 1.4% |
| t200 while streaming script (CDP) | 1x | 1 | 271 | 271 | 271 | 271 | ms | 0.4% |
| t200 while streaming key→frame median | 4x | 1 | 29.0 | 29.0 | 29.0 | 29.0 | ms | 2.6% |
| t200 while streaming key→frame p95 | 4x | 1 | 45.9 | 45.9 | 45.9 | 45.9 | ms | **18.6% noisy** |
| t200 while streaming key→frame max | 4x | 1 | 55.4 | 55.4 | 55.4 | 55.4 | ms | **18.6% noisy** |
| t200 while streaming keys with event ≥16ms | 4x | 1 | 1.000 | 1.000 | 1.000 | 1.000 | ratio | 0.0% |
| t200 while streaming event duration p95 (≥16ms only) | 4x | 1 | 32.0 | 32.0 | 32.0 | 32.0 | ms | **14.0% noisy** |
| t200 while streaming event duration max | 4x | 1 | 32.0 | 32.0 | 32.0 | 32.0 | ms | **14.0% noisy** |
| t200 while streaming event processing max | 4x | 1 | 1.2 | 1.2 | 1.2 | 1.2 | ms | **25.0% noisy** |
| t200 while streaming frame p95 | 4x | 1 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 while streaming frames over 50ms | 4x | 1 | 0 | 0 | 0 | 0 | count | – |
| t200 while streaming long tasks | 4x | 1 | 0.0 | 0.0 | 0.0 | 0.0 | ms | **7.4% noisy** |
| t200 while streaming script (CDP) | 4x | 1 | 987 | 987 | 987 | 987 | ms | **7.7% noisy** |

## new-chat

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| from t200: composer ready | 1x | 2 | 48.2 | 61.2 | 48.2 | 61.2 | ms | **5.2% noisy** |
| from t200: script (CDP) | 1x | 2 | 19.0 | 30.0 | 19.0 | 30.0 | ms | 1.2% |
| from t200: composer ready | 4x | 2 | 92.8 | 109 | 92.8 | 109 | ms | **9.1% noisy** |
| from t200: script (CDP) | 4x | 2 | 62.4 | 76.7 | 62.4 | 76.7 | ms | **8.0% noisy** |
| from t1000: composer ready | 1x | 2 | 54.3 | 56.7 | 54.3 | 56.7 | ms | 0.9% |
| from t1000: script (CDP) | 1x | 2 | 19.2 | 23.5 | 19.2 | 23.5 | ms | **8.7% noisy** |
| first message: first text on screen | 1x | 1 | 639 | 639 | 639 | 639 | ms | 4.4% |

- first message: first text on screen: mock model pacing dominates; not app-bound

## memory

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| small chat: JS heap | 1x | 1 | 17.5 MB | 17.5 MB | 17.5 MB | 17.5 MB | MB | 0.0% |
| small chat: DOM nodes (CDP) | 1x | 1 | 713 | 713 | 713 | 713 | count | – |
| small chat: elements in document | 1x | 1 | 501 | 501 | 501 | 501 | count | – |
| 1000-message thread open: JS heap | 1x | 1 | 27.2 MB | 27.2 MB | 27.2 MB | 27.2 MB | MB | 0.0% |
| 1000-message thread open: DOM nodes (CDP) | 1x | 1 | 4649 | 4649 | 4649 | 4649 | count | – |
| 1000-message thread open: elements in document | 1x | 1 | 2662 | 2662 | 2662 | 2662 | count | – |
| after 10 more chats: JS heap | 1x | 1 | 34.6 MB | 34.6 MB | 34.6 MB | 34.6 MB | MB | 0.0% |
| after 10 more chats: DOM nodes (CDP) | 1x | 1 | 7042 | 7042 | 7042 | 7042 | count | – |
| after 10 more chats: elements in document | 1x | 1 | 4390 | 4390 | 4390 | 4390 | count | – |
| elements per assistant message (t200) | 1x | 1 | 159.7 | 159.7 | 159.7 | 159.7 | count | – |
| elements per user message (t200) | 1x | 1 | 4 | 4 | 4 | 4 | count | – |
| largest assistant message (t200) | 1x | 1 | 267 | 267 | 267 | 267 | count | – |
