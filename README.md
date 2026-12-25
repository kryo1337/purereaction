# pureReaction

Minimal web-based tool for measuring reaction time - [Blood](https://blood-lang.org)/WebAssembly game core, vanilla JS, stimulus rendered off the main thread for honest, jank-free measurements. Wait times are randomized (1.5-4 s).

**Live: [purereaction.kryo.dev](https://purereaction.kryo.dev)**

![](.github/purereaction.png)

## How to use

- **click / space** - start and react when the screen turns green
- **r** - reset the session
- **trials per session** - input below the canvas; stats and personal bests show up after the last trial

## Build

`reaction.wasm` is committed. After a change to `src/reaction.blood`, rebuild it with Blood 0.0.23, clang and wasm-ld:

```bash
blood build reaction --emit cdylib --target wasm32-unknown-unknown --opt z --lto full -o reaction.wasm
```

`npm run build` writes `dist/index.html`, `scripts/check.sh` builds and runs the tests. The browser tests start `/usr/bin/google-chrome`; set `CHROME` to use another Chromium binary.
