import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { isWayland } from "./lib/backend.mjs";
import { focusPage, withCleanup } from "./lib/bench.mjs";
import { startServer } from "./lib/server.mjs";
import { summarize } from "./lib/stats.mjs";
import { targets } from "./lib/targets.mjs";
import { launchBrowser } from "./lib/wayland/browser.mjs";
import { targetOutput } from "./lib/wayland/display.mjs";

if (!isWayland()) throw new Error("run this with BENCH_BACKEND=wayland");

const { values: options } = parseArgs({
  options: {
    runs: { type: "string", default: "3" },
    trials: { type: "string", default: "10" },
  },
});
const runs = Number(options.runs);
const trials = Number(options.trials);
const target = targets.page;
const pressAfterDeadlineMs = 250;
const recordTimeoutMs = 8000;

const keepDeadline = () => {
  addEventListener("bench:arm", ({ detail }) => {
    window.__armed = detail;
  });
};

const forgetDeadline = () => {
  window.__armed = null;
};

const untilDeadlineMs = () => window.__armed.deadline - performance.now();

const measureRun = () =>
  withCleanup(async (own) => {
    const server = await startServer(await target.root());
    own(() => server.close());
    const { page } = await launchBrowser(await targetOutput(), own);
    await page.goto(`${server.origin}${target.path}`);
    await page.waitForSelector(target.stage);
    await focusPage(null, page);
    await target.prepare(page, trials);
    await page.evaluate(keepDeadline);
    await sleep(2000);
    const box = await page.locator(target.stage).boundingBox();
    const point = [box.x + box.width / 4, box.y + box.height / 2];
    const times = [];
    for (let trial = 0; trial < trials; trial++) {
      const recorded = await page.evaluate(() => window.__bench.trials.length);
      await sleep(250 + Math.random() * 100);
      await page.evaluate(forgetDeadline);
      await page.mouse.click(...point);
      await page.waitForFunction(() => window.__armed);
      await sleep(
        (await page.evaluate(untilDeadlineMs)) + pressAfterDeadlineMs,
      );
      await page.mouse.click(...point);
      await page.waitForFunction(
        (count) => window.__bench.trials.length > count,
        recorded,
        { timeout: recordTimeoutMs },
      );
      const last = await page.evaluate(() => window.__bench.trials.at(-1));
      if (last.status === "result") times.push(last.onset - last.drawTime);
    }
    return times;
  });

const perRun = [];
for (let run = 0; run < runs; run++) perRun.push(await measureRun());
const { refresh } = await targetOutput();
const format = (times) => Number(summarize(times).median.toFixed(2));
console.log(
  JSON.stringify({
    refreshHz: refresh,
    trials: perRun.flat().length,
    drawToOnsetMedianMs: format(perRun.flat()),
    medianOfEachRun: perRun.map(format),
  }),
);
