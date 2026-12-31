import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { StopPlanError } from "../backend.mjs";
import { neutralFlags, startChrome } from "../browser.mjs";
import { findWindow, placeWindow, windowClass } from "./window.mjs";

const systemChrome = "/usr/bin/google-chrome";
const playwrightDir = `${homedir()}/.cache/ms-playwright`;

export const chromeFlags = [
  ...neutralFlags,
  "--ozone-platform=wayland",
  `--class=${windowClass}`,
  "--kiosk",
  "--disable-infobars",
];

function findPlaywrightChrome() {
  const names = existsSync(playwrightDir) ? readdirSync(playwrightDir) : [];
  return names
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => b.split("-")[1] - a.split("-")[1])
    .map((name) => `${playwrightDir}/${name}/chrome-linux64/chrome`)
    .find((path) => existsSync(path));
}

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  if (existsSync(systemChrome)) return systemChrome;
  const path = findPlaywrightChrome();
  if (!path) throw new StopPlanError("no Chrome was found: set CHROME_PATH");
  return path;
}

export async function launchBrowser(display, own) {
  if (await findWindow()) {
    throw new StopPlanError(`a window of class ${windowClass} is already open`);
  }
  const chromePath = findChrome();
  console.error(
    `The bench window is about to take ${display.name}. Switching away from it aborts the run.`,
  );
  const chrome = await startChrome(own, (args) =>
    spawn(chromePath, [...chromeFlags, ...args], {
      detached: true,
      stdio: "ignore",
    }),
  );
  await placeWindow(display);
  return chrome;
}
