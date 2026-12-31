import { spawn, spawnSync } from "node:child_process";

export const browserCpus = "0-2";
export const robotCpu = 3;

export function spawnPinned(cpus, command, args, options = {}) {
  return spawn("taskset", ["-c", cpus, command, ...args], {
    detached: true,
    ...options,
  });
}

export function hasExited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

export function waitForExit(child, timeoutMs) {
  if (hasExited(child)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

export function signalGroup(child, signal) {
  if (process.platform === "win32") {
    if (hasExited(child)) return;
    spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
      stdio: "ignore",
    });
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch (err) {
    if (err.code !== "ESRCH") throw err;
  }
}

export async function stopGroup(child) {
  signalGroup(child, "SIGTERM");
  if (!(await waitForExit(child, 5000))) signalGroup(child, "SIGKILL");
  await waitForExit(child, 5000);
}

export async function waitUntil(check, timeoutMs, what) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${what}`);
}
