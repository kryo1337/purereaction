# Bench results

<!-- comparison:start -->

## Comparison

The result error is the number the page shows minus the true time from the green pixel to the press. The smaller its absolute value and its SD, the better.

All of this was measured on one machine without a GPU and without a monitor (see "Machine"). Green is a pixel in the memory of a virtual screen, so the values can be different on a real display.

| page | input | result error median | SD | p95 | onset error median | draw latency median | kept | dropped | not recorded | failed | wrong |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| current | click | -12.59 | 0.74 | 13.65 | 12.26 | 11.78 | 100 | 0 | 0 | 0 | 100 |
| current | Space | -12.51 | 0.72 | 13.56 | 12.23 | 13.76 | 100 | 0 | 0 | 0 | 100 |
| freescreentest | click | 5.93 | 1.06 | 8.07 | -6.24 | - | 50 | 0 | 0 | 0 | 2 |
| freescreentest | Space | 6.15 | 1.13 | 8.62 | -6.39 | - | 50 | 0 | 0 | 0 | 4 |
| humanbenchmark | click | 8.63 | 1.75 | 11.47 | -7.25 | - | 100 | 0 | 0 | 0 | 63 |
| current, control | click | -12.15 | 0.69 | 12.86 | 11.92 | 13.63 | 49 | 1 | 0 | 0 | 49 |
| variant-a | click | -0.81 | 0.49 | 1.47 | 0.49 | 14.39 | 100 | 0 | 0 | 0 | 0 |
| variant-a | Space | -0.71 | 0.42 | 1.38 | 0.48 | 14.59 | 99 | 1 | 0 | 0 | 0 |
| variant-b | click | -1.69 | 0.79 | 2.51 | 1.37 | 10.66 | 100 | 0 | 0 | 0 | 0 |
| variant-b | Space | -1.77 | 0.64 | 2.89 | 1.46 | 11.98 | 100 | 0 | 0 | 0 | 0 |
| variant-c | click | -1.31 | 1.57 | 2.13 | 1.23 | 3.08 | 100 | 0 | 0 | 0 | 1 |
| variant-c | Space | -1.43 | 1.86 | 2.28 | 1.27 | 3.21 | 100 | 0 | 0 | 0 | 1 |
| variant-c-webgl | click | 2.76 | 1.83 | 4.71 | -3.05 | 7.48 | 49 | 1 | 0 | 0 | 1 |
| variant-a, 30 ms load | click | -0.61 | 0.36 | 1.40 | 0.49 | 20.76 | 19 | 1 | 0 | 0 | 0 |
| variant-b, 30 ms load | click | -1.77 | 0.53 | 2.47 | 1.57 | 14.20 | 20 | 0 | 0 | 0 | 0 |
| variant-c, 30 ms load | click | -1.64 | 0.32 | 2.27 | 1.36 | 17.08 | 20 | 0 | 0 | 0 | 0 |
| page | click | -0.61 | 0.48 | 1.27 | 0.31 | 12.76 | 40 | 0 | 0 | 0 | 0 |
| page | Space | -0.57 | 0.46 | 1.08 | 0.31 | 14.39 | 40 | 0 | 0 | 0 | 0 |

All times are in ms. The words are explained in "Before any change". "Not recorded" counts the trials that the page itself refused, because it could not tell when green was shown. `current` is the page as it was before this work (commit 36eb664), not the page of today. "current, control" is the same page, measured again together with the variants. "-" means that there is no value.

This section is computed from `data/before.jsonl`, `data/variants.jsonl`, `data/load.jsonl`, `data/page.jsonl`. To write it again:

```sh
cd bench
node report.mjs --section comparison
```

### The choice

This rule was fixed before the measurement: "The winner has the smallest absolute median result error, over click and Space together. When two are within 0.5 ms of each other, the smaller SD wins. A variant that ever records a wrong result as valid loses."

A wrong result is a kept trial, with or without load, that the page recorded as valid and whose result error is over 8.33 ms, in either direction. That is half a refresh at 60 Hz. The median, SD, p95 and n below are from the trials without load.

| variant | median | SD | p95 | n | wrong plain | wrong with load |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| variant-a | -0.76 | 0.45 | 1.41 | 199 | 0 | 0 |
| variant-b | -1.73 | 0.72 | 2.76 | 200 | 0 | 0 |
| variant-c | -1.38 | 1.72 | 2.25 | 200 | 2 | 0 |
| variant-c-webgl (not a candidate) | 2.76 | 1.83 | 4.71 | 49 | 1 | - |

Out: variant-c (2 wrong results). The winner is **variant-a**, decided by the median: no other variant that is left has an absolute median within 0.5 ms of it.

<!-- comparison:end -->

The two wrong results of variant-c are real, not slips of the robot. In these two
trials green reached the screen 14.5 and 19.9 ms after the page had drawn it. The
usual time is about 2 ms. Variant-c adds a fixed delay to the time of its draw. Its
check for late frames leaves room for one to two refreshes, so it missed these
two. Variant-a gets the time of the frame itself.

## Calibration

A robot watches one pixel of a virtual screen. When the pixel turns green it
notes the time T, waits a known delay D and presses. Later the bench compares
the number a reaction-time page shows with (press sent - pixel green). This
section shows how large the robot's own error is.

**The robot's own error is 0.354 ms at the 95th percentile (limit: 1 ms).**
Nearly all of it is the time the X server needs to pass the press on. In 1 of
224 trials the press itself went out 1.457 ms late; see "Drop rule".

### Machine

- Virtual machine, Ubuntu 24.04, kernel 6.18.44, 4 CPUs (Intel Xeon 2.10 GHz),
  no GPU, no monitor.
- Xvfb screen, 1280x720, 24 bit, no cursor drawn (`-nocursor`). There is no real
  display and no real mouse, so the delay of a monitor and of a USB device is
  not part of any number here.
- Chrome for Testing 159.0.8154.112 in a normal window, drawing in software.
- Chrome and Xvfb run on CPUs 0-2. The robot is pinned to CPU 3 with real-time
  priority (SCHED_FIFO 50). Other processes of the machine may also use CPU 3,
  but ordinary ones cannot outrank the robot. The kernel limit on real-time
  tasks is lifted during a run and put back afterwards.
- The kernel also keeps a "fair server", which can give ordinary tasks a little
  time on a CPU that a real-time task holds. This machine does not let us read or
  change its settings, so it was left alone.

### Command

```sh
cd bench
npm ci
node calibrate.mjs
```

It needs root, gcc, Xvfb and the X11, Xtst and Xi headers, and takes about 13
minutes. It writes every trial to `data/calibration.jsonl` and the tables to
`data/calibration-table.md`. A run that stops early keeps its trials in
`data/calibration.jsonl.partial`. To compute every number below again from the saved
trials, without measuring:

```sh
node calibrate.mjs --table
```

`node idle-gaps.mjs` measures the robot without a browser (4 minutes). It writes
`data/idle-gaps.jsonl` and `data/idle-gaps-table.md`, and also takes `--table`.

### Chrome flags

The list lives in `lib/browser.mjs` and is the same for every page.

| flag | reason |
| --- | --- |
| `--no-first-run`, `--no-default-browser-check` | no prompts |
| `--password-store=basic` | no wait for a system keyring |
| `--disable-background-networking`, `--disable-component-update` | less background work during a trial |
| `--ozone-platform=x11` | use the X display |
| `--window-position=0,0`, `--window-size=1280,720` | the window fills the screen |
| `--enable-unsafe-swiftshader`, `--use-angle=swiftshader-webgl` | WebGL works in software; pages are still drawn by the same software compositor |
| `--proxy-server`, `--proxy-bypass-list` | the network of this machine; localhost goes direct |

The launcher adds a fresh profile and a debugging port. `/usr/bin/google-chrome`
adds `--no-sandbox` because the bench runs as root. No flag changes vsync, frame
pacing or timers.

### Definitions

- All times are on the Linux clock CLOCK_MONOTONIC, in ms.
- Page times are moved to that clock by adding NavigationStart from the Chrome
  DevTools call `Performance.getMetrics`. Trace times are already on it.
- **Green**: the first clock reading after the robot read the go colour.
- **Sampled pixel**: x 640 and y 460 on the screen, the middle of the page. The
  page fills the screen from y 200 to 719. The checks also use y 212 (top) and
  y 714 (bottom).
- **Send**: the clock reading just before the robot sends the press.
- **D**: 200 ms plus a random 0 to 16.7 ms.
- **Gap**: time between two clock readings in a row while the robot polls.
  "Near the two moments" means from 20 ms before green until the send.
- **Gap at the transition**: from the last clock reading before the robot's last
  look at a pixel that was not yet green, until green. The pixel changed
  somewhere in this time, so green is late by at most this much.
- **Send overshoot**: send minus (green + D).
- **Send to X client**: from the send until a second X connection has the press.
- **Robot's own error**: gap at the transition + send overshoot + send to X
  client, added per trial.
- **rAF timestamp**: the time Chrome passes to a `requestAnimationFrame` callback.
- **presentationTime**: the field of the page's Element Timing entry that says
  when Chrome believes the frame was shown.
- **Display::FrameDisplayed**: the event in Chrome's trace that marks the same
  moment. It is a single point in time with no duration, so its start and its end
  are the same.
- **SD** is the standard deviation. **p95** is the 95th percentile and **max**
  the maximum of the absolute value. The median keeps its sign.

### Table

Trials: 320 logged, 0 incomplete. Plain 224, traced 48, top and bottom 48. No
trial is left out of this table. Rows 2, 3 and 6 use the 168 plain trials in which
the second X connection listened; it saw the press every time.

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

0.000 means under 0.0005 ms.

### Drop rule

**The rule for every measurement of a real page, fixed after this calibration and
before the first such measurement: a trial is dropped when the gap at the
transition or the send overshoot is over 0.2 ms.** These are the only two gaps
that can change the measured numbers.

The first plan was stricter: drop a trial when its longest gap anywhere, from the
start of polling to the send, is over 0.2 ms. On this machine that strict rule
drops most trials. The gaps are spread over the
whole trial and come more often at one point of a 4 ms cycle (last table under
"Checks"). Chrome is not needed for them: without a browser they come too, with
real-time priority and without it.

| robot process | 2 s trials with a gap over 0.2 ms | such gaps per second | longest gap | sum of such gaps | time taken by the host |
| --- | ---: | ---: | ---: | ---: | ---: |
| real-time priority, limit lifted (used) | 40 of 40 | 5.49 | 8.386 | 257 | 330 |
| real-time priority, kernel limit left on | 40 of 40 | 5.88 | 50.614 | 3799 | 310 |
| ordinary priority | 38 of 40 | 5.67 | 13.698 | 269 | 350 |

"Time taken by the host" is what Linux reports as stolen from CPU 3, in steps of
10 ms. All times are in ms, over 80 s per row. The host takes about as much time
as the gaps add up to in the first and last row, so the host is the likely cause.
None of the three settings removed the gaps. Real-time priority with the limit lifted is used because the
limit adds pauses of about 50 ms.

A narrow rule that looks at the time from 20 ms before green to the send was tried
next. Every trial has the flags of both rules (`dropStrict`, `dropNear`), and
dropped trials stay in the data.

Drops are counted over all 224 plain trials. The columns n, median, p95 and max
are the robot's own error (row 6) over the kept trials in which the X listener ran.

| rule | dropped | n | median | p95 | max |
| --- | ---: | ---: | ---: | ---: | ---: |
| nothing dropped | 0 of 224 (0.0%) | 168 | 0.268 | 0.354 | 0.402 |
| strict rule | 201 of 224 (89.7%) | 19 | 0.262 | 0.324 | 0.366 |
| narrow rule | 75 of 224 (33.5%) | 118 | 0.267 | 0.361 | 0.391 |
| used: over 0.2 ms at the transition or the send | 1 of 224 (0.4%) | 168 | 0.268 | 0.354 | 0.402 |

The narrow rule still drops a third of the trials. The robot's error is about the
same under every rule, because a gap far from the two moments does no harm.

One gap over 0.2 ms did fall on the send: that press went out 1.457 ms late. The X
listener was off in that trial, so row 6 does not contain it; the send overshoot
row does. All three rules that drop trials drop this one.

### What the numbers say

- **Pixel green comes before Chrome's presentation time**, by about 0.43 ms. The
  X server copies the picture from top to bottom, then tells Chrome it is done,
  and only then does Chrome take the time (0.02 ms after its trace says the swap
  finished). A pixel at the top is therefore earlier than one at the bottom (see
  the checks).
- **Rows 4 and 5 (traced) are one measurement, not two.** presentationTime and
  Display::FrameDisplayed are the same Chrome timestamp. Their check only proves
  that the right frame was found in the trace and that the page clock was moved
  correctly.
- **event.timeStamp is a whole X server millisecond**, rounded down. That is why
  it is often earlier than the send. A page that uses it has up to 1 ms of
  rounding.
- **On this page the rAF timestamp is a poor time for green**: 11.3 ms (median)
  before it, with a large spread. The spread comes from this page. It asks for one
  frame at a random moment while nothing else is drawn, and the timestamp it gets
  is already 0 to 16.4 ms old. `performance.now()` in the same callback is much
  steadier. A page that runs `requestAnimationFrame` all the time was not measured,
  so do not use these numbers for it.
- The second X connection does not slow the page: the handler times with and
  without it are alike.

### Checks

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

When the gaps over 0.2 ms start, all 320 trials:

| start modulo 4 ms, from | 0.0 | 0.5 | 1.0 | 1.5 | 2.0 | 2.5 | 3.0 | 3.5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gaps over 0.2 ms | 149 | 127 | 188 | 152 | 285 | 223 | 209 | 139 |

<!-- before:start -->

## Before any change

The page `current` is the page as it was before this work (commit 36eb664), not the page of today.

Measured from 2026-12-30 09:59 UTC with Chrome/159.0.8154.112. To measure and to write this section again:

```sh
cd bench
npm ci
node run.mjs --plan before
node report.mjs --section before
```

`run.mjs` never overwrites a data file: move the old one away first. After a stop, the same command goes on where it stopped. The robot may make at most 100 trials on each live site in total, counted in `data/live-ledger.json`. Used trials cannot be measured again: with the old data file moved away, the runs that have trials in the ledger are recorded as failed, without new trials. Commit the ledger together with the data file right after a run.

A run is a new Chrome with a new profile, one page load, 2 s of rest and then the trials. The robot starts a trial, waits for green, waits 200 ms plus a random 0 to 16.7 ms and presses. It starts and presses with the same input. The robot watches the screen pixel at x 240, y 400 and presses at x 1040, y 400, on every page. The runs of all pages take turns, in an order shuffled with seed 20261230. A run that stops early goes on in a new Chrome. Raw trials: `data/before.jsonl`.

All values are in ms. "Green" is the time the robot saw the green pixel and "send" the time it sent the press.

- **median**, **SD**: of the kept trials. **p95**: 95th percentile of the absolute value.
- **n**: kept trials. **dropped**: complete trials left out because the robot itself was over 0.2 ms late, at the colour change or at the press. **no value**: failed trials, and pages that do not give this value.
- **median of each run**: shows how stable the result is.
- **strict rule would drop**: complete trials with any pause of the robot over 0.2 ms, also where it does no harm. This rule is not used.

| page | input | runs | trials | failed | dropped | kept | strict rule would drop |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| current | click | 5 | 100 | 0 | 0 | 100 | 98 |
| current | Space | 5 | 100 | 0 | 0 | 100 | 97 |
| freescreentest | click | 5 | 50 | 0 | 0 | 50 | 49 |
| freescreentest | Space | 5 | 50 | 0 | 0 | 50 | 50 |
| humanbenchmark | click | 5 | 100 | 0 | 0 | 100 | 99 |

No trial and no run failed.

### Result error

The number the page shows minus (send - green). Above 0 the page shows too much time, below 0 too little.

Some trials end a session of the page, and then the page shows only the average (20 on humanbenchmark). The number of such a trial comes from the state of the page: it is the whole number that goes into the average.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| current | click | -12.59 | 0.74 | 13.65 | 100 | 0 | 0 | -12.51, -12.54, -13.04, -12.45, -12.20 |
| current | Space | -12.51 | 0.72 | 13.56 | 100 | 0 | 0 | -12.35, -12.47, -12.88, -12.76, -12.51 |
| freescreentest | click | 5.93 | 1.06 | 8.07 | 50 | 0 | 0 | 6.08, 5.45, 5.52, 6.29, 6.11 |
| freescreentest | Space | 6.15 | 1.13 | 8.62 | 50 | 0 | 0 | 6.19, 5.49, 5.81, 6.69, 6.49 |
| humanbenchmark | click | 8.63 | 1.75 | 11.47 | 100 | 0 | 0 | 8.69, 8.69, 8.03, 8.42, 9.17 |

### Exact result error

The same with the value the page has before rounding. Pages that only work with whole milliseconds have no such value.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| current | click | -12.56 | 0.67 | 13.51 | 100 | 0 | 0 | -12.41, -12.54, -12.98, -12.47, -12.23 |
| current | Space | -12.51 | 0.62 | 13.35 | 100 | 0 | 0 | -12.38, -12.30, -12.86, -12.62, -12.28 |
| freescreentest | click | 5.83 | 1.01 | 8.04 | 50 | 0 | 0 | 6.18, 5.40, 5.50, 6.30, 6.05 |
| freescreentest | Space | 6.12 | 1.05 | 8.41 | 50 | 0 | 0 | 5.96, 5.50, 6.01, 6.68, 6.42 |
| humanbenchmark | click | - | - | - | 0 | 0 | 100 | - |

In 300 of 300 trials with an exact value, that value rounds to the number the page shows.

### Onset error

The time the page takes as the start of green, minus green. Below 0 the page starts its clock too early.

Pages that take this time from `Date` (humanbenchmark) give whole milliseconds, always cut down. Their onset error reads 0.5 ms too early on average. The result error does not have this shift, because the press is cut down too.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| current | click | 12.26 | 0.61 | 12.99 | 100 | 0 | 0 | 12.09, 12.30, 12.63, 12.08, 12.04 |
| current | Space | 12.23 | 0.55 | 12.94 | 100 | 0 | 0 | 12.01, 12.16, 12.58, 12.14, 12.11 |
| freescreentest | click | -6.24 | 0.91 | 8.31 | 50 | 0 | 0 | -6.49, -5.79, -5.88, -6.61, -6.24 |
| freescreentest | Space | -6.39 | 1.07 | 8.78 | 50 | 0 | 0 | -6.40, -5.72, -6.44, -7.19, -6.66 |
| humanbenchmark | click | -7.25 | 1.49 | 10.06 | 100 | 0 | 0 | -7.32, -7.46, -6.89, -7.17, -7.89 |

### Draw latency

Green minus the moment the page had planned for green.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| current | click | 11.78 | 5.04 | 20.28 | 100 | 0 | 0 | 13.97, 9.53, 9.93, 14.41, 11.01 |
| current | Space | 13.76 | 4.77 | 20.75 | 100 | 0 | 0 | 17.05, 12.66, 11.43, 14.70, 12.51 |
| freescreentest | click | - | - | - | 0 | 0 | 50 | - |
| freescreentest | Space | - | - | - | 0 | 0 | 50 | - |
| humanbenchmark | click | - | - | - | 0 | 0 | 100 | - |

<!-- before:end -->

<!-- variants:start -->

## The three variants

Three ways to show green and to find out when it was shown, all built from commit 5141e25:

- **variant-a**: the page draws green in the DOM on the first animation frame at or after the planned moment. It takes the start of green from the Element Timing presentation time of an element that it adds in that same frame.
- **variant-b**: a worker draws green on a canvas. The start of green is estimated: the time of the frame plus a pipeline delay that was measured on the main thread.
- **variant-c**: the main thread draws green on a canvas right at the planned moment, from a timer. The start of green is the time of the draw plus the part of that delay that comes after the draw. The canvas is 2D; variant-c-webgl does the same with WebGL.

The page `current` is measured again as a control. Its numbers should be close to those in "Before any change".

To try the three variants by hand, run `PORT=3000 node server.mjs` in the root of the repository and open `http://localhost:3000/bench/variants/index.html?variant=a`, or `b` or `c`. For variant-c-webgl, add `&ctx=webgl` to `c`.

Measured from 2026-12-30 15:34 UTC with Chrome/159.0.8154.112. To measure and to write this section again:

```sh
cd bench
npm ci
node run.mjs --plan variants
node report.mjs --section variants
```

The robot, a run, the limits and the words in the tables are the same as in "Before any change". The robot watches the screen pixel at x 240, y 400 and presses at x 1040, y 400, on every page. The runs of all pages take turns, in an order shuffled with seed 20261230. Raw trials: `data/variants.jsonl`. All values are in ms.

**not recorded by the page**: trials that the page refused, because it could not tell when green was shown. The page says so and does not count the trial. These trials are not failures of the bench. In the tables below they are part of "no value".

| page | input | runs | trials | not recorded by the page | failed | dropped | kept | strict rule would drop |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| current | click | 5 | 50 | 0 | 0 | 1 | 49 | 48 |
| variant-a | click | 5 | 100 | 0 | 0 | 0 | 100 | 98 |
| variant-a | Space | 5 | 100 | 0 | 0 | 1 | 99 | 99 |
| variant-b | click | 5 | 100 | 0 | 0 | 0 | 100 | 100 |
| variant-b | Space | 5 | 100 | 0 | 0 | 0 | 100 | 98 |
| variant-c | click | 5 | 100 | 0 | 0 | 0 | 100 | 99 |
| variant-c | Space | 5 | 100 | 0 | 0 | 0 | 100 | 98 |
| variant-c-webgl | click | 5 | 50 | 0 | 0 | 1 | 49 | 50 |

No trial and no run failed.

The pages refused no trial.

### Result error

The number the page shows minus (send - green). Above 0 the page shows too much time, below 0 too little.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| current | click | -12.15 | 0.69 | 12.86 | 49 | 1 | 0 | -11.94, -12.17, -11.94, -12.05, -12.33 |
| variant-a | click | -0.81 | 0.49 | 1.47 | 100 | 0 | 0 | -0.81, -0.91, -0.78, -0.78, -0.81 |
| variant-a | Space | -0.71 | 0.42 | 1.38 | 99 | 1 | 0 | -0.73, -0.79, -0.45, -0.61, -0.80 |
| variant-b | click | -1.69 | 0.79 | 2.51 | 100 | 0 | 0 | -1.93, -1.81, -1.17, -1.77, -1.57 |
| variant-b | Space | -1.77 | 0.64 | 2.89 | 100 | 0 | 0 | -2.04, -2.01, -1.49, -1.63, -1.82 |
| variant-c | click | -1.31 | 1.57 | 2.13 | 100 | 0 | 0 | -1.18, -1.40, -1.28, -1.37, -1.22 |
| variant-c | Space | -1.43 | 1.86 | 2.28 | 100 | 0 | 0 | -1.39, -1.27, -1.48, -1.26, -1.53 |
| variant-c-webgl | click | 2.76 | 1.83 | 4.71 | 49 | 1 | 0 | 2.74, 2.93, 2.69, 2.50, 3.41 |

### Exact result error

The same with the value the page has before rounding. Pages that only work with whole milliseconds have no such value.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| current | click | -12.23 | 0.69 | 12.99 | 49 | 1 | 0 | -12.12, -12.32, -12.23, -12.16, -12.40 |
| variant-a | click | -0.83 | 0.38 | 1.25 | 100 | 0 | 0 | -0.78, -0.88, -0.73, -0.81, -0.87 |
| variant-a | Space | -0.70 | 0.33 | 1.23 | 99 | 1 | 0 | -0.83, -0.75, -0.58, -0.66, -0.75 |
| variant-b | click | -1.68 | 0.68 | 2.41 | 100 | 0 | 0 | -1.76, -1.99, -1.04, -1.69, -1.58 |
| variant-b | Space | -1.74 | 0.54 | 2.56 | 100 | 0 | 0 | -1.91, -1.93, -1.41, -1.69, -1.74 |
| variant-c | click | -1.32 | 1.56 | 1.93 | 100 | 0 | 0 | -1.20, -1.37, -1.25, -1.38, -1.34 |
| variant-c | Space | -1.41 | 1.84 | 2.08 | 100 | 0 | 0 | -1.44, -1.35, -1.51, -1.27, -1.48 |
| variant-c-webgl | click | 2.87 | 1.87 | 4.64 | 49 | 1 | 0 | 2.88, 3.10, 2.47, 2.50, 3.19 |

In 700 of 700 trials with an exact value, that value rounds to the number the page shows.

### Onset error

The time the page takes as the start of green, minus green. Below 0 the page starts its clock too early.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| current | click | 11.92 | 0.62 | 12.52 | 49 | 1 | 0 | 11.91, 11.91, 11.77, 12.03, 11.99 |
| variant-a | click | 0.49 | 0.11 | 0.62 | 100 | 0 | 0 | 0.53, 0.50, 0.45, 0.47, 0.52 |
| variant-a | Space | 0.48 | 0.10 | 0.66 | 99 | 1 | 0 | 0.51, 0.46, 0.46, 0.47, 0.53 |
| variant-b | click | 1.37 | 0.60 | 2.00 | 100 | 0 | 0 | 1.58, 1.64, 1.03, 1.30, 1.34 |
| variant-b | Space | 1.46 | 0.42 | 2.07 | 100 | 0 | 0 | 1.61, 1.72, 1.38, 1.38, 1.42 |
| variant-c | click | 1.23 | 1.53 | 1.58 | 100 | 0 | 0 | 1.23, 1.33, 1.18, 1.22, 1.20 |
| variant-c | Space | 1.27 | 1.84 | 1.62 | 100 | 0 | 0 | 1.25, 1.28, 1.26, 1.23, 1.42 |
| variant-c-webgl | click | -3.05 | 1.89 | 4.76 | 49 | 1 | 0 | -3.03, -3.10, -2.87, -2.62, -3.37 |

Where the pages took this time from:

- variant-a, click: 100 x presentation
- variant-a, Space: 100 x presentation
- variant-b, click: 100 x estimate
- variant-b, Space: 100 x estimate
- variant-c, click: 100 x draw+estimate, off by up to one refresh
- variant-c, Space: 100 x draw+estimate, off by up to one refresh
- variant-c-webgl, click: 50 x draw+estimate, off by up to one refresh

### Draw latency

Green minus the moment the page had planned for green.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| current | click | 13.63 | 5.22 | 20.67 | 49 | 1 | 0 | 7.06, 19.43, 8.04, 15.79, 13.80 |
| variant-a | click | 14.39 | 5.00 | 22.52 | 100 | 0 | 0 | 14.94, 16.05, 11.66, 12.95, 15.81 |
| variant-a | Space | 14.59 | 5.18 | 23.00 | 99 | 1 | 0 | 15.75, 12.82, 13.83, 14.76, 16.26 |
| variant-b | click | 10.66 | 4.62 | 18.48 | 100 | 0 | 0 | 12.25, 11.09, 8.31, 10.04, 13.89 |
| variant-b | Space | 11.98 | 4.99 | 18.98 | 100 | 0 | 0 | 8.36, 11.85, 11.25, 13.59, 10.55 |
| variant-c | click | 3.08 | 1.62 | 3.95 | 100 | 0 | 0 | 3.29, 2.90, 2.92, 2.98, 3.22 |
| variant-c | Space | 3.21 | 1.84 | 4.10 | 100 | 0 | 0 | 3.40, 3.17, 3.21, 3.16, 3.11 |
| variant-c-webgl | click | 7.48 | 1.84 | 9.28 | 49 | 1 | 0 | 7.62, 7.42, 7.20, 7.27, 7.92 |

<!-- variants:end -->

<!-- load:start -->

## With a busy main thread

The same three variants as in "The three variants", but now other work blocks the main thread of the page around the planned moment of green. The work takes 30 ms: it begins 15 ms before that moment and ends 15 ms after it. A page may then show green late, but the number it shows should still be right, or the page should not record the trial.

Measured from 2026-12-30 16:15 UTC with Chrome/159.0.8154.112. To measure and to write this section again:

```sh
cd bench
npm ci
node run.mjs --plan load
node report.mjs --section load
```

The robot, a run, the limits and the words in the tables are the same as in "Before any change". The robot watches the screen pixel at x 240, y 400 and presses at x 1040, y 400, on every page. The runs of all pages take turns, in an order shuffled with seed 20261230. Raw trials: `data/load.jsonl`. All values are in ms.

**not recorded by the page**: trials that the page refused, because it could not tell when green was shown. The page says so and does not count the trial. These trials are not failures of the bench. In the tables below they are part of "no value".

| page | input | runs | trials | not recorded by the page | failed | dropped | kept | strict rule would drop |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| variant-a, 30 ms load | click | 1 | 20 | 0 | 0 | 1 | 19 | 20 |
| variant-b, 30 ms load | click | 1 | 20 | 0 | 0 | 0 | 20 | 20 |
| variant-c, 30 ms load | click | 1 | 20 | 0 | 0 | 0 | 20 | 20 |

No trial and no run failed.

The pages refused no trial.

When the main thread was really busy, as seen by the page itself. The times are relative to the planned moment of green; below 0 is before it.

| page | trials | with load | begin, median | latest begin | end, median | earliest end |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| variant-a, 30 ms load | 20 | 20 | -15.29 | -14.73 | 15.00 | 15.00 |
| variant-b, 30 ms load | 20 | 20 | -15.15 | -14.80 | 15.00 | 15.00 |
| variant-c, 30 ms load | 20 | 20 | -15.04 | -14.30 | 15.00 | 15.00 |

### Result error

The number the page shows minus (send - green). Above 0 the page shows too much time, below 0 too little.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| variant-a, 30 ms load | click | -0.61 | 0.36 | 1.40 | 19 | 1 | 0 | -0.61 |
| variant-b, 30 ms load | click | -1.77 | 0.53 | 2.47 | 20 | 0 | 0 | -1.77 |
| variant-c, 30 ms load | click | -1.64 | 0.32 | 2.27 | 20 | 0 | 0 | -1.64 |

### Exact result error

The same with the value the page has before rounding. Pages that only work with whole milliseconds have no such value.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| variant-a, 30 ms load | click | -0.82 | 0.32 | 1.20 | 19 | 1 | 0 | -0.82 |
| variant-b, 30 ms load | click | -1.75 | 0.44 | 2.57 | 20 | 0 | 0 | -1.75 |
| variant-c, 30 ms load | click | -1.52 | 0.34 | 2.17 | 20 | 0 | 0 | -1.52 |

In 60 of 60 trials with an exact value, that value rounds to the number the page shows.

### Onset error

The time the page takes as the start of green, minus green. Below 0 the page starts its clock too early.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| variant-a, 30 ms load | click | 0.49 | 0.20 | 0.80 | 19 | 1 | 0 | 0.49 |
| variant-b, 30 ms load | click | 1.57 | 0.36 | 2.14 | 20 | 0 | 0 | 1.57 |
| variant-c, 30 ms load | click | 1.36 | 0.17 | 1.51 | 20 | 0 | 0 | 1.36 |

Where the pages took this time from:

- variant-a, 30 ms load, click: 20 x presentation
- variant-b, 30 ms load, click: 20 x estimate
- variant-c, 30 ms load, click: 20 x draw+estimate, off by up to one refresh

### Draw latency

Green minus the moment the page had planned for green.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| variant-a, 30 ms load | click | 20.76 | 1.19 | 22.72 | 19 | 1 | 0 | 20.76 |
| variant-b, 30 ms load | click | 14.20 | 5.73 | 18.85 | 20 | 0 | 0 | 14.20 |
| variant-c, 30 ms load | click | 17.08 | 0.18 | 17.41 | 20 | 0 | 0 | 17.08 |

<!-- load:end -->

<!-- lang:start -->

## Languages

The page keeps its state in a small machine that is written in Rust and
compiled to WebAssembly. The same machine was also written in Blood, in C, in
WebAssembly text and in JavaScript. The page used the Blood version before this
comparison. `check.mjs` gives all five the same inputs and stops at the first
output that differs.

For the times, Chrome calls `update` and then `on_action` 1,000,000 times in a
row, with a time that grows. `on_action` gets 1 (a press) in 250,000 of these rounds
and 0 in the others, always in the same pattern. Every state of the machine
occurs, and 125,000 rounds draw a new random delay, each with at least two
logarithms. A second loop has no presses, so it never draws a delay. Chrome was
started 5 times. After each start, and 10 runs to warm up, each version ran
each loop 20 times, in an order that was shuffled for every repeat.

```sh
cd bench
npm ci
node lang/check.mjs
node lang/time.mjs
node lang/report.mjs
```

These commands use the compiled files in `lang/` and the shipped `reaction.wasm`. To compile them again, first run
`npm ci` in the root of the repository, which installs esbuild. Then run
`node lang/build.mjs` in `bench/`. It needs clang, wasm-ld, wat2wasm and rustc with the
target `wasm32-unknown-unknown`. It does not compile the Blood version. For that,
run this in `bench/lang/blood/`:

```sh
blood build reaction --target=wasm32 --emit=cdylib --opt=z --lto=full -o ../blood.wasm
```

Blood, Rust and C were compiled for small size: Blood with `--opt=z --lto=full`,
Rust with `opt-level=z` and `lto=fat`, C with `-Oz`. The WebAssembly text was not
optimised. No file has a name or debug section. The size of the JavaScript
version is its size after esbuild has minified it.

Browser: Chrome/159.0.8154.112, 2026-12-30. A pair is one call of
`update` and one call of `on_action`. The last two rows call functions that only
store their argument, so they show the cost of the loop and the calls.

| version | tool | size (bytes) | 1,000,000 pairs, median (ms) | SD (ms) | one pair (ns) | one pair, no presses (ns) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Blood | blood 0.0.23 | 4956 | 19.00 | 4.07 | 19.00 | 11.99 |
| Rust (the shipped file) | rustc 1.100.1 (20ddd0171 2026-11-25) | 1005 | 10.47 | 2.57 | 10.47 | 5.62 |
| C | Ubuntu clang version 18.1.3 (1ubuntu1), Ubuntu LLD 18.1.3 | 1017 | 10.83 | 2.20 | 10.83 | 5.65 |
| WebAssembly text, by hand | wat2wasm 1.0.34 | 809 | 10.77 | 1.94 | 10.77 | 5.55 |
| JavaScript | esbuild 0.25.12 | 1020 | 19.70 | 2.41 | 19.70 | 4.19 |
| only the calls, WebAssembly | - | - | 1.35 | 0.31 | 1.35 | 1.30 |
| only the calls, JavaScript | - | - | 1.53 | 0.38 | 1.53 | 1.57 |

The average pair takes 10.5 to 19.7 ns with presses and 4.2 to 12.0 ns
without them, depending on the version. These are averages over the rounds of a
loop, so the order of the versions can change with the number of presses and new
delays. The median of one version moved by up to 2.1 ns from one
start of Chrome to another, so smaller differences do not count.

These are times after a warm-up. A real trial calls the machine only a few times,
so it was also timed cold: one trial in a new Chrome, 5 times for each version. The
press that starts the trial took 0.135 to 0.155 ms and the press that ends it
0.005 to 0.035 ms (medians of the versions; the clock has steps of 0.005 ms).
One refresh of a 60 Hz screen lasts 16.7 ms, about 110 times as long as the
slowest of these medians, so the language makes no difference that a reaction
time could show.

<!-- lang:end -->

The Rust version is shipped. Rust, C and the WebAssembly text are level with each
other and take about half the time of Blood and JavaScript when there are presses.

Builds for speed were timed as well, in a second run of the same test
(`data/lang-speed.json`): Rust with `opt-level=3`, C with `-O3` and Blood with
`--opt=3`. They were not faster than the small builds: 10.6, 10.9 and 20.0 ns for a
pair with presses. A Blood version that only touches the fields it needs took
16.0 ns. Blood 0.0.23 adds a guard to every exported function, and it cannot be
turned off. These four builds and the source of the lean Blood version, also built
with `--opt=3`, are not in the repository; only their times are.

<!-- page:start -->

## The finished page

The page of this repository as visitors get it, built from the files as they were at the time of the measurement. It is measured in the same way as the variants.

Measured from 2026-12-30 17:41 UTC with Chrome/159.0.8154.112. To measure and to write this section again:

```sh
cd bench
npm ci
node run.mjs --plan page
node report.mjs --section page
```

The robot, a run, the limits and the words in the tables are the same as in "Before any change". The robot watches the screen pixel at x 240, y 400 and presses at x 1040, y 400, on every page. The runs of all pages take turns, in an order shuffled with seed 20261230. Raw trials: `data/page.jsonl`. All values are in ms.

**not recorded by the page**: trials that the page refused, because it could not tell when green was shown. The page says so and does not count the trial. These trials are not failures of the bench. In the tables below they are part of "no value".

| page | input | runs | trials | not recorded by the page | failed | dropped | kept | strict rule would drop |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| page | click | 2 | 40 | 0 | 0 | 0 | 40 | 40 |
| page | Space | 2 | 40 | 0 | 0 | 0 | 40 | 39 |

No trial and no run failed.

The pages refused no trial.

### Result error

The number the page shows minus (send - green). Above 0 the page shows too much time, below 0 too little.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| page | click | -0.61 | 0.48 | 1.27 | 40 | 0 | 0 | -0.55, -0.67 |
| page | Space | -0.57 | 0.46 | 1.08 | 40 | 0 | 0 | -0.55, -0.71 |

### Exact result error

The same with the value the page has before rounding. Pages that only work with whole milliseconds have no such value.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| page | click | -0.66 | 0.40 | 1.09 | 40 | 0 | 0 | -0.70, -0.62 |
| page | Space | -0.55 | 0.34 | 1.00 | 40 | 0 | 0 | -0.53, -0.62 |

In 80 of 80 trials with an exact value, that value rounds to the number the page shows.

### Onset error

The time the page takes as the start of green, minus green. Below 0 the page starts its clock too early.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| page | click | 0.31 | 0.08 | 0.43 | 40 | 0 | 0 | 0.34, 0.30 |
| page | Space | 0.31 | 0.08 | 0.47 | 40 | 0 | 0 | 0.31, 0.31 |

Where the pages took this time from:

- page, click: 40 x presentation
- page, Space: 40 x presentation

### Draw latency

Green minus the moment the page had planned for green.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| page | click | 12.76 | 4.78 | 19.81 | 40 | 0 | 0 | 12.76, 13.12 |
| page | Space | 14.39 | 5.51 | 21.81 | 40 | 0 | 0 | 13.27, 15.34 |

<!-- page:end -->

<!-- real-60:start -->

## On a real screen at 60 Hz

Human Benchmark, FreeScreenTest and the finished page, measured on a desktop instead of the virtual screen: Chrome as a native Wayland window, fullscreen on a real monitor, composited by the GPU. Only the left mouse button is used, because Human Benchmark takes no key. The same monitor was set to 60, 240 and 540 Hz, one section for each.

The machine:

- CPU: AMD Ryzen 7 9850X3D
- GPU: NVIDIA GeForce RTX 5070 Ti, driver 620.85.02 with the open kernel modules
- Monitor: ASUS PG27AQWP-G on DisplayPort, 2560x1440, variable refresh rate off
- Linux 7.3.11, Hyprland 0.57.2 with Aquamarine 0.16.0, no tearing, no direct scanout

The robot is another program here, `robot-wl/`, written in Rust. It asks the compositor for a copy of one pixel (wlr-screencopy) with a request that is only answered when the screen is drawn anyway. So the robot does not make the compositor draw. Green is the time that the compositor puts on the first green copy: the moment right after it handed that frame to the graphics driver. The robot presses through a virtual pointer (zwlr_virtual_pointer_v1).

Two things to know before reading the numbers:

- **Green is the handover, not the light.** The driver shows a frame at the next refresh after the handover, so green lights up between 0 and one refresh later (16.7 ms at 60 Hz, 4.2 ms at 240 Hz, 1.9 ms at 540 Hz). "From the handover to the refresh" estimates this wait for every trial, and "Result error at the refresh" adds it to the result error. The time that the panel needs after the refresh is in no number here.
- **The presentation time of Chrome is the handover too.** This driver reports a frame as shown when the display hardware has accepted it, mostly a fraction of a millisecond after the handover, and not at the refresh (`nvidia_drm` runs without vblank notification, its default). The finished page takes its onset from that time. So on this machine the page does not see the wait for the refresh: its result error is near 0 against the handover, and against the refresh it is that wait. With a driver that reports the time of the refresh, the page would contain the wait. That was not measured.

A robot that copies every refresh is easier to build, but it changes the result: the compositor then draws all the time, and the frames of Chrome reach the screen about two refreshes later. At 60 Hz the presentation time of the finished page then came 33 ms after its drawing frame, not 9 ms.

Two checks at 60 Hz:

- **The robot and the delay of Chrome.** The finished page records the time of the frame in which it draws green and the presentation time of that frame. After the measurement, runs of 10 trials with the robot took turns with runs without it, where the page is clicked through the DevTools protocol (`BENCH_BACKEND=wayland node control-real.mjs --runs 1`). The medians of the delay between the two times were 8.73, 9.34, 9.03 ms without the robot and 8.99, 8.91, 9.26 ms with it. In the measurement itself the median was 9.14 ms.
- **The press.** Before the measurement the robot pressed 50 times on a surface of its own. The event arrived 0.18 ms after the send in the median and 0.24 ms at most.

Measured from 2026-12-31 08:22 UTC with Chrome/161.0.8219.4. To measure and to write this section again:

```sh
cd bench
npm ci
node run.mjs --backend wayland --plan real --out real-60
node report.mjs --section real-60
```

Set the monitor to 60 Hz and to scale 1 first: at a fractional scale Hyprland 0.57.2 opens a new capture session for every request. A run is a new Chrome with a new profile, one page load, 2 s of rest and then the trials. The robot starts a trial with a click, waits for green, waits 200 ms plus a random 0 to 16.7 ms and clicks. On Human Benchmark it declines the cookie dialog first. The robot watches the screen pixel at x 648, y 653 and presses at x 656, y 653 or watches the screen pixel at x 636, y 318 and presses at x 644, y 318 or watches the screen pixel at x 1061, y 260 and presses at x 1069, y 260. A trial is dropped when the request of the robot was not yet waiting at the frame before green, because the robot may then have missed a frame, when a later copy of the pixel is not green, or when the press left over 0.2 ms late. The strict rule is the same rule here. The live sites have a limit of 100 trials each for one data file, counted in `data/live-ledger-real-60.json`. The runs of all pages take turns, in an order shuffled with seed 20261230. A run that was stopped is measured again from its start, and its trials from before the stop count as failed. Raw trials: `data/real-60.jsonl`. All values are in ms, and the words in the tables are the same as in "Before any change".

**not recorded by the page**: trials that the page refused, because it could not tell when green was shown. The page says so and does not count the trial. These trials are not failures of the bench. In the tables below they are part of "no value".

| page | input | runs | trials | not recorded by the page | failed | dropped | kept | strict rule would drop |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 5 | 100 | 0 | 0 | 0 | 100 | 0 |
| humanbenchmark | click | 5 | 100 | 0 | 1 | 0 | 99 | 0 |
| page | click | 5 | 100 | 0 | 0 | 0 | 100 | 0 |

Failed trials and runs:

- 1 x humanbenchmark, click, trial: robot: unexpected_colour
- 1 x run humanbenchmark/click/5: the press point is not on the stage but on DIV

The pages refused no trial.

### Result error

The number the page shows minus (send - green). Above 0 the page shows too much time, below 0 too little.

Some trials end a session of the page, and then the page shows only the average (19 on humanbenchmark). The number of such a trial comes from the state of the page: it is the whole number that goes into the average.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 9.61 | 0.99 | 11.45 | 100 | 0 | 0 | 9.87, 9.65, 9.19, 9.50, 9.81 |
| humanbenchmark | click | 11.11 | 1.51 | 12.71 | 99 | 0 | 1 | 11.27, 11.07, 11.12, 11.31, 10.44 |
| page | click | -0.01 | 0.31 | 0.56 | 100 | 0 | 0 | 0.11, -0.09, -0.04, -0.02, -0.00 |

### Exact result error

The same with the value the page has before rounding. Pages that only work with whole milliseconds have no such value.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 9.55 | 0.94 | 11.27 | 100 | 0 | 0 | 9.60, 9.72, 9.18, 9.45, 9.70 |
| humanbenchmark | click | - | - | - | 0 | 0 | 100 | - |
| page | click | 0.08 | 0.06 | 0.19 | 100 | 0 | 0 | 0.08, 0.07, 0.07, 0.08, 0.08 |

In 200 of 200 trials with an exact value, that value rounds to the number the page shows.

### Onset error

The time the page takes as the start of green, minus green. Below 0 the page starts its clock too early.

Pages that take this time from `Date` (humanbenchmark) give whole milliseconds, always cut down. Their onset error reads 0.5 ms too early on average. The result error does not have this shift, because the press is cut down too.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | -9.28 | 0.93 | 11.10 | 100 | 0 | 0 | -9.31, -9.37, -8.94, -9.12, -9.40 |
| humanbenchmark | click | -10.65 | 1.49 | 12.11 | 99 | 0 | 1 | -10.70, -10.58, -10.84, -10.87, -10.15 |
| page | click | 0.18 | 0.03 | 0.22 | 100 | 0 | 0 | 0.18, 0.17, 0.18, 0.18, 0.18 |

Where the pages took this time from:

- page, click: 100 x presentation

### Draw latency

Green minus the moment the page had planned for green.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | - | - | - | 0 | 0 | 100 | - |
| humanbenchmark | click | - | - | - | 0 | 0 | 100 | - |
| page | click | 17.32 | 4.83 | 25.24 | 100 | 0 | 0 | 20.66, 18.33, 14.13, 16.17, 15.97 |

### From the handover to the refresh

The time from green, the handover of the frame, to the next refresh of the screen. No result above contains it. After each trial the robot shows a few frames of its own back to back, and the driver reports those at the refresh. The refresh times of a trial are taken from them: the reports come up to about 1 ms late, so the earliest one counts. This makes the estimate good to about 0.5 ms. A frame that is handed over less than about 1 ms before a refresh can miss it, and then the real wait is one refresh longer than the estimate. A trial has no value when the robot got fewer than 4 such reports.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 6.51 | 4.16 | 15.73 | 100 | 0 | 0 | 6.49, 6.18, 6.46, 6.60, 7.62 |
| humanbenchmark | click | 10.02 | 4.39 | 15.70 | 98 | 0 | 2 | 9.73, 10.05, 9.42, 11.92, 7.26 |
| page | click | 6.85 | 1.14 | 7.93 | 99 | 0 | 1 | 6.63, 7.07, 6.90, 7.07, 6.93 |

### Result error at the refresh

The result error plus that wait, trial by trial: the number the page shows minus the time from the refresh that first shows green to the send. This is the error against the screen, without the time the panel needs. The chart in the README shows these values.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 16.47 | 4.42 | 25.85 | 100 | 0 | 0 | 15.55, 16.67, 16.31, 16.42, 17.23 |
| humanbenchmark | click | 20.37 | 5.04 | 27.18 | 98 | 0 | 2 | 20.17, 21.09, 20.43, 24.01, 17.73 |
| page | click | 6.83 | 1.22 | 8.21 | 99 | 0 | 1 | 6.72, 6.80, 6.83, 7.03, 6.94 |

<!-- real-60:end -->

<!-- real-240:start -->

## On a real screen at 240 Hz

The same measurement as in "On a real screen at 60 Hz", with the monitor at 240 Hz. The machine, the robot and what green means are described there.

Two checks at 240 Hz:

- **The robot and the delay of Chrome.** The finished page records the time of the frame in which it draws green and the presentation time of that frame. After the measurement, runs of 10 trials with the robot took turns with runs without it, where the page is clicked through the DevTools protocol (`BENCH_BACKEND=wayland node control-real.mjs --runs 1`). The medians of the delay between the two times were 4.78, 3.78, 3.91 ms without the robot and 6.27, 5.54, 6.31 ms with it. In the measurement itself the median was 8.27 ms. At this refresh rate the delay comes in steps of one refresh, about 2.6, 6.3 and 10 ms, and the share of each step changes from run to run. The robot may shift that share: its runs were about 2 ms slower here. The result errors of Human Benchmark and FreeScreenTest contain this delay, so they may be that much too high. The result error of the finished page does not contain it.
- **The press.** Before the measurement the robot pressed 50 times on a surface of its own. The event arrived 0.17 ms after the send in the median and 0.21 ms at most.

Measured from 2026-12-31 08:01 UTC with Chrome/161.0.8219.4. To measure and to write this section again:

```sh
cd bench
npm ci
node run.mjs --backend wayland --plan real --out real-240
node report.mjs --section real-240
```

Set the monitor to 240 Hz and to scale 1 first: at a fractional scale Hyprland 0.57.2 opens a new capture session for every request. A run is a new Chrome with a new profile, one page load, 2 s of rest and then the trials. The robot starts a trial with a click, waits for green, waits 200 ms plus a random 0 to 16.7 ms and clicks. On Human Benchmark it declines the cookie dialog first. The robot watches the screen pixel at x 648, y 653 and presses at x 656, y 653 or watches the screen pixel at x 636, y 318 and presses at x 644, y 318 or watches the screen pixel at x 1061, y 260 and presses at x 1069, y 260. A trial is dropped when the request of the robot was not yet waiting at the frame before green, because the robot may then have missed a frame, when a later copy of the pixel is not green, or when the press left over 0.2 ms late. The strict rule is the same rule here. The live sites have a limit of 100 trials each for one data file, counted in `data/live-ledger-real-240.json`. The runs of all pages take turns, in an order shuffled with seed 20261230. A run that was stopped is measured again from its start, and its trials from before the stop count as failed. Raw trials: `data/real-240.jsonl`. All values are in ms, and the words in the tables are the same as in "Before any change".

**not recorded by the page**: trials that the page refused, because it could not tell when green was shown. The page says so and does not count the trial. These trials are not failures of the bench. In the tables below they are part of "no value".

| page | input | runs | trials | not recorded by the page | failed | dropped | kept | strict rule would drop |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 5 | 100 | 0 | 0 | 0 | 100 | 0 |
| humanbenchmark | click | 5 | 100 | 0 | 0 | 0 | 100 | 0 |
| page | click | 5 | 100 | 0 | 0 | 0 | 100 | 0 |

No trial and no run failed.

The pages refused no trial.

### Result error

The number the page shows minus (send - green). Above 0 the page shows too much time, below 0 too little.

Some trials end a session of the page, and then the page shows only the average (20 on humanbenchmark). The number of such a trial comes from the state of the page: it is the whole number that goes into the average.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 8.08 | 2.20 | 10.53 | 100 | 0 | 0 | 8.61, 7.98, 8.29, 7.58, 6.08 |
| humanbenchmark | click | 9.52 | 2.70 | 11.50 | 100 | 0 | 0 | 9.92, 8.55, 8.56, 9.00, 9.82 |
| page | click | -0.04 | 0.37 | 0.69 | 100 | 0 | 0 | -0.00, -0.09, -0.04, -0.09, 0.02 |

### Exact result error

The same with the value the page has before rounding. Pages that only work with whole milliseconds have no such value.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 8.10 | 2.20 | 10.43 | 100 | 0 | 0 | 8.68, 8.17, 8.24, 7.63, 6.16 |
| humanbenchmark | click | - | - | - | 0 | 0 | 100 | - |
| page | click | 0.10 | 0.24 | 0.65 | 100 | 0 | 0 | 0.06, 0.15, 0.06, 0.08, 0.18 |

In 200 of 200 trials with an exact value, that value rounds to the number the page shows.

### Onset error

The time the page takes as the start of green, minus green. Below 0 the page starts its clock too early.

Pages that take this time from `Date` (humanbenchmark) give whole milliseconds, always cut down. Their onset error reads 0.5 ms too early on average. The result error does not have this shift, because the press is cut down too.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | -7.92 | 2.20 | 10.14 | 100 | 0 | 0 | -8.44, -7.88, -8.01, -7.33, -6.01 |
| humanbenchmark | click | -9.26 | 2.63 | 11.02 | 100 | 0 | 0 | -9.59, -8.05, -8.40, -8.45, -9.06 |
| page | click | 0.18 | 0.23 | 0.86 | 100 | 0 | 0 | 0.21, 0.17, 0.19, 0.18, 0.11 |

Where the pages took this time from:

- page, click: 100 x presentation

### Draw latency

Green minus the moment the page had planned for green.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | - | - | - | 0 | 0 | 100 | - |
| humanbenchmark | click | - | - | - | 0 | 0 | 100 | - |
| page | click | 15.23 | 5.38 | 23.92 | 100 | 0 | 0 | 16.34, 15.08, 14.30, 16.87, 12.39 |

### From the handover to the refresh

The time from green, the handover of the frame, to the next refresh of the screen. No result above contains it. After each trial the robot shows a few frames of its own back to back, and the driver reports those at the refresh. The refresh times of a trial are taken from them: the reports come up to about 1 ms late, so the earliest one counts. This makes the estimate good to about 0.5 ms. A frame that is handed over less than about 1 ms before a refresh can miss it, and then the real wait is one refresh longer than the estimate. A trial has no value when the robot got fewer than 4 such reports.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 2.10 | 1.28 | 3.92 | 100 | 0 | 0 | 2.71, 2.07, 1.63, 2.86, 1.66 |
| humanbenchmark | click | 1.86 | 1.20 | 3.90 | 93 | 0 | 7 | 1.85, 2.07, 1.50, 2.18, 1.76 |
| page | click | 2.47 | 1.13 | 4.08 | 99 | 0 | 1 | 2.35, 3.33, 2.44, 2.78, 1.89 |

### Result error at the refresh

The result error plus that wait, trial by trial: the number the page shows minus the time from the refresh that first shows green to the send. This is the error against the screen, without the time the panel needs. The chart in the README shows these values.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 10.29 | 2.66 | 13.05 | 100 | 0 | 0 | 10.95, 10.68, 9.85, 8.80, 8.40 |
| humanbenchmark | click | 11.46 | 2.91 | 14.65 | 93 | 0 | 7 | 11.47, 11.88, 10.14, 11.12, 11.59 |
| page | click | 2.51 | 1.24 | 3.98 | 99 | 0 | 1 | 2.36, 3.29, 2.27, 2.63, 1.94 |

<!-- real-240:end -->

<!-- real-540:start -->

## On a real screen at 540 Hz

The same measurement as in "On a real screen at 60 Hz", with the monitor at 540 Hz. The machine, the robot and what green means are described there.

Two checks at 540 Hz:

- **The robot and the delay of Chrome.** The finished page records the time of the frame in which it draws green and the presentation time of that frame. After the measurement, runs of 10 trials with the robot took turns with runs without it, where the page is clicked through the DevTools protocol (`BENCH_BACKEND=wayland node control-real.mjs --runs 1`). The medians of the delay between the two times were 11.03, 10.67, 11.44 ms without the robot and 11.23, 11.54, 11.32 ms with it. In the measurement itself the median was 8.88 ms. The delay also changes between sessions: this measurement was 2 ms faster than both kinds of runs. The result errors of Human Benchmark and FreeScreenTest contain this delay and change with it.
- **The press.** Before the measurement the robot pressed 50 times on a surface of its own. The event arrived 0.06 ms after the send in the median and 0.12 ms at most.

Measured from 2026-12-30 21:58 UTC with Chrome/161.0.8219.4. To measure and to write this section again:

```sh
cd bench
npm ci
node run.mjs --backend wayland --plan real --out real-540
node report.mjs --section real-540
```

Set the monitor to 540 Hz and to scale 1 first: at a fractional scale Hyprland 0.57.2 opens a new capture session for every request. A run is a new Chrome with a new profile, one page load, 2 s of rest and then the trials. The robot starts a trial with a click, waits for green, waits 200 ms plus a random 0 to 16.7 ms and clicks. On Human Benchmark it declines the cookie dialog first. The robot watches the screen pixel at x 648, y 653 and presses at x 656, y 653 or watches the screen pixel at x 636, y 318 and presses at x 644, y 318 or watches the screen pixel at x 1061, y 260 and presses at x 1069, y 260. A trial is dropped when the request of the robot was not yet waiting at the frame before green, because the robot may then have missed a frame, when a later copy of the pixel is not green, or when the press left over 0.2 ms late. The strict rule is the same rule here. The live sites have a limit of 100 trials each for one data file, counted in `data/live-ledger-real-540.json`. The runs of all pages take turns, in an order shuffled with seed 20261230. A run that was stopped is measured again from its start, and its trials from before the stop count as failed. Raw trials: `data/real-540.jsonl`. All values are in ms, and the words in the tables are the same as in "Before any change".

**not recorded by the page**: trials that the page refused, because it could not tell when green was shown. The page says so and does not count the trial. These trials are not failures of the bench. In the tables below they are part of "no value".

| page | input | runs | trials | not recorded by the page | failed | dropped | kept | strict rule would drop |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 5 | 100 | 0 | 0 | 0 | 100 | 0 |
| humanbenchmark | click | 5 | 100 | 0 | 0 | 1 | 99 | 1 |
| page | click | 5 | 106 | 0 | 6 | 0 | 100 | 0 |

Failed trials and runs:

- 6 x page, click, trial: session not finished

The pages refused no trial.

### Result error

The number the page shows minus (send - green). Above 0 the page shows too much time, below 0 too little.

Some trials end a session of the page, and then the page shows only the average (20 on humanbenchmark). The number of such a trial comes from the state of the page: it is the whole number that goes into the average.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 8.16 | 0.95 | 10.03 | 100 | 0 | 0 | 8.21, 8.15, 8.03, 8.12, 8.15 |
| humanbenchmark | click | 9.99 | 1.30 | 11.70 | 99 | 1 | 0 | 10.35, 9.70, 9.82, 10.09, 9.92 |
| page | click | -0.40 | 0.48 | 1.20 | 100 | 0 | 6 | -0.56, -0.37, -0.42, -0.23, -0.39 |

### Exact result error

The same with the value the page has before rounding. Pages that only work with whole milliseconds have no such value.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 8.14 | 0.95 | 9.69 | 100 | 0 | 0 | 8.18, 8.15, 7.85, 8.01, 8.16 |
| humanbenchmark | click | - | - | - | 0 | 0 | 100 | - |
| page | click | -0.23 | 0.42 | 0.97 | 100 | 0 | 6 | -0.63, -0.23, -0.22, -0.10, -0.34 |

In 200 of 200 trials with an exact value, that value rounds to the number the page shows.

### Onset error

The time the page takes as the start of green, minus green. Below 0 the page starts its clock too early.

Pages that take this time from `Date` (humanbenchmark) give whole milliseconds, always cut down. Their onset error reads 0.5 ms too early on average. The result error does not have this shift, because the press is cut down too.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | -8.03 | 0.94 | 9.58 | 100 | 0 | 0 | -8.03, -8.04, -7.73, -7.98, -8.04 |
| humanbenchmark | click | -9.72 | 1.22 | 11.09 | 99 | 1 | 0 | -9.99, -9.51, -9.52, -9.85, -9.93 |
| page | click | 0.42 | 0.42 | 1.15 | 100 | 0 | 6 | 0.84, 0.42, 0.40, 0.28, 0.49 |

Where the pages took this time from:

- page, click: 100 x presentation

### Draw latency

Green minus the moment the page had planned for green.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | - | - | - | 0 | 0 | 100 | - |
| humanbenchmark | click | - | - | - | 0 | 0 | 100 | - |
| page | click | 12.14 | 2.46 | 16.09 | 100 | 0 | 6 | 12.90, 12.01, 12.09, 12.73, 11.83 |

### From the handover to the refresh

The time from green, the handover of the frame, to the next refresh of the screen. No result above contains it. After each trial the robot shows a few frames of its own back to back, and the driver reports those at the refresh. The refresh times of a trial are taken from them: the reports come up to about 1 ms late, so the earliest one counts. This makes the estimate good to about 0.5 ms. A frame that is handed over less than about 1 ms before a refresh can miss it, and then the real wait is one refresh longer than the estimate. A trial has no value when the robot got fewer than 4 such reports.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 0.75 | 0.50 | 1.75 | 99 | 0 | 1 | 0.86, 0.62, 0.76, 0.65, 0.80 |
| humanbenchmark | click | 0.84 | 0.45 | 1.64 | 98 | 1 | 1 | 0.66, 0.85, 0.64, 0.93, 0.86 |
| page | click | 0.76 | 0.45 | 1.74 | 99 | 0 | 7 | 0.70, 0.73, 0.74, 1.04, 0.76 |

### Result error at the refresh

The result error plus that wait, trial by trial: the number the page shows minus the time from the refresh that first shows green to the send. This is the error against the screen, without the time the panel needs. The chart in the README shows these values.

| page | input | median | SD | p95 | n | dropped | no value | median of each run |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| freescreentest | click | 9.06 | 1.04 | 10.98 | 99 | 0 | 1 | 9.19, 8.92, 8.90, 9.00, 8.98 |
| humanbenchmark | click | 10.83 | 1.30 | 12.20 | 98 | 1 | 1 | 11.03, 10.71, 10.54, 11.18, 10.62 |
| page | click | 0.42 | 0.78 | 1.57 | 99 | 0 | 7 | 0.10, 0.36, 0.26, 0.99, 0.18 |

<!-- real-540:end -->
