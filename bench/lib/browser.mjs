import { mkdtempSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright-core";
import {
  browserCpus,
  hasExited,
  signalGroup,
  spawnPinned,
  stopGroup,
  waitForExit,
  waitUntil,
} from "./process.mjs";
import { screen } from "./display.mjs";

const chromePath = "/usr/bin/google-chrome";
const profileParent = process.platform === "win32" ? tmpdir() : "/dev/shm";
const closeTimeoutMs = 3000;
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;

export const neutralFlags = [
  "--no-first-run",
  "--no-default-browser-check",
  "--password-store=basic",
  "--disable-background-networking",
  "--disable-component-update",
];

export const chromeFlags = [
  ...neutralFlags,
  "--ozone-platform=x11",
  "--window-position=0,0",
  `--window-size=${screen.width},${screen.height}`,
  "--enable-unsafe-swiftshader",
  "--use-angle=swiftshader-webgl",
];

const proxyFlags = proxy
  ? [`--proxy-server=${proxy}`, "--proxy-bypass-list=localhost;127.0.0.1"]
  : [];

async function readDebuggingPort(profile) {
  const text = await readFile(`${profile}/DevToolsActivePort`, "utf8").catch(
    () => "",
  );
  return text.includes("\n") ? Number(text.split("\n")[0]) : 0;
}

export function launchBrowser(display, own) {
  return startChrome(own, (args) =>
    spawnPinned(browserCpus, chromePath, [...chromeFlags, ...args], {
      stdio: "ignore",
      env: { ...process.env, DISPLAY: display.name },
    }),
  );
}

export async function startChrome(own, spawnChrome) {
  const profile = mkdtempSync(join(profileParent, "purereaction-bench-"));
  own(() => rm(profile, { recursive: true, force: true, maxRetries: 10 }));
  const child = spawnChrome([
    ...proxyFlags,
    `--user-data-dir=${profile}`,
    "--remote-debugging-port=0",
    "about:blank",
  ]);
  let session;
  own(async () => {
    const closed = session?.send("Browser.close").catch(() => {});
    await Promise.race([closed, sleep(closeTimeoutMs)]);
    if (!session || !(await waitForExit(child, 10000))) await stopGroup(child);
    signalGroup(child, "SIGKILL");
  });
  const port = await waitUntil(
    () => {
      if (hasExited(child)) throw new Error("Chrome exited at start");
      return readDebuggingPort(profile);
    },
    30000,
    "the Chrome debugging port",
  );
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, {
    noDefaults: true,
  });
  session = await browser.newBrowserCDPSession();
  const { product } = await session.send("Browser.getVersion");
  return { browser, product, page: browser.contexts()[0].pages()[0] };
}

export async function monotonicClock(page) {
  const session = await page.context().newCDPSession(page);
  await session.send("Performance.enable");
  const { metrics } = await session.send("Performance.getMetrics");
  const brackets = [];
  for (let i = 0; i < 20; i++) {
    const before = process.hrtime.bigint();
    const { result } = await session.send("Runtime.evaluate", {
      expression: "performance.now()",
    });
    const after = process.hrtime.bigint();
    brackets.push({
      low: Number(before) / 1e6 - result.value,
      high: Number(after) / 1e6 - result.value,
    });
  }
  await session.send("Performance.disable");
  await session.detach();
  const metric = (name) => metrics.find((entry) => entry.name === name).value;
  return {
    navigationStartMs: metric("NavigationStart") * 1000,
    metricsTimestampMs: metric("Timestamp") * 1000,
    originLowMs: Math.max(...brackets.map((bracket) => bracket.low)),
    originHighMs: Math.min(...brackets.map((bracket) => bracket.high)),
  };
}

export function wallClockOffsetMs() {
  let smallest = Infinity;
  for (let i = 0; i < 5; i++) {
    const previous = Date.now();
    let current = previous;
    while (current === previous) current = Date.now();
    const at = Number(process.hrtime.bigint()) / 1e6;
    smallest = Math.min(smallest, at - current);
  }
  return smallest;
}
