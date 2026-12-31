import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { robotCpu, stopGroup, waitForExit } from "./process.mjs";

const source = fileURLToPath(new URL("../robot.c", import.meta.url));
const buildDir = fileURLToPath(new URL("../build/", import.meta.url));
const binary = `${buildDir}robot`;
const throttlePath = "/proc/sys/kernel/sched_rt_runtime_us";
const savedThrottlePath = "/dev/shm/purereaction-sched_rt_runtime_us";

const robotPriority = 50;

function compileWhenStale() {
  const built = statSync(binary, { throwIfNoEntry: false });
  if (built && built.mtimeMs >= statSync(source).mtimeMs) return;
  mkdirSync(buildDir, { recursive: true });
  const { status } = spawnSync(
    "gcc",
    [
      "-O2",
      "-Wall",
      "-Wextra",
      "-o",
      binary,
      source,
      "-lX11",
      "-lXtst",
      "-lXi",
    ],
    { stdio: "inherit" },
  );
  if (status !== 0) throw new Error("robot.c did not compile");
}

function liftRealtimeThrottle() {
  const current = readFileSync(throttlePath, "utf8").trim();
  const leftLifted = current === "-1" && existsSync(savedThrottlePath);
  const original = leftLifted
    ? readFileSync(savedThrottlePath, "utf8").trim()
    : current;
  const restore = () => {
    writeFileSync(throttlePath, original);
    rmSync(savedThrottlePath, { force: true });
  };
  writeFileSync(savedThrottlePath, original);
  writeFileSync(throttlePath, "-1");
  process.once("exit", restore);
  return () => {
    process.off("exit", restore);
    restore();
  };
}

function trialCommand(trial) {
  const words = Object.entries(trial).map(
    ([key, value]) =>
      `${key}=${Array.isArray(value) ? value.join(",") : value}`,
  );
  return `trial ${words.join(" ")}`;
}

export async function startRobot(display, seed, own, settings = {}) {
  compileWhenStale();
  const { priority = robotPriority, liftThrottle = true } = settings;
  if (liftThrottle) own(liftRealtimeThrottle());
  const child = spawn(
    binary,
    [
      display.name,
      display.framebuffer,
      String(robotCpu),
      String(priority),
      String(seed),
    ],
    { detached: true, stdio: ["pipe", "pipe", "inherit"] },
  );
  return connectRobot(child, own);
}

export async function connectRobot(child, own) {
  child.stdin.on("error", () => {});
  own(async () => {
    child.stdin.end();
    if (!(await waitForExit(child, 3000))) await stopGroup(child);
  });
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  const nextLine = async () => {
    const { value, done } = await lines.next();
    if (done) throw new Error("the robot stopped");
    return JSON.parse(value);
  };
  const send = (command) => {
    child.stdin.write(`${command}\n`);
    return nextLine();
  };
  return {
    ready: await nextLine(),
    focus: () => send("focus"),
    pixel: (x, y) => send(`pixel ${x},${y}`),
    trial: (trial) => send(trialCommand(trial)),
  };
}
