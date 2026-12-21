# Performance run: baseline

2026-12-20T22:54:57.619Z · commit af524c2 · full run · 17 min

Machine: Intel(R) Core(TM) i5-8400 CPU @ 2.80GHz, 6 threads, 16 GB, load 0.80 0.95 1.54 at the start. Headless Chromium, 1280×800, production build on localhost (HTTP/1.1). CPU throttling is Chrome's simulation (`Emulation.setCPUThrottlingRate`). Times in ms unless stated. See perf/README.md for what each metric means. Noise: the median's difference between two runs of the same code (perf/results/noise.json); a change smaller than that (or 5%) is not real; "–" for counts (rare events: trust them only for large changes).

## Headlines

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| switch: t4 complete | 1x | 10 | 85.7 | 98.7 | 83.3 | 99.6 | ms | 0.1% |
| switch: t4 first paint | 1x | 10 | 35.4 | 48.6 | 33.2 | 49.4 | ms | 0.0% |
| switch: t30 complete | 1x | 10 | 167 | 168 | 164 | 168 | ms | 0.2% |
| switch: t30 first paint | 1x | 10 | 114 | 117 | 99.8 | 117 | ms | 2.4% |
| switch: t200 complete | 1x | 8 | 831 | 859 | 823 | 859 | ms | 0.1% |
| switch: t200 first paint | 1x | 8 | 682 | 719 | 680 | 719 | ms | 1.0% |
| switch: t200 script (CDP) | 1x | 8 | 736 | 767 | 729 | 767 | ms | 0.1% |
| switch: t1000 complete | 1x | 5 | 3822 | 4072 | 3742 | 4072 | ms | 0.8% |
| switch: t1000 first paint | 1x | 5 | 3243 | 3497 | 3175 | 3497 | ms | 1.0% |
| switch: t1000 script (CDP) | 1x | 5 | 3562 | 3766 | 3478 | 3766 | ms | 1.1% |
| switch: t4 complete | 4x | 6 | 191 | 205 | 187 | 205 | ms | 0.2% |
| switch: t4 first paint | 4x | 6 | 124 | 141 | 119 | 141 | ms | **11.7% noisy** |
| switch: t30 complete | 4x | 6 | 593 | 610 | 582 | 610 | ms | 4.2% |
| switch: t30 first paint | 4x | 6 | 512 | 525 | 497 | 525 | ms | **5.5% noisy** |
| switch: t200 complete | 4x | 5 | 3625 | 5408 | 3410 | 5408 | ms | 5.0% |
| switch: t200 first paint | 4x | 5 | 3009 | 3149 | 2930 | 3149 | ms | 1.2% |
| switch: t200 script (CDP) | 4x | 5 | 3169 | 4918 | 2995 | 4918 | ms | **5.4% noisy** |
| switch: t1000 complete | 4x | 3 | 15753 | 15929 | 15485 | 15929 | ms | 1.6% |
| switch: t1000 first paint | 4x | 3 | 13517 | 13640 | 13183 | 13640 | ms | 0.9% |
| switch: t1000 script (CDP) | 4x | 3 | 14720 | 14803 | 14422 | 14803 | ms | 1.3% |
| switch-after-reload: t30 complete | 1x | 6 | 339 | 349 | 336 | 349 | ms | 0.4% |
| switch-after-reload: t200 complete | 1x | 6 | 1066 | 1090 | 1056 | 1090 | ms | 0.6% |
| switch-after-reload: t30 complete | 4x | 4 | 1357 | 1404 | 1324 | 1404 | ms | 2.2% |
| switch-after-reload: t200 complete | 4x | 4 | 4457 | 4702 | 4410 | 4702 | ms | 0.4% |
| hard-load: warm t30 @0ms conversation visible | 1x | 5 | 458 | 568 | 415 | 568 | ms | **22.0% noisy** |
| hard-load: warm t30 @0ms interactive | 1x | 5 | 449 | 605 | 421 | 605 | ms | 3.3% |
| hard-load: warm t200 @0ms conversation visible | 1x | 5 | 1202 | 1794 | 1083 | 1794 | ms | **7.2% noisy** |
| hard-load: warm t200 @0ms interactive | 1x | 5 | 1224 | 1814 | 1080 | 1814 | ms | 2.5% |
| hard-load: warm t1000 @0ms conversation visible | 1x | 5 | 4177 | 6547 | 3970 | 6547 | ms | **6.3% noisy** |
| hard-load: warm t1000 @0ms interactive | 1x | 5 | 4212 | 8252 | 3998 | 8252 | ms | **6.6% noisy** |
| hard-load: cold t30 @0ms conversation visible | 1x | 3 | 684 | 703 | 641 | 703 | ms | 2.5% |
| hard-load: cold t30 @0ms interactive | 1x | 3 | 990 | 1043 | 985 | 1043 | ms | 3.6% |
| hard-load: cold t200 @0ms conversation visible | 1x | 3 | 1360 | 1386 | 1346 | 1386 | ms | 1.4% |
| hard-load: cold t200 @0ms interactive | 1x | 3 | 1492 | 1497 | 1471 | 1497 | ms | 0.6% |
| hard-load: cold t1000 @0ms conversation visible | 1x | 3 | 3989 | 4058 | 3970 | 4058 | ms | 0.3% |
| hard-load: cold t1000 @0ms interactive | 1x | 3 | 4241 | 4314 | 4214 | 4314 | ms | 0.2% |
| hard-load: warm t30 @0ms conversation visible | 4x | 3 | 1801 | 1815 | 1779 | 1815 | ms | 0.6% |
| hard-load: warm t30 @0ms interactive | 4x | 3 | 2498 | 2529 | 2494 | 2529 | ms | 0.8% |
| hard-load: warm t200 @0ms conversation visible | 4x | 3 | 6588 | 6669 | 6518 | 6669 | ms | 0.5% |
| hard-load: warm t200 @0ms interactive | 4x | 3 | 8040 | 8186 | 7863 | 8186 | ms | 0.7% |
| hard-load: cold t30 @0ms conversation visible | 4x | 2 | 2544 | 2627 | 2544 | 2627 | ms | 1.3% |
| hard-load: cold t30 @0ms interactive | 4x | 2 | 2806 | 2916 | 2806 | 2916 | ms | 1.5% |
| hard-load: cold t200 @0ms conversation visible | 4x | 2 | 5421 | 5494 | 5421 | 5494 | ms | 1.1% |
| hard-load: cold t200 @0ms interactive | 4x | 2 | 5861 | 5959 | 5861 | 5959 | ms | 1.0% |
| streaming: t200 mock:long frame p95 | 1x | 3 | 50.0 | 50.0 | 49.9 | 50.0 | ms | 0.0% |
| streaming: t200 mock:long script (CDP) | 1x | 3 | 3183 | 3235 | 3161 | 3235 | ms | 0.2% |
| streaming: new chat mock:long frame p95 | 1x | 3 | 16.7 | 16.8 | 16.7 | 16.8 | ms | 0.0% |
| streaming: new chat mock:long script (CDP) | 1x | 3 | 293 | 295 | 287 | 295 | ms | 0.7% |
| streaming: t200 mock:long frame p95 | 4x | 3 | 250 | 250 | 217 | 250 | ms | **6.6% noisy** |
| streaming: t200 mock:long script (CDP) | 4x | 3 | 3671 | 3714 | 3543 | 3714 | ms | 0.5% |
| streaming: new chat mock:long frame p95 | 4x | 3 | 16.8 | 66.6 | 16.7 | 66.6 | ms | 0.6% |
| streaming: new chat mock:long script (CDP) | 4x | 3 | 1301 | 1889 | 1300 | 1889 | ms | 2.6% |
| scrolling: t200 frame p95 | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| scrolling: t200 script (CDP) | 1x | 2 | 200 | 202 | 200 | 202 | ms | 2.0% |
| scrolling: t200 frame p95 | 4x | 2 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.6% |
| scrolling: t200 script (CDP) | 4x | 2 | 851 | 876 | 851 | 876 | ms | 0.9% |
| scrolling: t1000 frame p95 | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.6% |
| scrolling: t1000 script (CDP) | 1x | 2 | 790 | 800 | 790 | 800 | ms | 1.2% |
| scrolling: t1000 frame p95 | 4x | 2 | 50.0 | 50.0 | 50.0 | 50.0 | ms | 0.0% |
| scrolling: t1000 script (CDP) | 4x | 2 | 3454 | 3470 | 3454 | 3470 | ms | 0.1% |
| typing: t200 key→frame p95 | 1x | 2 | 44.5 | 48.1 | 44.5 | 48.1 | ms | 1.1% |
| typing: t200 key→frame p95 | 4x | 2 | 183 | 188 | 183 | 188 | ms | 3.5% |
| typing: t1000 key→frame p95 | 1x | 2 | 214 | 238 | 214 | 238 | ms | 2.3% |
| typing: t200 while streaming key→frame p95 | 1x | 2 | 122 | 124 | 122 | 124 | ms | 4.3% |
| typing: t200 while streaming key→frame p95 | 4x | 2 | 1034 | 1214 | 1034 | 1214 | ms | **18.6% noisy** |
| sidebar: warm reload: list visible | 1x | 4 | 418 | 509 | 414 | 509 | ms | **25.4% noisy** |
| sidebar: open row menu | 1x | 4 | 37.8 | 41.9 | 36.7 | 41.9 | ms | 2.9% |
| sidebar: pin (click → row under Pinned) | 1x | 4 | 39.3 | 39.6 | 35.3 | 39.6 | ms | 1.5% |
| sidebar: warm reload: list visible | 4x | 3 | 2203 | 2239 | 2173 | 2239 | ms | **27.4% noisy** |
| sidebar: open row menu | 4x | 4 | 74.9 | 119 | 71.6 | 119 | ms | 4.3% |
| sidebar: pin (click → row under Pinned) | 4x | 4 | 82.2 | 96.4 | 81.9 | 96.4 | ms | **9.1% noisy** |
| new-chat: from t200: composer ready | 1x | 4 | 103 | 135 | 103 | 135 | ms | **5.2% noisy** |
| new-chat: from t200: composer ready | 4x | 4 | 459 | 640 | 424 | 640 | ms | **9.1% noisy** |
| new-chat: from t1000: composer ready | 1x | 3 | 426 | 648 | 402 | 648 | ms | 0.9% |
| memory: 1000-message thread open: JS heap | 1x | 2 | 175.2 MB | 175.3 MB | 175.2 MB | 175.3 MB | MB | 0.0% |
| memory: after 10 more chats: JS heap | 1x | 2 | 29.9 MB | 29.9 MB | 29.9 MB | 29.9 MB | MB | 0.0% |
| bundle: /chat/<id>: JS transferred | 1x | 1 | 1.09 MB | 1.09 MB | 1.09 MB | 1.09 MB | bytes | 0.0% |
| bundle: /chat/<id>: JS decoded | 1x | 1 | 3.40 MB | 3.40 MB | 3.40 MB | 3.40 MB | bytes | 0.0% |

## switch

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t4 complete | 1x | 10 | 85.7 | 98.7 | 83.3 | 99.6 | ms | 0.1% |
| t4 first paint | 1x | 10 | 35.4 | 48.6 | 33.2 | 49.4 | ms | 0.0% |
| t4 settled | 1x | 10 | 85.7 | 98.7 | 83.3 | 99.8 | ms | 0.1% |
| t4 long tasks | 1x | 10 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 longest task | 1x | 10 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 blocking time | 1x | 10 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 script (CDP) | 1x | 10 | 25.0 | 27.3 | 23.7 | 27.3 | ms | 1.7% |
| t4 layout (CDP) | 1x | 10 | 2.6 | 2.8 | 2.3 | 2.9 | ms | 1.8% |
| t4 style (CDP) | 1x | 10 | 11.1 | 11.9 | 9.2 | 12.1 | ms | 0.2% |
| t30 complete | 1x | 10 | 167 | 168 | 164 | 168 | ms | 0.2% |
| t30 first paint | 1x | 10 | 114 | 117 | 99.8 | 117 | ms | 2.4% |
| t30 settled | 1x | 10 | 167 | 168 | 164 | 168 | ms | 0.2% |
| t30 long tasks | 1x | 10 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t30 longest task | 1x | 10 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t30 blocking time | 1x | 10 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t30 script (CDP) | 1x | 10 | 103 | 107 | 101 | 108 | ms | 0.3% |
| t30 layout (CDP) | 1x | 10 | 5.7 | 5.8 | 5.5 | 5.8 | ms | 0.1% |
| t30 style (CDP) | 1x | 10 | 15.9 | 16.2 | 15.5 | 16.5 | ms | 0.8% |
| t200 complete | 1x | 8 | 831 | 859 | 823 | 859 | ms | 0.1% |
| t200 first paint | 1x | 8 | 682 | 719 | 680 | 719 | ms | 1.0% |
| t200 settled | 1x | 8 | 831 | 859 | 823 | 859 | ms | 0.1% |
| t200 long tasks | 1x | 8 | 160 | 167 | 159 | 167 | ms | 0.0% |
| t200 longest task | 1x | 8 | 92.0 | 100 | 88.0 | 100 | ms | 2.2% |
| t200 blocking time | 1x | 8 | 60.0 | 67.0 | 59.0 | 67.0 | ms | 0.0% |
| t200 script (CDP) | 1x | 8 | 736 | 767 | 729 | 767 | ms | 0.1% |
| t200 layout (CDP) | 1x | 8 | 8.6 | 10.5 | 7.6 | 10.5 | ms | 2.8% |
| t200 style (CDP) | 1x | 8 | 39.6 | 47.2 | 37.5 | 47.2 | ms | 0.8% |
| t1000 complete | 1x | 5 | 3822 | 4072 | 3742 | 4072 | ms | 0.8% |
| t1000 first paint | 1x | 5 | 3243 | 3497 | 3175 | 3497 | ms | 1.0% |
| t1000 settled | 1x | 5 | 3822 | 4072 | 3742 | 4072 | ms | 0.8% |
| t1000 long tasks | 1x | 5 | 880 | 1087 | 835 | 1087 | ms | 0.8% |
| t1000 longest task | 1x | 5 | 479 | 694 | 454 | 694 | ms | 0.8% |
| t1000 blocking time | 1x | 5 | 730 | 937 | 685 | 937 | ms | 1.2% |
| t1000 script (CDP) | 1x | 5 | 3562 | 3766 | 3478 | 3766 | ms | 1.1% |
| t1000 layout (CDP) | 1x | 5 | 19.2 | 20.5 | 19.0 | 20.5 | ms | 0.9% |
| t1000 style (CDP) | 1x | 5 | 150 | 155 | 148 | 155 | ms | 2.6% |
| t4 complete | 4x | 6 | 191 | 205 | 187 | 205 | ms | 0.2% |
| t4 first paint | 4x | 6 | 124 | 141 | 119 | 141 | ms | **11.7% noisy** |
| t4 settled | 4x | 6 | 191 | 205 | 187 | 205 | ms | 0.2% |
| t4 long tasks | 4x | 6 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 longest task | 4x | 6 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 blocking time | 4x | 6 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t4 script (CDP) | 4x | 6 | 99.9 | 107 | 97.2 | 107 | ms | **5.4% noisy** |
| t4 layout (CDP) | 4x | 6 | 10.9 | 12.5 | 10.6 | 12.5 | ms | 2.8% |
| t4 style (CDP) | 4x | 6 | 46.8 | 49.5 | 45.3 | 49.5 | ms | 2.2% |
| t30 complete | 4x | 6 | 593 | 610 | 582 | 610 | ms | 4.2% |
| t30 first paint | 4x | 6 | 512 | 525 | 497 | 525 | ms | **5.5% noisy** |
| t30 settled | 4x | 6 | 593 | 610 | 582 | 610 | ms | 4.2% |
| t30 long tasks | 4x | 6 | 145 | 152 | 142 | 152 | ms | **9.0% noisy** |
| t30 longest task | 4x | 6 | 77.0 | 79.0 | 75.0 | 79.0 | ms | **11.7% noisy** |
| t30 blocking time | 4x | 6 | 45.0 | 52.0 | 42.0 | 52.0 | ms | **28.9% noisy** |
| t30 script (CDP) | 4x | 6 | 444 | 459 | 442 | 459 | ms | 2.4% |
| t30 layout (CDP) | 4x | 6 | 22.8 | 27.6 | 21.4 | 27.6 | ms | 4.3% |
| t30 style (CDP) | 4x | 6 | 65.6 | 68.5 | 61.5 | 68.5 | ms | **7.1% noisy** |
| t200 complete | 4x | 5 | 3625 | 5408 | 3410 | 5408 | ms | 5.0% |
| t200 first paint | 4x | 5 | 3009 | 3149 | 2930 | 3149 | ms | 1.2% |
| t200 settled | 4x | 5 | 3625 | 5408 | 3410 | 5408 | ms | **5.0% noisy** |
| t200 long tasks | 4x | 5 | 810 | 2683 | 804 | 2683 | ms | 1.6% |
| t200 longest task | 4x | 5 | 349 | 2230 | 342 | 2230 | ms | 1.4% |
| t200 blocking time | 4x | 5 | 610 | 2483 | 604 | 2483 | ms | 2.1% |
| t200 script (CDP) | 4x | 5 | 3169 | 4918 | 2995 | 4918 | ms | **5.4% noisy** |
| t200 layout (CDP) | 4x | 5 | 35.6 | 37.9 | 33.9 | 37.9 | ms | 1.0% |
| t200 style (CDP) | 4x | 5 | 182 | 193 | 162 | 193 | ms | 0.7% |
| t1000 complete | 4x | 3 | 15753 | 15929 | 15485 | 15929 | ms | 1.6% |
| t1000 first paint | 4x | 3 | 13517 | 13640 | 13183 | 13640 | ms | 0.9% |
| t1000 settled | 4x | 3 | 15753 | 15929 | 15485 | 15929 | ms | 1.6% |
| t1000 long tasks | 4x | 3 | 10715 | 10988 | 10449 | 10988 | ms | 2.3% |
| t1000 longest task | 4x | 3 | 8222 | 8349 | 7893 | 8349 | ms | 1.3% |
| t1000 blocking time | 4x | 3 | 10415 | 10638 | 10149 | 10638 | ms | 2.4% |
| t1000 script (CDP) | 4x | 3 | 14720 | 14803 | 14422 | 14803 | ms | 1.3% |
| t1000 layout (CDP) | 4x | 3 | 82.7 | 83.2 | 82.4 | 83.2 | ms | 1.8% |
| t1000 style (CDP) | 4x | 3 | 617 | 624 | 609 | 624 | ms | 0.9% |

## switch-after-reload

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t30 complete | 1x | 6 | 339 | 349 | 336 | 349 | ms | 0.4% |
| t30 first paint | 1x | 6 | 148 | 152 | 141 | 152 | ms | 2.2% |
| t30 settled | 1x | 6 | 339 | 349 | 336 | 349 | ms | 0.4% |
| t30 long tasks | 1x | 6 | 262 | 264 | 252 | 264 | ms | 3.1% |
| t30 script (CDP) | 1x | 6 | 283 | 285 | 272 | 285 | ms | 3.4% |
| t200 complete | 1x | 6 | 1066 | 1090 | 1056 | 1090 | ms | 0.6% |
| t200 first paint | 1x | 6 | 706 | 719 | 682 | 719 | ms | 0.8% |
| t200 settled | 1x | 6 | 1066 | 1090 | 1056 | 1090 | ms | 0.6% |
| t200 long tasks | 1x | 6 | 914 | 971 | 899 | 971 | ms | 4.5% |
| t200 script (CDP) | 1x | 6 | 970 | 980 | 956 | 980 | ms | 0.1% |
| t30 complete | 4x | 4 | 1357 | 1404 | 1324 | 1404 | ms | 2.2% |
| t30 first paint | 4x | 4 | 635 | 654 | 608 | 654 | ms | 2.6% |
| t30 settled | 4x | 4 | 1357 | 1404 | 1324 | 1404 | ms | 2.1% |
| t30 long tasks | 4x | 4 | 1174 | 1222 | 1167 | 1222 | ms | 2.7% |
| t30 script (CDP) | 4x | 4 | 1128 | 1174 | 1128 | 1174 | ms | 1.7% |
| t200 complete | 4x | 4 | 4457 | 4702 | 4410 | 4702 | ms | 0.4% |
| t200 first paint | 4x | 4 | 3001 | 3076 | 2956 | 3076 | ms | 0.2% |
| t200 settled | 4x | 4 | 4457 | 4702 | 4410 | 4702 | ms | 0.4% |
| t200 long tasks | 4x | 4 | 4254 | 4456 | 4207 | 4456 | ms | 0.4% |
| t200 script (CDP) | 4x | 4 | 4016 | 4141 | 3968 | 4141 | ms | 0.2% |

## hard-load

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| warm t30 @0ms conversation visible | 1x | 5 | 458 | 568 | 415 | 568 | ms | **22.0% noisy** |
| warm t30 @0ms chat list visible | 1x | 5 | 348 | 356 | 222 | 356 | ms | **33.9% noisy** |
| warm t30 @0ms interactive | 1x | 5 | 449 | 605 | 421 | 605 | ms | 3.3% |
| warm t30 @0ms blocking time | 1x | 5 | 186 | 197 | 113 | 197 | ms | 1.6% |
| warm t30 @0ms JS requests | 1x | 5 | 49 | 49 | 49 | 49 | count | – |
| warm t30 @0ms JS transferred | 1x | 5 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t30 @0ms JS decoded | 1x | 5 | 3.40 MB | 3.40 MB | 3.40 MB | 3.40 MB | bytes | 0.0% |
| warm t200 @0ms conversation visible | 1x | 5 | 1202 | 1794 | 1083 | 1794 | ms | **7.2% noisy** |
| warm t200 @0ms chat list visible | 1x | 5 | 292 | 944 | 237 | 944 | ms | **222.3% noisy** |
| warm t200 @0ms interactive | 1x | 5 | 1224 | 1814 | 1080 | 1814 | ms | 2.5% |
| warm t200 @0ms blocking time | 1x | 5 | 827 | 1301 | 644 | 1301 | ms | 1.5% |
| warm t200 @0ms JS requests | 1x | 5 | 50 | 50 | 50 | 50 | count | – |
| warm t200 @0ms JS transferred | 1x | 5 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t200 @0ms JS decoded | 1x | 5 | 3.44 MB | 3.44 MB | 3.44 MB | 3.44 MB | bytes | 0.0% |
| warm t1000 @0ms conversation visible | 1x | 5 | 4177 | 6547 | 3970 | 6547 | ms | **6.3% noisy** |
| warm t1000 @0ms chat list visible | 1x | 5 | 377 | 6547 | 268 | 6547 | ms | 3.2% |
| warm t1000 @0ms interactive | 1x | 5 | 4212 | 8252 | 3998 | 8252 | ms | **6.6% noisy** |
| warm t1000 @0ms blocking time | 1x | 5 | 3736 | 7179 | 3312 | 7179 | ms | **12.9% noisy** |
| warm t1000 @0ms JS requests | 1x | 5 | 50 | 50 | 50 | 50 | count | – |
| warm t1000 @0ms JS transferred | 1x | 5 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t1000 @0ms JS decoded | 1x | 5 | 3.44 MB | 3.44 MB | 3.44 MB | 3.44 MB | bytes | 0.0% |
| cold t30 @0ms conversation visible | 1x | 3 | 684 | 703 | 641 | 703 | ms | 2.5% |
| cold t30 @0ms chat list visible | 1x | 3 | 372 | 387 | 320 | 387 | ms | 1.2% |
| cold t30 @0ms interactive | 1x | 3 | 990 | 1043 | 985 | 1043 | ms | 3.6% |
| cold t30 @0ms blocking time | 1x | 3 | 293 | 295 | 271 | 295 | ms | **12.6% noisy** |
| cold t30 @0ms JS requests | 1x | 3 | 49 | 49 | 49 | 49 | count | – |
| cold t30 @0ms JS transferred | 1x | 3 | 1.09 MB | 1.09 MB | 1.09 MB | 1.09 MB | bytes | 0.0% |
| cold t30 @0ms JS decoded | 1x | 3 | 3.40 MB | 3.40 MB | 3.40 MB | 3.40 MB | bytes | 0.0% |
| cold t200 @0ms conversation visible | 1x | 3 | 1360 | 1386 | 1346 | 1386 | ms | 1.4% |
| cold t200 @0ms chat list visible | 1x | 3 | 383 | 466 | 374 | 466 | ms | 2.9% |
| cold t200 @0ms interactive | 1x | 3 | 1492 | 1497 | 1471 | 1497 | ms | 0.6% |
| cold t200 @0ms blocking time | 1x | 3 | 826 | 858 | 823 | 858 | ms | 0.1% |
| cold t200 @0ms JS requests | 1x | 3 | 50 | 50 | 50 | 50 | count | – |
| cold t200 @0ms JS transferred | 1x | 3 | 1.09 MB | 1.09 MB | 1.09 MB | 1.09 MB | bytes | 0.0% |
| cold t200 @0ms JS decoded | 1x | 3 | 3.44 MB | 3.44 MB | 3.44 MB | 3.44 MB | bytes | 0.0% |
| cold t1000 @0ms conversation visible | 1x | 3 | 3989 | 4058 | 3970 | 4058 | ms | 0.3% |
| cold t1000 @0ms chat list visible | 1x | 3 | 522 | 592 | 500 | 592 | ms | 1.6% |
| cold t1000 @0ms interactive | 1x | 3 | 4241 | 4314 | 4214 | 4314 | ms | 0.2% |
| cold t1000 @0ms blocking time | 1x | 3 | 3358 | 3458 | 3348 | 3458 | ms | 0.4% |
| cold t1000 @0ms JS requests | 1x | 3 | 50 | 50 | 50 | 50 | count | – |
| cold t1000 @0ms JS transferred | 1x | 3 | 1.09 MB | 1.09 MB | 1.09 MB | 1.09 MB | bytes | 0.0% |
| cold t1000 @0ms JS decoded | 1x | 3 | 3.44 MB | 3.44 MB | 3.44 MB | 3.44 MB | bytes | 0.0% |
| warm t30 @100ms conversation visible | 1x | 4 | 516 | 524 | 472 | 524 | ms | 1.2% |
| warm t30 @100ms chat list visible | 1x | 4 | 523 | 537 | 516 | 537 | ms | 2.7% |
| warm t30 @100ms interactive | 1x | 4 | 733 | 737 | 705 | 737 | ms | 2.2% |
| warm t30 @100ms blocking time | 1x | 4 | 335 | 350 | 306 | 350 | ms | 0.0% |
| warm t30 @100ms JS requests | 1x | 4 | 48 | 48 | 48 | 48 | count | – |
| warm t30 @100ms JS transferred | 1x | 4 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t30 @100ms JS decoded | 1x | 4 | 3.40 MB | 3.40 MB | 3.40 MB | 3.40 MB | bytes | 0.0% |
| warm t200 @100ms conversation visible | 1x | 4 | 1607 | 1617 | 1601 | 1617 | ms | 0.2% |
| warm t200 @100ms chat list visible | 1x | 4 | 1726 | 1738 | 1617 | 1738 | ms | 0.3% |
| warm t200 @100ms interactive | 1x | 4 | 2025 | 2075 | 2022 | 2075 | ms | 0.2% |
| warm t200 @100ms blocking time | 1x | 4 | 1529 | 1536 | 1524 | 1536 | ms | 0.4% |
| warm t200 @100ms JS requests | 1x | 4 | 50 | 50 | 50 | 50 | count | – |
| warm t200 @100ms JS transferred | 1x | 4 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t200 @100ms JS decoded | 1x | 4 | 3.44 MB | 3.44 MB | 3.44 MB | 3.44 MB | bytes | 0.0% |
| cold t30 @100ms conversation visible | 1x | 3 | 1377 | 1385 | 1369 | 1385 | ms | 0.3% |
| cold t30 @100ms chat list visible | 1x | 3 | 1377 | 1385 | 1369 | 1385 | ms | 0.3% |
| cold t30 @100ms interactive | 1x | 3 | 1452 | 1455 | 1443 | 1455 | ms | 0.1% |
| cold t30 @100ms blocking time | 1x | 3 | 199 | 206 | 195 | 206 | ms | 4.0% |
| cold t30 @100ms JS requests | 1x | 3 | 42 | 42 | 42 | 42 | count | – |
| cold t30 @100ms JS transferred | 1x | 3 | 1.04 MB | 1.04 MB | 1.04 MB | 1.04 MB | bytes | 0.0% |
| cold t30 @100ms JS decoded | 1x | 3 | 3.11 MB | 3.11 MB | 3.11 MB | 3.11 MB | bytes | 0.0% |
| cold t200 @100ms conversation visible | 1x | 3 | 2046 | 2055 | 2043 | 2055 | ms | 0.8% |
| cold t200 @100ms chat list visible | 1x | 3 | 2046 | 2055 | 2043 | 2055 | ms | 0.8% |
| cold t200 @100ms interactive | 1x | 3 | 2228 | 2235 | 2213 | 2235 | ms | 0.9% |
| cold t200 @100ms blocking time | 1x | 3 | 855 | 868 | 854 | 868 | ms | 0.7% |
| cold t200 @100ms JS requests | 1x | 3 | 44 | 44 | 44 | 44 | count | – |
| cold t200 @100ms JS transferred | 1x | 3 | 1.05 MB | 1.05 MB | 1.05 MB | 1.05 MB | bytes | 0.0% |
| cold t200 @100ms JS decoded | 1x | 3 | 3.13 MB | 3.13 MB | 3.13 MB | 3.13 MB | bytes | 0.0% |
| warm t30 @0ms conversation visible | 4x | 3 | 1801 | 1815 | 1779 | 1815 | ms | 0.6% |
| warm t30 @0ms chat list visible | 4x | 3 | 570 | 599 | 566 | 599 | ms | 0.0% |
| warm t30 @0ms interactive | 4x | 3 | 2498 | 2529 | 2494 | 2529 | ms | 0.8% |
| warm t30 @0ms blocking time | 4x | 3 | 1593 | 1600 | 1574 | 1600 | ms | 1.3% |
| warm t30 @0ms JS requests | 4x | 3 | 49 | 49 | 49 | 49 | count | – |
| warm t30 @0ms JS transferred | 4x | 3 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t30 @0ms JS decoded | 4x | 3 | 3.40 MB | 3.40 MB | 3.40 MB | 3.40 MB | bytes | 0.0% |
| warm t200 @0ms conversation visible | 4x | 3 | 6588 | 6669 | 6518 | 6669 | ms | 0.5% |
| warm t200 @0ms chat list visible | 4x | 3 | 640 | 649 | 610 | 649 | ms | 1.5% |
| warm t200 @0ms interactive | 4x | 3 | 8040 | 8186 | 7863 | 8186 | ms | 0.7% |
| warm t200 @0ms blocking time | 4x | 3 | 6855 | 6975 | 6747 | 6975 | ms | 0.7% |
| warm t200 @0ms JS requests | 4x | 3 | 50 | 50 | 50 | 50 | count | – |
| warm t200 @0ms JS transferred | 4x | 3 | 0.0 kB | 0.0 kB | 0.0 kB | 0.0 kB | bytes | 0.0% |
| warm t200 @0ms JS decoded | 4x | 3 | 3.44 MB | 3.44 MB | 3.44 MB | 3.44 MB | bytes | 0.0% |
| cold t30 @0ms conversation visible | 4x | 2 | 2544 | 2627 | 2544 | 2627 | ms | 1.3% |
| cold t30 @0ms chat list visible | 4x | 2 | 1179 | 1192 | 1179 | 1192 | ms | 3.5% |
| cold t30 @0ms interactive | 4x | 2 | 2806 | 2916 | 2806 | 2916 | ms | 1.5% |
| cold t30 @0ms blocking time | 4x | 2 | 1322 | 1436 | 1322 | 1436 | ms | 0.5% |
| cold t30 @0ms JS requests | 4x | 2 | 49 | 49 | 49 | 49 | count | – |
| cold t30 @0ms JS transferred | 4x | 2 | 1.09 MB | 1.09 MB | 1.09 MB | 1.09 MB | bytes | 0.0% |
| cold t30 @0ms JS decoded | 4x | 2 | 3.40 MB | 3.40 MB | 3.40 MB | 3.40 MB | bytes | 0.0% |
| cold t200 @0ms conversation visible | 4x | 2 | 5421 | 5494 | 5421 | 5494 | ms | 1.1% |
| cold t200 @0ms chat list visible | 4x | 2 | 1222 | 1248 | 1222 | 1248 | ms | 0.7% |
| cold t200 @0ms interactive | 4x | 2 | 5861 | 5959 | 5861 | 5959 | ms | 1.0% |
| cold t200 @0ms blocking time | 4x | 2 | 4206 | 4245 | 4206 | 4245 | ms | 0.9% |
| cold t200 @0ms JS requests | 4x | 2 | 50 | 50 | 50 | 50 | count | – |
| cold t200 @0ms JS transferred | 4x | 2 | 1.09 MB | 1.09 MB | 1.09 MB | 1.09 MB | bytes | 0.0% |
| cold t200 @0ms JS decoded | 4x | 2 | 3.44 MB | 3.44 MB | 3.44 MB | 3.44 MB | bytes | 0.0% |

## streaming

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t200 mock:long frame median | 1x | 3 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 mock:long frame p95 | 1x | 3 | 50.0 | 50.0 | 49.9 | 50.0 | ms | 0.0% |
| t200 mock:long frame p99 | 1x | 3 | 50.1 | 50.1 | 50.1 | 50.1 | ms | 0.0% |
| t200 mock:long frame max | 1x | 3 | 50.1 | 83.3 | 50.1 | 83.3 | ms | **32.9% noisy** |
| t200 mock:long frames over 50ms | 1x | 3 | 2 | 4 | 2 | 4 | count | – |
| t200 mock:long long tasks | 1x | 3 | 104 | 162 | 50.0 | 162 | ms | **43.3% noisy** |
| t200 mock:long script (CDP) | 1x | 3 | 3183 | 3235 | 3161 | 3235 | ms | 0.2% |
| t200 mock:long stream duration | 1x | 3 | 3244 | 3246 | 3241 | 3246 | ms | 0.3% |
| t200 mock:long view jumps up | 1x | 3 | 2 | 2 | 2 | 2 | count | – |
| t200 mock:long largest scroll move | 1x | 3 | 39889 px | 40128 px | 39259 px | 40128 px | px | 0.0% |
| t200 mock:long end from bottom | 1x | 3 | 44519 px | 44758 px | 43889 px | 44758 px | px | 0.0% |
| t200 mock:long frames | 1x | 3 | 136 | 150 | 134 | 150 | count | – |
| t200 mock:markdown frame median | 1x | 2 | 33.3 | 49.9 | 33.3 | 49.9 | ms | 0.0% |
| t200 mock:markdown frame p95 | 1x | 2 | 50.1 | 50.1 | 50.1 | 50.1 | ms | 0.0% |
| t200 mock:markdown frame p99 | 1x | 2 | 50.1 | 66.7 | 50.1 | 66.7 | ms | **33.1% noisy** |
| t200 mock:markdown frame max | 1x | 2 | 50.1 | 66.7 | 50.1 | 66.7 | ms | **33.1% noisy** |
| t200 mock:markdown frames over 50ms | 1x | 2 | 4 | 5 | 4 | 5 | count | – |
| t200 mock:markdown long tasks | 1x | 2 | 100 | 104 | 100 | 104 | ms | **48.0% noisy** |
| t200 mock:markdown script (CDP) | 1x | 2 | 1806 | 1808 | 1806 | 1808 | ms | 3.0% |
| t200 mock:markdown stream duration | 1x | 2 | 1667 | 1693 | 1667 | 1693 | ms | 2.4% |
| t200 mock:markdown view jumps up | 1x | 2 | 2 | 2 | 2 | 2 | count | – |
| t200 mock:markdown largest scroll move | 1x | 2 | 40330 px | 40898 px | 40330 px | 40898 px | px | 0.0% |
| t200 mock:markdown end from bottom | 1x | 2 | 44989 px | 45557 px | 44989 px | 45557 px | px | 0.0% |
| t200 mock:markdown frames | 1x | 2 | 43 | 51 | 43 | 51 | count | – |
| new chat mock:long frame median | 1x | 3 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:long frame p95 | 1x | 3 | 16.7 | 16.8 | 16.7 | 16.8 | ms | 0.0% |
| new chat mock:long frame p99 | 1x | 3 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| new chat mock:long frame max | 1x | 3 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| new chat mock:long frames over 50ms | 1x | 3 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:long long tasks | 1x | 3 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| new chat mock:long script (CDP) | 1x | 3 | 293 | 295 | 287 | 295 | ms | 0.7% |
| new chat mock:long stream duration | 1x | 3 | 3223 | 3237 | 3219 | 3237 | ms | 0.9% |
| new chat mock:long view jumps up | 1x | 3 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:long largest scroll move | 1x | 3 | 35 px | 35 px | 35 px | 35 px | px | 0.0% |
| new chat mock:long end from bottom | 1x | 3 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| new chat mock:long frames | 1x | 3 | 193 | 194 | 193 | 194 | count | – |
| new chat mock:markdown frame median | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:markdown frame p95 | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:markdown frame p99 | 1x | 2 | 33.3 | 50.0 | 33.3 | 50.0 | ms | **49.5% noisy** |
| new chat mock:markdown frame max | 1x | 2 | 33.3 | 50.0 | 33.3 | 50.0 | ms | **49.5% noisy** |
| new chat mock:markdown frames over 50ms | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:markdown long tasks | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| new chat mock:markdown script (CDP) | 1x | 2 | 236 | 243 | 236 | 243 | ms | 1.1% |
| new chat mock:markdown stream duration | 1x | 2 | 1666 | 1670 | 1666 | 1670 | ms | 0.0% |
| new chat mock:markdown view jumps up | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:markdown largest scroll move | 1x | 2 | 96 px | 138 px | 96 px | 138 px | px | **21.9% noisy** |
| new chat mock:markdown end from bottom | 1x | 2 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| new chat mock:markdown frames | 1x | 2 | 98 | 99 | 98 | 99 | count | – |
| t200 mock:long frame median | 4x | 3 | 200 | 200 | 200 | 200 | ms | 0.0% |
| t200 mock:long frame p95 | 4x | 3 | 250 | 250 | 217 | 250 | ms | **6.6% noisy** |
| t200 mock:long frame p99 | 4x | 3 | 250 | 250 | 217 | 250 | ms | **6.6% noisy** |
| t200 mock:long frame max | 4x | 3 | 250 | 250 | 217 | 250 | ms | **6.6% noisy** |
| t200 mock:long frames over 50ms | 4x | 3 | 14 | 15 | 13 | 15 | count | – |
| t200 mock:long long tasks | 4x | 3 | 3557 | 3579 | 3456 | 3579 | ms | 0.5% |
| t200 mock:long script (CDP) | 4x | 3 | 3671 | 3714 | 3543 | 3714 | ms | 0.5% |
| t200 mock:long stream duration | 4x | 3 | 2944 | 2975 | 2806 | 2975 | ms | **5.8% noisy** |
| t200 mock:long view jumps up | 4x | 3 | 2 | 2 | 2 | 2 | count | – |
| t200 mock:long largest scroll move | 4x | 3 | 40998 px | 41366 px | 40630 px | 41366 px | px | 0.0% |
| t200 mock:long end from bottom | 4x | 3 | 45583 px | 45951 px | 45238 px | 45951 px | px | 0.0% |
| t200 mock:long frames | 4x | 3 | 14 | 15 | 13 | 15 | count | – |
| t200 mock:markdown frame median | 4x | 2 | 217 | 233 | 217 | 233 | ms | 0.0% |
| t200 mock:markdown frame p95 | 4x | 2 | 233 | 250 | 233 | 250 | ms | **7.1% noisy** |
| t200 mock:markdown frame p99 | 4x | 2 | 233 | 250 | 233 | 250 | ms | **7.1% noisy** |
| t200 mock:markdown frame max | 4x | 2 | 233 | 250 | 233 | 250 | ms | **7.1% noisy** |
| t200 mock:markdown frames over 50ms | 4x | 2 | 6 | 7 | 6 | 7 | count | – |
| t200 mock:markdown long tasks | 4x | 2 | 2136 | 2354 | 2136 | 2354 | ms | 1.8% |
| t200 mock:markdown script (CDP) | 4x | 2 | 2222 | 2448 | 2222 | 2448 | ms | 1.8% |
| t200 mock:markdown stream duration | 4x | 2 | 1385 | 1588 | 1385 | 1588 | ms | 2.2% |
| t200 mock:markdown view jumps up | 4x | 2 | 2 | 2 | 2 | 2 | count | – |
| t200 mock:markdown largest scroll move | 4x | 2 | 41734 px | 42102 px | 41734 px | 42102 px | px | 0.0% |
| t200 mock:markdown end from bottom | 4x | 2 | 46290 px | 46658 px | 46290 px | 46658 px | px | 0.0% |
| t200 mock:markdown frames | 4x | 2 | 6 | 7 | 6 | 7 | count | – |
| new chat mock:long frame median | 4x | 3 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:long frame p95 | 4x | 3 | 16.8 | 66.6 | 16.7 | 66.6 | ms | 0.6% |
| new chat mock:long frame p99 | 4x | 3 | 33.3 | 133 | 16.8 | 133 | ms | 0.0% |
| new chat mock:long frame max | 4x | 3 | 66.7 | 250 | 66.6 | 250 | ms | 0.1% |
| new chat mock:long frames over 50ms | 4x | 3 | 1 | 9 | 1 | 9 | count | – |
| new chat mock:long long tasks | 4x | 3 | 70.0 | 1297 | 61.0 | 1297 | ms | 4.3% |
| new chat mock:long script (CDP) | 4x | 3 | 1301 | 1889 | 1300 | 1889 | ms | 2.6% |
| new chat mock:long stream duration | 4x | 3 | 3201 | 3209 | 2832 | 3209 | ms | 1.7% |
| new chat mock:long view jumps up | 4x | 3 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:long largest scroll move | 4x | 3 | 35 px | 35 px | 35 px | 35 px | px | 0.0% |
| new chat mock:long end from bottom | 4x | 3 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| new chat mock:long frames | 4x | 3 | 189 | 191 | 138 | 191 | count | – |
| new chat mock:markdown frame median | 4x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| new chat mock:markdown frame p95 | 4x | 2 | 50.0 | 50.0 | 50.0 | 50.0 | ms | **33.4% noisy** |
| new chat mock:markdown frame p99 | 4x | 2 | 267 | 300 | 267 | 300 | ms | **18.8% noisy** |
| new chat mock:markdown frame max | 4x | 2 | 267 | 300 | 267 | 300 | ms | **18.8% noisy** |
| new chat mock:markdown frames over 50ms | 4x | 2 | 1 | 2 | 1 | 2 | count | – |
| new chat mock:markdown long tasks | 4x | 2 | 375 | 379 | 375 | 379 | ms | **30.7% noisy** |
| new chat mock:markdown script (CDP) | 4x | 2 | 1226 | 1275 | 1226 | 1275 | ms | **21.2% noisy** |
| new chat mock:markdown stream duration | 4x | 2 | 1770 | 1886 | 1770 | 1886 | ms | 4.0% |
| new chat mock:markdown view jumps up | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| new chat mock:markdown largest scroll move | 4x | 2 | 84 px | 96 px | 84 px | 96 px | px | 0.0% |
| new chat mock:markdown end from bottom | 4x | 2 | 0 px | 0 px | 0 px | 0 px | px | 0.0% |
| new chat mock:markdown frames | 4x | 2 | 70 | 71 | 70 | 71 | count | – |

## scrolling

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t200 frame median | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 frame p95 | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 frame p99 | 1x | 2 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t200 frame max | 1x | 2 | 16.8 | 99.9 | 16.8 | 99.9 | ms | 0.0% |
| t200 frames over 50ms | 1x | 2 | 0 | 1 | 0 | 1 | count | – |
| t200 long tasks | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t200 script (CDP) | 1x | 2 | 200 | 202 | 200 | 202 | ms | 2.0% |
| t200 layout+style (CDP) | 1x | 2 | 203 | 225 | 203 | 225 | ms | 1.6% |
| t200 items painted late | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shifts | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shift score | 1x | 2 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t200 distance scrolled | 1x | 2 | 15686 px | 15686 px | 15686 px | 15686 px | px | 0.0% |
| t200 scroll speed | 1x | 2 | 2502 px | 2535 px | 2502 px | 2535 px | px | 1.1% |
| t200 frame median | 4x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t200 frame p95 | 4x | 2 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.6% |
| t200 frame p99 | 4x | 2 | 33.3 | 33.4 | 33.3 | 33.4 | ms | 0.0% |
| t200 frame max | 4x | 2 | 50.1 | 66.7 | 50.1 | 66.7 | ms | 0.0% |
| t200 frames over 50ms | 4x | 2 | 1 | 2 | 1 | 2 | count | – |
| t200 long tasks | 4x | 2 | 51.0 | 116 | 51.0 | 116 | ms | **100.0% noisy** |
| t200 script (CDP) | 4x | 2 | 851 | 876 | 851 | 876 | ms | 0.9% |
| t200 layout+style (CDP) | 4x | 2 | 842 | 879 | 842 | 879 | ms | 1.2% |
| t200 items painted late | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shifts | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 layout shift score | 4x | 2 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t200 distance scrolled | 4x | 2 | 15686 px | 15686 px | 15686 px | 15686 px | px | 0.0% |
| t200 scroll speed | 4x | 2 | 2164 px | 2167 px | 2164 px | 2167 px | px | 0.3% |
| t1000 frame median | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t1000 frame p95 | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.6% |
| t1000 frame p99 | 1x | 2 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t1000 frame max | 1x | 2 | 16.8 | 16.8 | 16.8 | 16.8 | ms | 0.0% |
| t1000 frames over 50ms | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t1000 long tasks | 1x | 2 | 0.0 | 0.0 | 0.0 | 0.0 | ms | 0.0% |
| t1000 script (CDP) | 1x | 2 | 790 | 800 | 790 | 800 | ms | 1.2% |
| t1000 layout+style (CDP) | 1x | 2 | 369 | 371 | 369 | 371 | ms | 0.2% |
| t1000 items painted late | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shifts | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shift score | 1x | 2 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t1000 distance scrolled | 1x | 2 | 16759 px | 16759 px | 16759 px | 16759 px | px | 0.0% |
| t1000 scroll speed | 1x | 2 | 2618 px | 2643 px | 2618 px | 2643 px | px | 0.4% |
| t1000 frame median | 4x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| t1000 frame p95 | 4x | 2 | 50.0 | 50.0 | 50.0 | 50.0 | ms | 0.0% |
| t1000 frame p99 | 4x | 2 | 66.7 | 83.3 | 66.7 | 83.3 | ms | **25.0% noisy** |
| t1000 frame max | 4x | 2 | 100 | 117 | 100 | 117 | ms | 0.0% |
| t1000 frames over 50ms | 4x | 2 | 13 | 16 | 13 | 16 | count | – |
| t1000 long tasks | 4x | 2 | 1713 | 1757 | 1713 | 1757 | ms | 2.6% |
| t1000 script (CDP) | 4x | 2 | 3454 | 3470 | 3454 | 3470 | ms | 0.1% |
| t1000 layout+style (CDP) | 4x | 2 | 1577 | 1584 | 1577 | 1584 | ms | 0.5% |
| t1000 items painted late | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shifts | 4x | 2 | 0 | 0 | 0 | 0 | count | – |
| t1000 layout shift score | 4x | 2 | 0.000 | 0.000 | 0.000 | 0.000 | ratio | 0.0% |
| t1000 distance scrolled | 4x | 2 | 16759 px | 16759 px | 16759 px | 16759 px | px | 0.0% |
| t1000 scroll speed | 4x | 2 | 1538 px | 1558 px | 1538 px | 1558 px | px | 1.6% |

## typing

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| t200 key→frame median | 1x | 2 | 40.7 | 41.9 | 40.7 | 41.9 | ms | 2.5% |
| t200 key→frame p95 | 1x | 2 | 44.5 | 48.1 | 44.5 | 48.1 | ms | 1.1% |
| t200 key→frame max | 1x | 2 | 47.8 | 55.7 | 47.8 | 55.7 | ms | 2.9% |
| t200 keys with event ≥16ms | 1x | 2 | 1.000 | 1.000 | 1.000 | 1.000 | ratio | 0.0% |
| t200 event duration p95 (≥16ms only) | 1x | 2 | 48.0 | 48.0 | 48.0 | 48.0 | ms | **16.7% noisy** |
| t200 event duration max | 1x | 2 | 48.0 | 56.0 | 48.0 | 56.0 | ms | 0.0% |
| t200 event processing max | 1x | 2 | 0.2 | 0.7 | 0.2 | 0.7 | ms | 0.0% |
| t200 frame p95 | 1x | 2 | 33.3 | 33.3 | 33.3 | 33.3 | ms | 0.0% |
| t200 frames over 50ms | 1x | 2 | 0 | 0 | 0 | 0 | count | – |
| t200 long tasks | 1x | 2 | 0.0 | 50.0 | 0.0 | 50.0 | ms | 0.0% |
| t200 script (CDP) | 1x | 2 | 2889 | 3012 | 2889 | 3012 | ms | 2.2% |
| t200 key→frame median | 4x | 2 | 171 | 172 | 171 | 172 | ms | 3.0% |
| t200 key→frame p95 | 4x | 2 | 183 | 188 | 183 | 188 | ms | 3.5% |
| t200 key→frame max | 4x | 2 | 193 | 208 | 193 | 208 | ms | 4.8% |
| t200 keys with event ≥16ms | 4x | 2 | 1.000 | 1.000 | 1.000 | 1.000 | ratio | 0.0% |
| t200 event duration p95 (≥16ms only) | 4x | 2 | 176 | 184 | 176 | 184 | ms | 4.5% |
| t200 event duration max | 4x | 2 | 184 | 192 | 184 | 192 | ms | 4.3% |
| t200 event processing max | 4x | 2 | 0.9 | 0.9 | 0.9 | 0.9 | ms | **33.3% noisy** |
| t200 frame p95 | 4x | 2 | 150 | 150 | 150 | 150 | ms | 0.0% |
| t200 frames over 50ms | 4x | 2 | 80 | 80 | 80 | 80 | count | – |
| t200 long tasks | 4x | 2 | 12632 | 12739 | 12632 | 12739 | ms | 3.5% |
| t200 script (CDP) | 4x | 2 | 12178 | 12301 | 12178 | 12301 | ms | 3.7% |
| t1000 key→frame median | 1x | 2 | 196 | 197 | 196 | 197 | ms | 0.9% |
| t1000 key→frame p95 | 1x | 2 | 214 | 238 | 214 | 238 | ms | 2.3% |
| t1000 key→frame max | 1x | 2 | 331 | 348 | 331 | 348 | ms | 2.5% |
| t1000 keys with event ≥16ms | 1x | 2 | 1.000 | 1.000 | 1.000 | 1.000 | ratio | 0.0% |
| t1000 event duration p95 (≥16ms only) | 1x | 2 | 320 | 320 | 320 | 320 | ms | **27.5% noisy** |
| t1000 event duration max | 1x | 2 | 320 | 336 | 320 | 336 | ms | 0.0% |
| t1000 event processing max | 1x | 2 | 0.2 | 0.3 | 0.2 | 0.3 | ms | 0.0% |
| t1000 frame p95 | 1x | 2 | 167 | 183 | 167 | 183 | ms | **9.9% noisy** |
| t1000 frames over 50ms | 1x | 2 | 80 | 80 | 80 | 80 | count | – |
| t1000 long tasks | 1x | 2 | 15277 | 15603 | 15277 | 15603 | ms | 1.5% |
| t1000 script (CDP) | 1x | 2 | 15008 | 15325 | 15008 | 15325 | ms | 1.6% |
| t200 while streaming key→frame median | 1x | 2 | 94.2 | 99.3 | 94.2 | 99.3 | ms | 0.1% |
| t200 while streaming key→frame p95 | 1x | 2 | 122 | 124 | 122 | 124 | ms | 4.3% |
| t200 while streaming key→frame max | 1x | 2 | 126 | 148 | 126 | 148 | ms | **40.6% noisy** |
| t200 while streaming keys with event ≥16ms | 1x | 2 | 1.000 | 1.000 | 1.000 | 1.000 | ratio | 0.0% |
| t200 while streaming event duration p95 (≥16ms only) | 1x | 2 | 88.0 | 88.0 | 88.0 | 88.0 | ms | **18.2% noisy** |
| t200 while streaming event duration max | 1x | 2 | 96.0 | 128 | 96.0 | 128 | ms | **8.3% noisy** |
| t200 while streaming event processing max | 1x | 2 | 0.3 | 0.3 | 0.3 | 0.3 | ms | **33.3% noisy** |
| t200 while streaming frame p95 | 1x | 2 | 100 | 100 | 100 | 100 | ms | 0.1% |
| t200 while streaming frames over 50ms | 1x | 2 | 25 | 26 | 25 | 26 | count | – |
| t200 while streaming long tasks | 1x | 2 | 213 | 532 | 213 | 532 | ms | 1.4% |
| t200 while streaming script (CDP) | 1x | 2 | 3301 | 3522 | 3301 | 3522 | ms | 0.4% |
| t200 while streaming key→frame median | 4x | 2 | 760 | 841 | 760 | 841 | ms | 2.6% |
| t200 while streaming key→frame p95 | 4x | 2 | 1034 | 1214 | 1034 | 1214 | ms | **18.6% noisy** |
| t200 while streaming key→frame max | 4x | 2 | 1034 | 1214 | 1034 | 1214 | ms | **18.6% noisy** |
| t200 while streaming keys with event ≥16ms | 4x | 2 | 1.000 | 1.000 | 1.000 | 1.000 | ratio | 0.0% |
| t200 while streaming event duration p95 (≥16ms only) | 4x | 2 | 456 | 512 | 456 | 512 | ms | **14.0% noisy** |
| t200 while streaming event duration max | 4x | 2 | 456 | 512 | 456 | 512 | ms | **14.0% noisy** |
| t200 while streaming event processing max | 4x | 2 | 0.8 | 1.1 | 0.8 | 1.1 | ms | **25.0% noisy** |
| t200 while streaming frame p95 | 4x | 2 | 433 | 517 | 433 | 517 | ms | 0.0% |
| t200 while streaming frames over 50ms | 4x | 2 | 11 | 12 | 11 | 12 | count | – |
| t200 while streaming long tasks | 4x | 2 | 3962 | 4167 | 3962 | 4167 | ms | **7.4% noisy** |
| t200 while streaming script (CDP) | 4x | 2 | 3642 | 3880 | 3642 | 3880 | ms | **7.7% noisy** |

## sidebar

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| warm reload: list visible | 1x | 4 | 418 | 509 | 414 | 509 | ms | **25.4% noisy** |
| list scroll frame median | 1x | 2 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| list scroll frame p95 | 1x | 2 | 50.0 | 50.0 | 50.0 | 50.0 | ms | **33.2% noisy** |
| list scroll frame max | 1x | 2 | 100 | 100 | 100 | 100 | ms | **33.4% noisy** |
| list scroll frames over 50ms | 1x | 2 | 11 | 12 | 11 | 12 | count | – |
| list scroll long tasks | 1x | 2 | 1125 | 1202 | 1125 | 1202 | ms | **10.0% noisy** |
| list scroll script (CDP) | 1x | 2 | 1627 | 1679 | 1627 | 1679 | ms | 4.5% |
| list scroll rows before | 1x | 2 | 30 | 30 | 30 | 30 | count | – |
| list scroll rows after | 1x | 2 | 930 | 930 | 930 | 930 | count | – |
| open row menu | 1x | 4 | 37.8 | 41.9 | 36.7 | 41.9 | ms | 2.9% |
| pin (click → row under Pinned) | 1x | 4 | 39.3 | 39.6 | 35.3 | 39.6 | ms | 1.5% |
| warm reload: list visible | 4x | 3 | 2203 | 2239 | 2173 | 2239 | ms | **27.4% noisy** |
| list scroll frame median | 4x | 1 | 16.7 | 16.7 | 16.7 | 16.7 | ms | 0.0% |
| list scroll frame p95 | 4x | 1 | 217 | 217 | 217 | 217 | ms | **15.3% noisy** |
| list scroll frame max | 4x | 1 | 400 | 400 | 400 | 400 | ms | **12.5% noisy** |
| list scroll frames over 50ms | 4x | 1 | 27 | 27 | 27 | 27 | count | – |
| list scroll long tasks | 4x | 1 | 5486 | 5486 | 5486 | 5486 | ms | **6.5% noisy** |
| list scroll script (CDP) | 4x | 1 | 5341 | 5341 | 5341 | 5341 | ms | **10.6% noisy** |
| list scroll rows before | 4x | 1 | 30 | 30 | 30 | 30 | count | – |
| list scroll rows after | 4x | 1 | 810 | 810 | 810 | 810 | count | – |
| open row menu | 4x | 4 | 74.9 | 119 | 71.6 | 119 | ms | 4.3% |
| pin (click → row under Pinned) | 4x | 4 | 82.2 | 96.4 | 81.9 | 96.4 | ms | **9.1% noisy** |

## new-chat

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| from t200: composer ready | 1x | 4 | 103 | 135 | 103 | 135 | ms | **5.2% noisy** |
| from t200: script (CDP) | 1x | 4 | 88.6 | 112 | 85.2 | 112 | ms | 1.2% |
| from t200: composer ready | 4x | 4 | 459 | 640 | 424 | 640 | ms | **9.1% noisy** |
| from t200: script (CDP) | 4x | 4 | 410 | 531 | 376 | 531 | ms | **8.0% noisy** |
| from t1000: composer ready | 1x | 3 | 426 | 648 | 402 | 648 | ms | 0.9% |
| from t1000: script (CDP) | 1x | 3 | 451 | 601 | 385 | 601 | ms | **8.7% noisy** |
| first message: first text on screen | 1x | 2 | 301 | 438 | 301 | 438 | ms | 4.4% |

- first message: first text on screen: mock model pacing dominates; not app-bound

## memory

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| small chat: JS heap | 1x | 2 | 17.8 MB | 17.9 MB | 17.8 MB | 17.9 MB | MB | 0.0% |
| small chat: DOM nodes (CDP) | 1x | 2 | 713 | 715 | 713 | 715 | count | – |
| small chat: elements in document | 1x | 2 | 503 | 504 | 503 | 504 | count | – |
| 1000-message thread open: JS heap | 1x | 2 | 175.2 MB | 175.3 MB | 175.2 MB | 175.3 MB | MB | 0.0% |
| 1000-message thread open: DOM nodes (CDP) | 1x | 2 | 210853 | 210855 | 210853 | 210855 | count | – |
| 1000-message thread open: elements in document | 1x | 2 | 127830 | 127831 | 127830 | 127831 | count | – |
| after 10 more chats: JS heap | 1x | 2 | 29.9 MB | 29.9 MB | 29.9 MB | 29.9 MB | MB | 0.0% |
| after 10 more chats: DOM nodes (CDP) | 1x | 2 | 778 | 780 | 778 | 780 | count | – |
| after 10 more chats: elements in document | 1x | 2 | 512 | 513 | 512 | 513 | count | – |
| elements per assistant message (t200) | 1x | 2 | 241.3 | 241.3 | 241.3 | 241.3 | count | – |
| elements per user message (t200) | 1x | 2 | 4 | 4 | 4 | 4 | count | – |
| largest assistant message (t200) | 1x | 2 | 826 | 826 | 826 | 826 | count | – |

## bundle

| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |
| --- | --- | --: | --: | --: | --: | --: | --- | --: |
| /: JS requests | 1x | 1 | 40 | 40 | 40 | 40 | count | – |
| /: JS transferred | 1x | 1 | 1007.2 kB | 1007.2 kB | 1007.2 kB | 1007.2 kB | bytes | 0.0% |
| /: JS decoded | 1x | 1 | 2.95 MB | 2.95 MB | 2.95 MB | 2.95 MB | bytes | 0.0% |
| /chat/<id>: JS requests | 1x | 1 | 49 | 49 | 49 | 49 | count | – |
| /chat/<id>: JS transferred | 1x | 1 | 1.09 MB | 1.09 MB | 1.09 MB | 1.09 MB | bytes | 0.0% |
| /chat/<id>: JS decoded | 1x | 1 | 3.40 MB | 3.40 MB | 3.40 MB | 3.40 MB | bytes | 0.0% |
| /settings: JS requests | 1x | 1 | 43 | 43 | 43 | 43 | count | – |
| /settings: JS transferred | 1x | 1 | 1.01 MB | 1.01 MB | 1.01 MB | 1.01 MB | bytes | 0.0% |
| /settings: JS decoded | 1x | 1 | 3.03 MB | 3.03 MB | 3.03 MB | 3.03 MB | bytes | 0.0% |
| /chat/<id>: largest chunk | 1x | 1 | 344.0 kB | 344.0 kB | 344.0 kB | 344.0 kB | bytes | 0.0% |

- /chat/<id>: largest chunk: 0wi4v9b41lovm.js 344 kB (105 kB gz): katex, shiki, mermaid, streamdown, micromark/remark; 2n7jjiy84-xlr.js 307 kB (95 kB gz): shiki, mermaid, streamdown, micromark/remark; 08d0_otl_8t2z.js 286 kB (77 kB gz): zod, ai sdk; 3k7fad37xum0w.js 286 kB (97 kB gz): @base-ui; 1z_mdlz3wyx3v.js 229 kB (72 kB gz): react-dom
