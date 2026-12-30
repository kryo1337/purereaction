# pureReaction

Minimal web-based tool for measuring reaction time - [Blood](https://blood-lang.org)/WebAssembly game core, vanilla JS, stimulus rendered off the main thread for honest, jank-free measurements. Wait times are randomized (1.5-4 s).

**Live: [purereaction.kryo.dev](https://purereaction.kryo.dev)**

![](.github/purereaction.png)

## How to use

- **click / space** - start and react when the screen turns green
- **r** - reset the session
- **trials per session** - input below the canvas; stats and personal bests show up after the last trial

## How it measures

The press time is the time stamp the browser puts on the click or key event, not the moment the page gets around to handling it. The start of green also comes from the browser: Chromium reports when the frame with the green stage was presented (Element Timing), and the result is the difference between the two. Other browsers do not report this, so there the page takes the time of the animation frame that drew green plus one screen refresh.

No web page can see what happens outside the browser: how long the monitor needs to show a frame, and how long the mouse or keyboard needs to pass on a press. Both delays are part of the number.
