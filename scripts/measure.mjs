import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { open, GREEN } from "../tests/browser.mjs";

const trials = Number(process.argv[2] ?? 200);
const runs = Number(process.argv[3] ?? 3);
const browsers = Number(process.argv[4] ?? 4);

const { instance } = await WebAssembly.instantiate(
  await readFile(new URL("../reaction.wasm", import.meta.url)),
  {},
);
const core = instance.exports;
const seeds = [];
for (let seed = 1n; seeds.length < trials; seed += 0x9e3779b97f4a7c15n) {
  core.reset();
  core.seed_rng(BigInt.asUintN(64, seed));
  core.on_action(1);
  core.update(1000);
  if (core.get_ready_deadline_ms() < 2600)
    seeds.push(String(BigInt.asUintN(64, seed)));
}

function summary(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (q) => +sorted[Math.round(q * (sorted.length - 1))].toFixed(3);
  return { min: at(0), median: at(0.5), p95: at(0.95), max: at(1) };
}

async function play(seeds) {
  const trials = seeds.length;
  const game = await open({ trials: trials + 1 });
  if (!(await game.page.evaluate(() => crossOriginIsolated)))
    throw new Error("not cross-origin isolated");
  for (const seed of seeds) {
    await game.page.evaluate(
      (seed) => window.__log.core.seed_rng(BigInt(seed)),
      seed,
    );
    const deadline = await game.arm();
    await game.pressAt(deadline + 150 + Math.random() * 100);
    await sleep(100);
  }
  const { presses, arms, longTasks, draws, reported } = await game.log();
  const status = await game.status();
  await game.close();

  const greens = draws.filter(({ color }) => color === GREEN);
  const reactions = presses.filter((_, i) => i % 2 === 1);
  if (
    !status.startsWith(`trial ${trials}/`) ||
    [arms, greens, reported, reactions].some(({ length }) => length !== trials)
  )
    throw new Error(
      `${status}: ${arms.length} arms, ${greens.length} greens, ${reported.length} reported, ${reactions.length} reactions`,
    );
  return {
    pressDelay: reactions.map(({ at, timeStamp }) => at - timeStamp),
    greenAfterDeadline: greens.map(({ at }, i) => at - arms[i].deadline),
    greenFrameToOnset: reported.map((onset, i) => onset - greens[i].frame),
    greenDrawToOnset: reported.map((onset, i) => onset - greens[i].at),
    longTasks: longTasks.filter(({ startTime, duration }) =>
      arms.some(
        ({ at }, i) =>
          startTime < reactions[i].at && startTime + duration > at,
      ),
    ),
  };
}

async function run() {
  const games = await Promise.all(
    Array.from({ length: browsers }, (_, n) =>
      play(seeds.filter((_, i) => i % browsers === n)),
    ),
  );
  const all = (metric) => games.flatMap((game) => game[metric]);
  return {
    trials: all("pressDelay").length,
    pressDelay: summary(all("pressDelay")),
    greenAfterDeadline: summary(all("greenAfterDeadline")),
    greenFrameToOnset: summary(all("greenFrameToOnset")),
    greenDrawToOnset: summary(all("greenDrawToOnset")),
    longTasks: all("longTasks"),
  };
}

const results = [];
for (let i = 0; i < runs; i++) {
  results.push(await run());
  console.log(`run ${i + 1}`, JSON.stringify(results.at(-1)));
}
for (const metric of [
  "pressDelay",
  "greenAfterDeadline",
  "greenFrameToOnset",
  "greenDrawToOnset",
])
  for (const stat of ["median", "p95", "max"]) {
    const values = results.map((result) => result[metric][stat]);
    const low = Math.min(...values);
    const high = Math.max(...values);
    console.log(
      `${metric} ${stat}: ${low} to ${high} ms, spread ${(high - low).toFixed(3)}`,
    );
  }
console.log(
  `long tasks while waiting or ready: ${results.map((r) => r.longTasks.length).join(", ")}`,
);
