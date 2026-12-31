Trials: 320 logged, 0 incomplete, 0 with a press the X listener never saw, 0 traced without a matching frame. Plain 224, traced 48, top and bottom 48.

| quantity | n | median | SD | p95 | max |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1. longest polling gap in the trial | 224 | 0.593 | 1.458 | 2.599 | 18.320 |
| 1. longest gap near the two moments | 224 | 0.129 | 0.486 | 1.156 | 4.138 |
| 1. gap at the transition | 224 | 0.000 | 0.002 | 0.000 | 0.021 |
| 1. send overshoot | 224 | 0.000 | 0.097 | 0.000 | 1.457 |
| 2. send to X client, click | 84 | 0.278 | 0.043 | 0.339 | 0.391 |
| 2. send to X client, Space | 84 | 0.261 | 0.051 | 0.357 | 0.402 |
| 3. send to event.timeStamp, click | 84 | -0.220 | 0.314 | 0.746 | 0.844 |
| 3. send to event.timeStamp, Space | 84 | -0.219 | 0.295 | 0.712 | 0.804 |
| 3. send to page handler, click | 84 | 1.511 | 0.175 | 1.816 | 2.291 |
| 3. send to page handler, Space | 84 | 1.377 | 0.173 | 1.766 | 2.124 |
| 4. green minus Display::FrameDisplayed, traced | 48 | -0.461 | 0.077 | 0.588 | 0.618 |
| 5. green minus presentationTime | 224 | -0.434 | 0.094 | 0.570 | 1.227 |
| 5. green minus presentationTime, traced | 48 | -0.466 | 0.077 | 0.590 | 0.619 |
| 5. green minus rAF timestamp | 224 | 11.253 | 4.884 | 19.260 | 20.998 |
| 5. green minus rAF timestamp, traced | 48 | 11.776 | 5.517 | 19.396 | 19.691 |
| **6. robot's own error** | 168 | 0.268 | 0.048 | 0.354 | 0.402 |

Drop rules. Drops are counted over all 224 plain trials. The columns n, median, p95 and max are the robot's own error (row 6) over the kept trials in which the X listener ran.

| rule | dropped | n | median | p95 | max |
| --- | ---: | ---: | ---: | ---: | ---: |
| nothing dropped | 0 of 224 (0.0%) | 168 | 0.268 | 0.354 | 0.402 |
| strict rule | 201 of 224 (89.7%) | 19 | 0.262 | 0.324 | 0.366 |
| narrow rule | 75 of 224 (33.5%) | 118 | 0.267 | 0.361 | 0.391 |
| used: over 0.2 ms at the transition or the send | 1 of 224 (0.4%) | 168 | 0.268 | 0.354 | 0.402 |

Checks:

| quantity | n | median | SD | p95 | max |
| --- | ---: | ---: | ---: | ---: | ---: |
| event.timeStamp minus X server millisecond, click | 84 | 0.0040 | 0.0000 | 0.0040 | 0.0040 |
| event.timeStamp minus X server millisecond, Space | 84 | 0.0040 | 0.0000 | 0.0040 | 0.0040 |
| send to page handler, click, no X listener | 28 | 1.4252 | 0.1121 | 1.5737 | 1.6167 |
| send to page handler, Space, no X listener | 28 | 1.4094 | 0.1801 | 1.6703 | 2.0994 |
| green minus presentationTime, top of the page | 24 | -0.6467 | 0.0655 | 0.7701 | 0.7784 |
| green minus presentationTime, bottom of the page | 24 | -0.2008 | 0.0642 | 0.3012 | 0.3237 |
| presentationTime minus Display::FrameDisplayed | 48 | 0.0040 | 0.0020 | 0.0070 | 0.0080 |
| Display::FrameDisplayed minus buffer swap finished | 48 | 0.0215 | 0.0059 | 0.0303 | 0.0380 |
| mark mapped by NavigationStart minus its trace time | 48 | 0.0030 | 0.0019 | 0.0070 | 0.0080 |
| green minus performance.now() at the change | 224 | 3.2546 | 0.4174 | 3.8437 | 7.1781 |
| performance.now() at the change minus rAF timestamp | 224 | 7.9675 | 4.8793 | 15.9580 | 16.4450 |

Rhythm of the gaps over 0.2 ms, all 320 complete trials:

| start modulo 4 ms, from | 0.0 | 0.5 | 1.0 | 1.5 | 2.0 | 2.5 | 3.0 | 3.5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gaps over 0.2 ms | 149 | 127 | 188 | 152 | 285 | 223 | 209 | 139 |
