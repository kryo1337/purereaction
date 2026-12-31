import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { withCleanup } from "../lib/bench.mjs";
import { launchBrowser } from "../lib/browser.mjs";
import { startDisplay } from "../lib/display.mjs";
import { startServer } from "../lib/server.mjs";
import { machines } from "./versions.js";

const { values: options } = parseArgs({
  options: {
    starts: { type: "string", default: "5" },
    repeats: { type: "string", default: "20" },
    warmups: { type: "string", default: "10" },
    rounds: { type: "string", default: "1000000" },
    out: {
      type: "string",
      default: fileURLToPath(new URL("../data/lang.json", import.meta.url)),
    },
  },
});

function wholeNumber(name, least) {
  const value = Number(options[name]);
  if (!Number.isInteger(value) || value < least) {
    throw new Error(`--${name} must be a whole number of at least ${least}`);
  }
  return value;
}

function requireSame(what, entries, field) {
  const values = entries.map((entry) => JSON.stringify(entry[field]));
  if (new Set(values).size === 1) return;
  const lines = entries.map(({ name }, i) => `${name}: ${values[i]}`);
  throw new Error(`${what} differ: ${lines.join(", ")}`);
}

function inNewChrome(run) {
  return withCleanup(async (own) => {
    const server = await startServer(new URL("../../", import.meta.url));
    own(() => server.close());
    const display = await startDisplay(own);
    const { page, product } = await launchBrowser(display, own);
    await page.goto(`${server.origin}/bench/lang/time.html`);
    await page.bringToFront();
    await page.waitForFunction(() => window.timeFirstTrial);
    return run(page, product);
  });
}

const starts = wholeNumber("starts", 2);
const plan = {
  rounds: wholeNumber("rounds", 16),
  warmups: wholeNumber("warmups", 1),
  repeats: wholeNumber("repeats", 2),
};
const file = resolve(options.out);

let chrome;
const jobs = [];
const firstTrials = [];
for (let start = 0; start < starts; start++) {
  const timed = await inNewChrome((page, product) => {
    chrome = product;
    return page.evaluate((plan) => window.timeVersions(plan), plan);
  });
  jobs.push(...timed.map((job) => ({ start, ...job })));
  for (const { name } of machines) {
    const trial = await inNewChrome((page) =>
      page.evaluate((name) => window.timeFirstTrial(name), name),
    );
    firstTrials.push({ start, name, ...trial });
  }
}

const counts = {};
for (const mix of new Set(jobs.map((job) => job.mix))) {
  const inMix = jobs.filter((job) => job.mix === mix);
  const ofMachines = inMix.filter((job) => job.counts);
  const ofStores = inMix.filter((job) => !job.counts);
  requireSame(`${mix}: counts`, ofMachines, "counts");
  requireSame(`${mix}: checksums`, ofMachines, "checksums");
  requireSame(`${mix}: checksums`, ofStores, "checksums");
  counts[mix] = ofMachines[0].counts;
}
const unsteady = jobs.find(({ checksums }) => checksums.length !== 1);
if (unsteady) {
  throw new Error(
    `${unsteady.name} gave different checksums in different repeats`,
  );
}
if (counts.presses.states.includes(0)) {
  throw new Error("not every state occurred");
}
if (counts.quiet.delays) throw new Error("the quiet loop drew a delay");

const data = {
  date: new Date().toISOString(),
  chrome,
  starts,
  ...plan,
  counts,
  runs: jobs.map(({ start, name, mix, checksums, times }) => ({
    start,
    name,
    mix,
    checksum: checksums[0],
    timesMs: times,
  })),
  firstTrials,
};
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, `${JSON.stringify(data)}\n`);
console.log(file);
