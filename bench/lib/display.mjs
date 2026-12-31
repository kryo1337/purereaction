import { existsSync, mkdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import {
  browserCpus,
  hasExited,
  spawnPinned,
  stopGroup,
  waitUntil,
} from "./process.mjs";

export const screen = { width: 1280, height: 720, depth: 24 };

const displayNumber = 99;
const framebufferDir = "/dev/shm/x";

export const xvfbArgs = [
  `:${displayNumber}`,
  "-screen",
  "0",
  `${screen.width}x${screen.height}x${screen.depth}`,
  "-fbdir",
  framebufferDir,
  "-nocursor",
  "-noreset",
  "-s",
  "0",
  "-nolisten",
  "tcp",
];

export async function startDisplay(own) {
  const socket = `/tmp/.X11-unix/X${displayNumber}`;
  if (existsSync(socket)) {
    throw new Error(`display :${displayNumber} is already in use`);
  }
  own(() => rm(framebufferDir, { recursive: true, force: true }));
  mkdirSync(framebufferDir, { recursive: true });
  const child = spawnPinned(browserCpus, "Xvfb", xvfbArgs, {
    stdio: "ignore",
  });
  own(() => stopGroup(child));
  const framebuffer = `${framebufferDir}/Xvfb_screen0`;
  await waitUntil(
    () => {
      if (hasExited(child)) throw new Error("Xvfb exited at start");
      return existsSync(socket) && existsSync(framebuffer);
    },
    10000,
    "Xvfb",
  );
  return { name: `:${displayNumber}`, framebuffer };
}
