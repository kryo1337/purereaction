import { mkdirSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { openLedger } from "./lib/ledger.mjs";
import { orderRuns, runPlan } from "./lib/runner.mjs";
import { targets } from "./lib/targets.mjs";

const dataDir = fileURLToPath(new URL("./data/", import.meta.url));
const sessionTrials = 5;

const sameInput = (target, input, trials) => ({
  target,
  name: input,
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
  replicas: {
    rounds: 5,
    entries: [
      sameInput("rival-date", "click", 20),
      sameInput("rival-raf", "click", 20),
      sameInput("rival-raf", "space", 20),
    ],
  },
};

const { values: options } = parseArgs({
  options: {
    plan: { type: "string" },
    targets: { type: "string" },
    inputs: { type: "string", default: "click,space" },
    runs: { type: "string", default: "5" },
    trials: { type: "string", default: "20" },
    out: { type: "string" },
    seed: { type: "string", default: "20261230" },
    retry: { type: "boolean", default: false },
  },
});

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
  const entries = options.targets.split(",").flatMap((name) => {
    if (!targets[name]) throw new Error(`unknown target ${name}`);
    return inputs
      .filter((input) => targets[name].inputs.includes(input))
      .map((input) => sameInput(name, input, trials));
  });
  if (!entries.length) throw new Error("no target supports these inputs");
  return { rounds: wholeNumber("runs"), entries };
}

function choosePlan() {
  if (Boolean(options.plan) === Boolean(options.targets)) {
    throw new Error("give either --plan or --targets");
  }
  if (options.targets) return explicitPlan();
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

const { failed } = await runPlan({
  name: basename(file, ".jsonl"),
  file,
  seed,
  runs: orderRuns(rounds, entries, seed),
  targets,
  ledger: openLedger(`${dataDir}live-ledger.json`),
  retry: options.retry,
});
console.log(`${file}${failed ? `, ${failed} runs failed` : ""}`);
process.exitCode = failed ? 1 : 0;
