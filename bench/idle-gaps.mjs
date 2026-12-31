import { mkdir, readFile, writeFile } from "node:fs/promises";
import { withCleanup } from "./lib/bench.mjs";
import { startDisplay } from "./lib/display.mjs";
import { robotCpu } from "./lib/process.mjs";
import { startRobot } from "./lib/robot.mjs";

const dataDir = new URL("./data/", import.meta.url);
const dataFile = new URL("idle-gaps.jsonl", dataDir);
const tableFile = new URL("idle-gaps-table.md", dataDir);

const rounds = 4;
const trialsPerRound = 10;
const trialMs = 2000;
const limitNs = 200000;

const variants = {
  "real-time priority, limit lifted (used)": {},
  "real-time priority, kernel limit left on": { liftThrottle: false },
  "ordinary priority": { priority: 0, liftThrottle: false },
};

async function readStolenMs() {
  const text = await readFile("/proc/stat", "utf8");
  const line = text
    .split("\n")
    .find((entry) => entry.startsWith(`cpu${robotCpu} `));
  return Number(line.split(/\s+/)[8]) * 10;
}

async function measure() {
  const records = [];
  for (let round = 0; round < rounds; round++) {
    for (const [variant, settings] of Object.entries(variants)) {
      await withCleanup(async (own) => {
        const display = await startDisplay(own);
        const robot = await startRobot(display, round, own, settings);
        const { colour } = await robot.pixel(640, 360);
        for (let i = 0; i < trialsPerRound; i++) {
          const stolenBefore = await readStolenMs();
          const trial = await robot.trial({
            id: `${round}-${i}`,
            press: [100, 100],
            sample: [640, 360],
            wait: colour,
            go: "20c040",
            timeoutMs: trialMs,
          });
          if (trial.status !== "no_go_colour") {
            throw new Error(`unexpected status ${trial.status}`);
          }
          const stolenMs = (await readStolenMs()) - stolenBefore;
          records.push({ variant, stolenMs, robot: trial });
        }
      });
      console.log(`round ${round + 1} of ${rounds}: ${variant}`);
    }
  }
  await mkdir(dataDir, { recursive: true });
  const lines = records.map((record) => JSON.stringify(record));
  await writeFile(dataFile, `${lines.join("\n")}\n`);
}

function buildTable(records) {
  const rows = Object.keys(variants).map((variant) => {
    const trials = records.filter((record) => record.variant === variant);
    const gaps = trials.map(({ robot }) =>
      robot.gapsOverLimit.map(([, length]) => length),
    );
    const hit = gaps.filter((lengths) => lengths.length).length;
    const lengths = gaps.flat();
    const perSecond = lengths.length / ((trials.length * trialMs) / 1000);
    const total = lengths.reduce((sum, length) => sum + length, 0) / 1e6;
    const stolen = trials.reduce((sum, { stolenMs }) => sum + stolenMs, 0);
    const longest = Math.max(limitNs, ...lengths) / 1e6;
    return `| ${variant} | ${hit} of ${trials.length} | ${perSecond.toFixed(2)} | ${longest.toFixed(3)} | ${total.toFixed(0)} | ${stolen} |`;
  });
  return [
    `| robot process | ${trialMs / 1000} s trials with a gap over 0.2 ms | such gaps per second | longest gap | sum of such gaps | time taken by the host |`,
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...rows,
  ].join("\n");
}

if (!process.argv.includes("--table")) await measure();
const text = await readFile(dataFile, "utf8");
const table = buildTable(text.trim().split("\n").map(JSON.parse));
await writeFile(tableFile, `${table}\n`);
console.log(table);
