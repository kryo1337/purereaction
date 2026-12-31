import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { load, machines } from "./versions.js";

const seedCount = 200;
const callsPerSeed = 25000;
const delayCount = 100000;
const lastUint32 = 2 ** 32 - 1;
const lastUint64 = 2n ** 64n - 1n;
const states = ["idle", "waiting", "ready", "measured", "false start"];
const getters = ["get_state", "get_last_reaction_ms", "get_ready_deadline_ms"];

const { values: options } = parseArgs({
  options: {
    version: { type: "string" },
    file: { type: "string" },
  },
});

async function replaced(entry) {
  if (entry.name !== options.version) return entry;
  const url = pathToFileURL(options.file);
  if (entry.wasm) return { name: entry.name, wasm: url };
  const { createReaction } = await import(url);
  return { name: entry.name, create: createReaction };
}

if (Boolean(options.version) !== Boolean(options.file)) {
  throw new Error("--version and --file go together");
}
if (options.version && !machines.some(({ name }) => name === options.version)) {
  throw new Error(`unknown version ${options.version}`);
}

const loaded = [];
for (const entry of machines) {
  const { name, wasm, create } = await replaced(entry);
  loaded.push({ name, machine: await load({ wasm, create }, readFile) });
}
const [reference, ...others] = loaded;

function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return (mixed ^ (mixed >>> 14)) >>> 0;
  };
}

const random = createRandom(20261230);
const pick = (list) => list[random() % list.length];
const randomSeed = () => (BigInt(random()) << 32n) | BigInt(random());

let calls = 0;
let checks = 0;
const recent = [];

function compare() {
  for (const getter of getters) {
    const expected = reference.machine[getter]() >>> 0;
    for (const { name, machine } of others) {
      const actual = machine[getter]() >>> 0;
      checks++;
      if (actual === expected) continue;
      console.error(
        `${name} differs after ${calls} calls: ${getter} gives ${actual}, ${reference.name} gives ${expected}`,
      );
      console.error(`last calls: ${recent.join(", ")}`);
      process.exit(1);
    }
  }
}

function call(name, ...args) {
  calls++;
  recent.push(`${name}(${args.join(", ")})`);
  if (recent.length > 8) recent.shift();
  for (const { machine } of loaded) machine[name](...args);
  compare();
}

const deadline = () => reference.machine.get_ready_deadline_ms() >>> 0;

const times = [
  (now) => now + (random() % 20),
  (now) => now + (random() % 20),
  (now) => now + (random() % 5000),
  (now) => now + 4000,
  (now) => now,
  (now) => now - 1,
  (now) => now - (random() % 5000),
  () => 0,
  () => 1,
  () => 2 ** 31 - 1 + (random() % 3),
  () => lastUint32 - (random() % 3),
  () => lastUint32 - (random() % 5000),
  () => random(),
  () => deadline(),
  () => deadline() - 1,
  () => deadline() + 1,
];

let now = 0;
const nextTime = (choices) => (now = pick(choices)(now) >>> 0);

const steadyTimes = times.slice(0, 5).concat(times.slice(-3));

function randomCall(choices) {
  const kind = random() % 1000;
  if (kind < 600) call("update", nextTime(choices));
  else if (kind < 850) call("on_action", pick([0, 1, 1, 1, 2, lastUint32]));
  else if (kind < 990) call("rebase_ready", nextTime(choices));
  else if (kind < 994) call("reset");
  else if (kind < 997) call("init", random(), random());
  else call("seed_rng", pick([0n, 1n, lastUint64, randomSeed()]));
}

const visits = new Map();

function countVisit(before) {
  const after = states[reference.machine.get_state()];
  const step = `${before} -> ${after}`;
  if (after !== before) visits.set(step, (visits.get(step) ?? 0) + 1);
  return after;
}

compare();
const seeds = [0n, 1n, lastUint64];
while (seeds.length < seedCount) seeds.push(randomSeed());
let state = states[0];
for (const seed of seeds) {
  call("seed_rng", seed);
  for (let i = 0; i < callsPerSeed; i++) {
    randomCall(i % 1000 < 500 ? steadyTimes : times);
    state = countVisit(state);
  }
}
const sequenceCalls = calls;

call("reset");
call("seed_rng", 20261230n);
let smallest = Infinity;
let largest = 0;
for (let i = 0; i < delayCount; i++) {
  call("on_action", 1);
  call("update", 1);
  const delay = deadline() - 1;
  smallest = Math.min(smallest, delay);
  largest = Math.max(largest, delay);
  call("on_action", 1);
  call("update", 1);
}

console.log(`${loaded.map(({ name }) => name).join(", ")}: identical`);
console.log(
  `${seeds.length} seeds, ${sequenceCalls} calls on each version in random sequences`,
);
console.log(
  `${delayCount} delays in a row from one seed, ${smallest} to ${largest} ms`,
);
console.log(`${calls} calls on each version, ${checks} compared values`);
console.log("changes of state:");
for (const [step, count] of [...visits].sort())
  console.log(`  ${step}: ${count}`);
