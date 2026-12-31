import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  history,
  playSession,
  playTrial,
  press,
  reset,
  waitForView,
  withPages,
} from "./views.mjs";

const directory = fileURLToPath(new URL("./shots/", import.meta.url));

const sizes = [
  { width: 960, height: 540 },
  { width: 1920, height: 1080 },
  { width: 390, height: 844, touch: true },
];

async function shoot(page, view, { width, height }) {
  const path = `${directory}${view}-${width}x${height}.png`;
  await page.screenshot({ path });
  console.log(path);
}

async function shootSize(open, size) {
  const page = await open({ ...size, stored: history });
  await shoot(page, "idle", size);
  await press(page);
  await waitForView(page, "wait");
  await shoot(page, "wait", size);
  await waitForView(page, "green");
  await shoot(page, "green", size);
  await press(page);
  await waitForView(page, "result");
  await reset(page);
  await playTrial(page, 0);
  await shoot(page, "result", size);
  await playSession(page, 1);
  await shoot(page, "results", size);
}

await mkdir(directory, { recursive: true });
await withPages(async (open) => {
  for (const size of sizes) await shootSize(open, size);
});
