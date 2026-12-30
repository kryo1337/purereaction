# Bench results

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
