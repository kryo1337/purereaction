import { isWayland, isWindows } from "./backend.mjs";
import { chromeFlags, launchBrowser } from "./browser.mjs";
import { startDisplay } from "./display.mjs";
import { startRobot } from "./robot.mjs";
import {
  chromeFlags as waylandChromeFlags,
  launchBrowser as launchWaylandBrowser,
} from "./wayland/browser.mjs";
import { targetOutput } from "./wayland/display.mjs";
import { findPoints, viewportOnOutput } from "./wayland/geometry.mjs";
import { startRobot as startWaylandRobot } from "./wayland/robot.mjs";
import { checkWindow, guard } from "./wayland/window.mjs";
import {
  checkPageWindow,
  chromeFlags as windowsChromeFlags,
  viewportOnDisplay,
  withWindowsBench,
} from "./windows/bench.mjs";

export async function withCleanup(run) {
  const closers = [];
  const own = (closer) => closers.push(closer);
  const closeAll = async () => {
    const errors = [];
    while (closers.length) {
      try {
        await closers.pop()();
      } catch (err) {
        errors.push(err);
      }
    }
    if (errors.length) throw new AggregateError(errors, "cleanup failed");
  };
  let closing;
  const close = () => (closing ??= closeAll());
  const stop = async (exitCode) => {
    await close().catch(console.error);
    process.exit(exitCode);
  };
  const handlers = {
    SIGHUP: () => stop(129),
    SIGINT: () => stop(130),
    SIGTERM: () => stop(143),
    uncaughtException: (err) => {
      if (!closing) console.error(err);
      stop(1);
    },
  };
  for (const name in handlers) process.on(name, handlers[name]);
  try {
    const result = await run(own).catch(async (err) => {
      await close().catch(console.error);
      throw err;
    });
    await close();
    return result;
  } finally {
    for (const name in handlers) process.off(name, handlers[name]);
  }
}

export function usedChromeFlags() {
  if (isWindows()) return windowsChromeFlags;
  return isWayland() ? waylandChromeFlags : chromeFlags;
}

export function withBench(seed, run) {
  if (isWayland()) return withWaylandBench(seed, run);
  if (isWindows()) return withWindowsBench(seed, run, withCleanup, findPoints);
  return withCleanup(async (own) => {
    const display = await startDisplay(own);
    const robot = await startRobot(display, seed, own);
    const chrome = await launchBrowser(display, own);
    return await run({ display, robot, chrome });
  });
}

function withWaylandBench(seed, run) {
  return withCleanup(async (own) => {
    const display = await targetOutput();
    const chrome = await launchWaylandBrowser(display, own);
    const robot = await startWaylandRobot(display, seed, own);
    return await run({ display, robot, chrome, guard, findPoints });
  });
}

async function focusXWindow(robot) {
  const focus = await robot.focus();
  if (focus.status !== "ok") throw new Error("the X focus was not set");
}

export async function focusPage(robot, page) {
  if (isWindows()) return checkPageWindow(page);
  await (isWayland() ? checkWindow() : focusXWindow(robot));
  await page.bringToFront();
  await page.waitForFunction(() => document.hasFocus(), null, {
    timeout: 5000,
  });
}

export function viewportOnScreen(page) {
  if (isWayland()) return viewportOnOutput(page);
  if (isWindows()) return viewportOnDisplay(page);
  return page.evaluate(() => ({
    x: screenX + (outerWidth - innerWidth) / 2,
    y: screenY + outerHeight - innerHeight,
    width: innerWidth,
    height: innerHeight,
  }));
}
