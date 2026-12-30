import { launchBrowser } from "./browser.mjs";
import { startDisplay } from "./display.mjs";
import { startRobot } from "./robot.mjs";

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
    return await run(own);
  } finally {
    await close();
    for (const name in handlers) process.off(name, handlers[name]);
  }
}

export function withBench(seed, run) {
  return withCleanup(async (own) => {
    const display = await startDisplay(own);
    const robot = await startRobot(display, seed, own);
    const chrome = await launchBrowser(display, own);
    return await run({ display, robot, chrome });
  });
}

export async function focusPage(robot, page) {
  const focus = await robot.focus();
  if (focus.status !== "ok") throw new Error("the X focus was not set");
  await page.bringToFront();
  await page.waitForFunction(() => document.hasFocus(), null, {
    timeout: 5000,
  });
}

export function viewportOnScreen(page) {
  return page.evaluate(() => ({
    x: screenX + (outerWidth - innerWidth) / 2,
    y: screenY + outerHeight - innerHeight,
    width: innerWidth,
    height: innerHeight,
  }));
}
