# pureReaction

Minimal web-based tool for measuring reaction time - Rust/WebAssembly game core, vanilla JS, start of green taken from the time the browser presented the frame. Wait times are randomized (1.5-4 s).

**Live: [purereaction.kryo.dev](https://purereaction.kryo.dev)**

![](.github/purereaction.png)

## How to use

- **click / space** - start and react when the screen turns green
- **r** - reset the session
- **f** - turn fullscreen on or off
- **trials per session** - input below the stage; stats and personal bests show up after the last trial

## How it measures

The press time is the time stamp the browser puts on the click or key event, not the moment the page gets around to handling it. The start of green also comes from the browser: Chromium reports when the frame with the green stage was presented (Element Timing), and the result is the difference between the two. Other browsers do not report this, so there the page takes the time of the animation frame that drew green plus one screen refresh.

No web page can see what happens outside the browser: how long the monitor needs to show a frame, and how long the mouse or keyboard needs to pass on a press. Both delays are part of the number.

## How it compares

![](.github/result-error.png)

A robot watched one pixel of the screen and clicked a fixed time after it turned green, so the real reaction time of every click was known. The chart shows what each page reported minus that real time, on one 2560x1440 monitor set to 60, 240 and 540 Hz. The real time starts at the screen refresh that first shows green. On the machine of this measurement the browser reports a frame when it goes to the graphics card and not at that refresh, so pureReaction is off by the wait for the refresh. The other two start their clock when they draw the frame, several milliseconds before it gets to the screen. Measured in Chrome on Linux; the machine, the method and the raw data are in [`bench/`](bench/RESULTS.md).
