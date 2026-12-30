import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright-core";
import { buildWorkingTree } from "./lib/revision.mjs";
import { startServer } from "./lib/server.mjs";

const chromePath = "/usr/bin/google-chrome";
const reactionMs = [225, 185, 210, 250, 195];

export const sessionTrials = reactionMs.length;

export const history = {
  bestFast: 141.6,
  bestAvg: 168.2,
  sessions: [
    { n: 5, avg: 181.4, fast: 152.9 },
    { n: 5, avg: 168.2, fast: 141.6 },
    { n: 5, avg: 175.7, fast: 149.3 },
  ],
};

export async function withPages(run) {
  const server = await startServer(buildWorkingTree());
  try {
    const browser = await chromium.launch({ executablePath: chromePath });
    try {
      return await run((settings) => openPage(browser, server, settings));
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}

async function openPage(browser, server, { width, height, touch, stored }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    hasTouch: Boolean(touch),
    isMobile: Boolean(touch),
  });
  const page = await context.newPage();
  if (stored) {
    await page.addInitScript((store) => {
      localStorage.setItem("pureReaction.v1", store);
    }, JSON.stringify(stored));
  }
  await page.goto(`${server.origin}/`);
  await page.evaluate(() => document.fonts.ready);
  await waitForView(page, "idle");
  return page;
}

export const waitForView = (page, view) =>
  page.waitForFunction(
    (name) => document.getElementById("stage").dataset.view === name,
    view,
  );

async function aim(page) {
  const { x, y, width, height } = await page.locator("#stage").boundingBox();
  const point = [x + width / 4, y + height / 4];
  const isCoarse = await page.evaluate(
    () => matchMedia("(pointer: coarse)").matches,
  );
  if (isCoarse) return () => page.touchscreen.tap(...point);
  await page.mouse.move(...point);
  return async () => {
    await page.mouse.down();
    await page.mouse.up();
  };
}

export async function press(page) {
  const pressPoint = await aim(page);
  await pressPoint();
}

export const reset = (page) => page.keyboard.press("r");

export async function playTrial(page, trial) {
  const pressPoint = await aim(page);
  await pressPoint();
  await waitForView(page, "green");
  await sleep(reactionMs[trial % sessionTrials]);
  await pressPoint();
  await waitForView(page, "result");
}

export async function playSession(page, playedTrials = 0) {
  for (let trial = playedTrials; trial < sessionTrials; trial++) {
    await playTrial(page, trial);
  }
  await page.waitForSelector("#overlay.show");
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map(({ finished }) => finished)),
  );
}
