import { setTimeout as sleep } from "node:timers/promises";
import { open, GREEN } from "../tests/browser.mjs";

const trials = Number(process.argv[2] ?? 200);
const runs = Number(process.argv[3] ?? 3);

function summary(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (q) => +sorted[Math.round(q * (sorted.length - 1))].toFixed(3);
  return { min: at(0), median: at(0.5), p95: at(0.95), max: at(1) };
}

async function run() {
  const game = await open({ trials: trials + 1 });
  if (!(await game.page.evaluate(() => crossOriginIsolated)))
    throw new Error("not cross-origin isolated");
  for (let trial = 0; trial < trials; trial++) {
    const deadline = await game.arm();
    await game.pressAt(deadline + 200 + Math.random() * 100);
    await sleep(200);
  }
  const { presses, arms, longTasks, draws, onsets } = await game.log();
  const status = await game.status();
  await game.close();

  const greens = draws.filter(({ color }) => color === GREEN);
  const reactions = presses.filter((_, i) => i % 2 === 1);
  if (
    !status.startsWith(`trial ${trials}/`) ||
    [arms, greens, onsets, reactions].some(({ length }) => length !== trials)
  )
    throw new Error(
      `${status}: ${arms.length} arms, ${greens.length} greens, ${onsets.length} onsets, ${reactions.length} reactions`,
    );
  return {
    trials,
    pressDelay: summary(reactions.map(({ at, timeStamp }) => at - timeStamp)),
    greenAfterDeadline: summary(greens.map(({ at }, i) => at - arms[i].deadline)),
    greenFrameToOnset: summary(onsets.map((onset, i) => onset - greens[i].frame)),
    greenDrawToOnset: summary(onsets.map((onset, i) => onset - greens[i].at)),
    longTasks: longTasks.filter(({ startTime, duration }) =>
      arms.some(
        ({ at }, i) =>
          startTime < reactions[i].at && startTime + duration > at,
      ),
    ),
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
