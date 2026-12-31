import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { StopPlanError } from "../backend.mjs";
import { neutralFlags, startChrome } from "../browser.mjs";
import { waitForExit } from "../process.mjs";
import { connectRobot } from "../robot.mjs";

const bench = fileURLToPath(new URL("../../", import.meta.url));
const bundle = fileURLToPath(new URL("../../../", import.meta.url));
const presentsDir = `${bench}data/presents/`;

const robotPaths = [
  process.env.ROBOT_WIN_PATH,
  `${bench}robot-win/robot-win.exe`,
  `${bench}robot-win/target/x86_64-pc-windows-gnu/release/robot-win.exe`,
];
const chromePaths = [
  process.env.CHROME_PATH,
  `${bundle}chrome-win64/chrome.exe`,
];
const presentMonPaths = [
  process.env.PRESENTMON_PATH,
  `${bundle}PresentMon.exe`,
];

const robotPriority = 1;
const pageSlackMs = 2000;
const robotSlackMs = 4000;
const presentMonStopMs = 15000;
const watchModes = ["signal", "dup", "gdi"];

export const chromeFlags = [
  ...neutralFlags,
  "--kiosk",
  "--window-position=0,0",
  "--disable-infobars",
  "--force-device-scale-factor=1",
];

function findFile(paths, what) {
  const path = paths.find((candidate) => candidate && existsSync(candidate));
  if (!path) throw new StopPlanError(`${what} was not found`);
  return path;
}

function watchMode() {
  const mode = process.env.BENCH_WIN_WATCH || "signal";
  if (!watchModes.includes(mode)) {
    throw new StopPlanError(`unknown BENCH_WIN_WATCH ${mode}`);
  }
  return mode;
}

function launchBrowser(own) {
  const chromePath = findFile(chromePaths, "Chrome");
  return startChrome(own, (args) =>
    spawn(chromePath, [...chromeFlags, ...args], { stdio: "ignore" }),
  );
}

function watchColour({ x, y, go, tolerance, timeoutMs }) {
  const wanted = [0, 2, 4].map((at) => parseInt(go.slice(at, at + 2), 16));
  const colourAt = () => {
    for (
      let node = document.elementFromPoint(x, y);
      node;
      node = node.parentElement
    ) {
      const parts = getComputedStyle(node).backgroundColor.match(/[\d.]+/g);
      if (parts && (parts.length < 4 || Number(parts[3]) > 0)) {
        return parts.slice(0, 3).map(Number);
      }
    }
    return null;
  };
  const isGo = () => {
    const colour = colourAt();
    return (
      colour !== null &&
      colour.every((value, i) => Math.abs(value - wanted[i]) <= tolerance)
    );
  };
  let wasOther = !isGo();
  window.__benchGreen = new Promise((resolve) => {
    const finish = (value) => {
      observer.disconnect();
      clearTimeout(timer);
      resolve(value);
    };
    const observer = new MutationObserver(() => {
      if (!isGo()) wasOther = true;
      else if (wasOther) finish(performance.now());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
    const timer = setTimeout(() => finish(null), timeoutMs);
  });
}

async function signalledTrial(robot, child, page, trial) {
  const [x, y] = trial.sample;
  await page.evaluate(watchColour, {
    x,
    y,
    go: trial.go,
    tolerance: trial.tolerance,
    timeoutMs: trial.timeoutMs + pageSlackMs,
  });
  let answered = false;
  const answer = robot
    .trial({
      ...trial,
      timeoutMs: trial.timeoutMs + robotSlackMs,
      watch: "signal",
    })
    .finally(() => {
      answered = true;
    });
  const pageGreenMs = await Promise.race([
    page.evaluate(() => window.__benchGreen).catch(() => null),
    answer.then(
      () => null,
      () => null,
    ),
  ]);
  if (!answered) child.stdin.write(pageGreenMs === null ? "abort\n" : "go\n");
  return { ...(await answer), pageGreenMs };
}

async function startRobot(seed, page, own) {
  const binary = findFile(robotPaths, "robot-win.exe");
  const cpu = availableParallelism() - 1;
  const child = spawn(
    binary,
    [String(cpu), String(robotPriority), String(seed)],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  const stopPlan = ({ message }) => {
    throw new StopPlanError(message);
  };
  const robot = await connectRobot(child, own).catch(stopPlan);
  const watch = watchMode();
  return {
    ...robot,
    pixel: (x, y) => robot.pixel(x, y).catch(stopPlan),
    trial(trial) {
      const run =
        watch === "signal"
          ? signalledTrial(robot, child, page, trial)
          : robot.trial({ ...trial, watch });
      return run.catch(stopPlan);
    },
  };
}

function presentMonArgs(session, file, extra) {
  return [
    "--output_file",
    file,
    "--qpc_time",
    "--no_console_stats",
    "--session_name",
    session,
    "--stop_existing_session",
    ...extra,
  ];
}

function startPresentMon(id, own) {
  const binary = presentMonPaths.find((path) => path && existsSync(path));
  if (!binary) return { missing: "PresentMon.exe was not found" };
  mkdirSync(presentsDir, { recursive: true });
  const kinds = { v1: ["--v1_metrics"], v2: [] };
  const files = {};
  for (const [kind, extra] of Object.entries(kinds)) {
    const session = `purereaction-${kind}`;
    const name = `${id}-${kind}`;
    const log = openSync(`${presentsDir}${name}.log`, "w");
    const child = spawn(
      binary,
      presentMonArgs(session, `${presentsDir}${name}.csv`, extra),
      { stdio: ["ignore", log, log] },
    );
    closeSync(log);
    child.on("error", () => {});
    files[kind] = `${name}.csv`;
    own(async () => {
      spawnSync(
        binary,
        ["--session_name", session, "--terminate_existing_session"],
        { stdio: "ignore", timeout: presentMonStopMs },
      );
      if (!(await waitForExit(child, presentMonStopMs))) child.kill();
    });
  }
  return { files };
}

async function readProcesses(browser) {
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session
    .send("SystemInfo.getProcessInfo")
    .catch(() => ({ processInfo: null }));
  await session.detach().catch(() => {});
  return processInfo?.map(({ type, id }) => ({ type, id })) ?? null;
}

export async function checkPageWindow(page) {
  await page.bringToFront();
  await page
    .waitForFunction(
      () => document.hasFocus() && document.visibilityState === "visible",
      null,
      { timeout: 5000 },
    )
    .catch(() => {
      throw new StopPlanError("stopped: the bench window is not in front");
    });
}

export async function viewportOnDisplay(page) {
  const seen = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    screenWidth: screen.width,
    screenHeight: screen.height,
    ratio: devicePixelRatio,
  }));
  const fits =
    seen.width === seen.screenWidth &&
    seen.height === seen.screenHeight &&
    seen.ratio === 1;
  if (!fits) {
    throw new StopPlanError(
      `the page is ${seen.width}x${seen.height} at ratio ${seen.ratio}, but the screen is ${seen.screenWidth}x${seen.screenHeight}`,
    );
  }
  return { x: 0, y: 0, width: seen.width, height: seen.height };
}

export function withWindowsBench(seed, run, withCleanup, findPoints) {
  return withCleanup(async (own) => {
    const chrome = await launchBrowser(own);
    const id = `${Date.now()}-${seed}`;
    const presents =
      process.env.BENCH_WIN_PRESENTS === "0"
        ? { missing: "switched off" }
        : startPresentMon(id, own);
    const robot = await startRobot(seed, chrome.page, own);
    const notes = {
      watch: watchMode(),
      presents,
      processes: await readProcesses(chrome.browser),
    };
    const guard = () => checkPageWindow(chrome.page);
    return await run({ robot, chrome, guard, findPoints, notes });
  });
}
