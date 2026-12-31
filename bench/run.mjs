import { mkdirSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { currentBackend, isRealScreen } from "./lib/backend.mjs";
import { createLedger, openLedger } from "./lib/ledger.mjs";
import { orderRuns, runPlan } from "./lib/runner.mjs";
import { targets } from "./lib/targets.mjs";

const dataDir = fileURLToPath(new URL("./data/", import.meta.url));
const sessionTrials = 5;

const sameInput = (target, input, trials, load) => ({
  target,
  load,
  name: load ? `${input}-load${load}` : input,
  inputs: () => new Array(trials).fill(input),
});

const mixedInputs = (target, trials) => ({
  target,
  name: "mixed",
  inputs: (round) =>
    Array.from({ length: trials }, (_, i) =>
      (Math.floor(i / sessionTrials) + round) % 2 ? "click" : "space",
    ),
});

const variantNames = ["variant-a", "variant-b", "variant-c"];

const plans = {
  before: {
    rounds: 5,
    entries: [
      sameInput("current", "click", 20),
      sameInput("current", "space", 20),
      sameInput("humanbenchmark", "click", 20),
      mixedInputs("freescreentest", 20),
    ],
  },
  variants: {
    rounds: 5,
    entries: [
      ...variantNames.flatMap((name) => [
        sameInput(name, "click", 20),
        sameInput(name, "space", 20),
      ]),
      sameInput("variant-c-webgl", "click", 10),
      sameInput("current", "click", 10),
    ],
  },
  load: {
    rounds: 1,
    entries: variantNames.map((name) => sameInput(name, "click", 20, 30)),
  },
  page: {
    rounds: 2,
    entries: [sameInput("page", "click", 20), sameInput("page", "space", 20)],
  },
  real: {
    rounds: 5,
    entries: ["humanbenchmark", "freescreentest", "page"].map((name) =>
      sameInput(name, "click", 20),
    ),
  },
};

const { values: options } = parseArgs({
  options: {
    plan: { type: "string" },
    targets: { type: "string" },
    inputs: { type: "string", default: "click,space" },
    runs: { type: "string", default: "5" },
    trials: { type: "string", default: "20" },
    load: { type: "string" },
    out: { type: "string" },
    seed: { type: "string", default: "20261230" },
    retry: { type: "boolean", default: false },
    backend: { type: "string" },
  },
});

if (options.backend) process.env.BENCH_BACKEND = options.backend;
currentBackend();

function openBackendLedger(name) {
  if (!isRealScreen()) return openLedger(`${dataDir}live-ledger.json`);
  const ledger = `${dataDir}live-ledger-${name}.json`;
  const sites = Object.values(targets).map(({ site }) => site);
  createLedger(ledger, sites.filter(Boolean));
  return openLedger(ledger, name);
}

function wholeNumber(name) {
  const value = Number(options[name]);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`--${name} must be a whole number of at least 1`);
  }
  return value;
}

function explicitPlan() {
  const inputs = options.inputs.split(",");
  const trials = wholeNumber("trials");
  const load = options.load === undefined ? undefined : wholeNumber("load");
  const entries = options.targets.split(",").flatMap((name) => {
    if (!targets[name]) throw new Error(`unknown target ${name}`);
    if (load && !targets[name].announcesDeadline) {
      throw new Error(`--load does not work with ${name}`);
    }
    return inputs
      .filter((input) => targets[name].inputs.includes(input))
      .map((input) => sameInput(name, input, trials, load));
  });
  if (!entries.length) throw new Error("no target supports these inputs");
  return { rounds: wholeNumber("runs"), entries };
}

function choosePlan() {
  if (Boolean(options.plan) === Boolean(options.targets)) {
    throw new Error("give either --plan or --targets");
  }
  if (options.targets) return explicitPlan();
  if (options.load) throw new Error("--load needs --targets");
  const plan = plans[options.plan];
  if (!plan) throw new Error(`unknown plan ${options.plan}`);
  return plan;
}

const { rounds, entries } = choosePlan();
const seed = wholeNumber("seed");
const out = options.out ?? options.plan;
if (!out) throw new Error("--targets needs --out");
const file = out.includes("/") ? resolve(out) : `${dataDir}${out}.jsonl`;
mkdirSync(dirname(file), { recursive: true });

const name = basename(file, ".jsonl");
const { failed } = await runPlan({
  name,
  file,
  seed,
  runs: orderRuns(rounds, entries, seed),
  targets,
  ledger: openBackendLedger(name),
  retry: options.retry,
});
console.log(`${file}${failed ? `, ${failed} runs failed` : ""}`);
process.exitCode = failed ? 1 : 0;
