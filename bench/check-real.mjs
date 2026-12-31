import { setTimeout as sleep } from "node:timers/promises";
import { isWayland } from "./lib/backend.mjs";
import { focusPage, viewportOnScreen, withCleanup } from "./lib/bench.mjs";
import { startServer } from "./lib/server.mjs";
import { launchBrowser } from "./lib/wayland/browser.mjs";
import { targetOutput } from "./lib/wayland/display.mjs";
import { findPoints } from "./lib/wayland/geometry.mjs";
import { query } from "./lib/wayland/hyprland.mjs";
import { findBlockingLayers, guard } from "./lib/wayland/window.mjs";

if (!isWayland()) throw new Error("run this with BENCH_BACKEND=wayland");

const frameCountMs = 2000;

const outcome = (check) => check().then(() => "ok", ({ message }) => message);

const measureFrameRate = (page) =>
  page.evaluate(
    (durationMs) =>
      new Promise((resolve) => {
        setTimeout(() => resolve(null), durationMs * 3);
        let start;
        let frames = 0;
        const count = (now) => {
          start ??= now;
          if (now - start >= durationMs) {
            resolve((frames * 1000) / (now - start));
            return;
          }
          frames++;
          requestAnimationFrame(count);
        };
        requestAnimationFrame(count);
      }),
    frameCountMs,
  );

async function readActiveWindow() {
  const active = await query("activewindow");
  const { at, size, monitor, fullscreen, fullscreenClient, xwayland } = active;
  return {
    class: active.class,
    at,
    size,
    monitor,
    fullscreen,
    fullscreenClient,
    xwayland,
  };
}

const report = await withCleanup(async (own) => {
  const server = await startServer(new URL("./pages/", import.meta.url));
  own(() => server.close());
  const output = await targetOutput();
  const { page, product } = await launchBrowser(output, own);
  await page.goto(`${server.origin}/calibrate.html`);
  const focus = await outcome(() => focusPage(null, page));
  await sleep(2000);
  const geometry = await outcome(() => viewportOnScreen(page));
  const points = await findPoints(page, "#stage");
  const pageState = await page.evaluate(() => ({
    viewport: { width: innerWidth, height: innerHeight },
    devicePixelRatio,
    crossOriginIsolated,
  }));
  return {
    checks: { focus, geometry, guard: await outcome(() => guard(points)) },
    output,
    ...pageState,
    points,
    frameRate: await measureFrameRate(page),
    activeWindow: await readActiveWindow(),
    blockingLayers: await findBlockingLayers(points),
    chrome: product,
  };
});
console.log(JSON.stringify(report, null, 2));
const passed = Object.values(report.checks).every((result) => result === "ok");
process.exitCode = passed ? 0 : 1;
