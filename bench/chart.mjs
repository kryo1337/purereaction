import { readFileSync, writeFileSync } from "node:fs";
import { readRecords } from "./lib/records.mjs";
import { summarize } from "./lib/stats.mjs";
import { groupTrials, isKept } from "./lib/trials.mjs";

const here = (path) => new URL(path, import.meta.url);

const PAGES = [
  { label: "humanbenchmark", name: "Human Benchmark" },
  { label: "freescreentest", name: "FreeScreenTest" },
  { label: "page", name: "pureReaction", isOurs: true },
];
const RATES = [
  { file: "real-60", hz: 60 },
  { file: "real-240", hz: 240 },
  { file: "real-540", hz: 540 },
];

const WIDTH = 1200;
const LEFT = 330;
const RIGHT = 1010;
const FROM = -2;
const SPAN = 34;
const SCALE = (RIGHT - LEFT) / SPAN;
const BIN = 0.25;
const PITCH = 3.4;
const TOP = 178;
const ROW = 46;
const GAP = 20;
const BLOCK = PAGES.length * ROW;
const BOTTOM = TOP + RATES.length * BLOCK + (RATES.length - 1) * GAP;
const HEIGHT = BOTTOM + 126;
const MIDDLE = WIDTH / 2;

function readRate({ file, hz }) {
  const records = readRecords(here(`./data/${file}.jsonl`));
  const groups = [...groupTrials(records).values()];
  const start = records.find(({ kind }) => kind === "run-start");
  const [{ robot }] = records.filter(
    ({ kind, robot }) => kind === "trial" && robot,
  );
  return {
    hz,
    refreshMs: robot.refreshNs / 1e6,
    chrome: start.chrome.replace(/\/(\d+).*/, " $1"),
    rows: PAGES.map((page) => ({
      ...page,
      errors: groups
        .filter((group) => group.label === page.label)
        .flatMap((group) => group.trials.filter(isKept))
        .map((trial) => trial.values.atRefresh)
        .filter((error) => error != null),
    })),
  };
}

const signed = (value, digits = 1) =>
  (value < 0 ? "−" : "+") + Math.abs(value).toFixed(digits);
const x = (ms) => LEFT + (ms - FROM) * SCALE;
const topOf = (block) => TOP + block * (BLOCK + GAP);

function drawRow(row, top) {
  const { errors } = row;
  const { median, sd } = summarize(errors);
  const middle = top + ROW / 2;
  const bins = new Map();
  for (const error of errors) {
    const bin = Math.round(error / BIN);
    bins.set(bin, (bins.get(bin) ?? 0) + 1);
  }
  const tallest = Math.max(...bins.values());
  const pitch = Math.min(PITCH, (ROW - 8) / tallest);
  const dots = [...bins]
    .flatMap(([bin, count]) =>
      Array.from({ length: count }, (_, i) => {
        const cx = x(bin * BIN).toFixed(1);
        const cy = (middle + (i - (count - 1) / 2) * pitch).toFixed(1);
        return `<circle cx="${cx}" cy="${cy}" r="1.5"/>`;
      }),
    )
    .join("");
  return `
    <g class="${row.isOurs ? "ours" : "other"}">
      <text class="name" x="${LEFT - 24}" y="${middle + 6}" text-anchor="end">${row.name}</text>
      <g class="dots">${dots}</g>
      <line class="median" x1="${x(median)}" x2="${x(median)}" y1="${top + 5}" y2="${top + ROW - 5}"/>
      <text class="value" x="${RIGHT + 24}" y="${middle + 7}">${signed(median)}<tspan class="unit" dx="5">ms</tspan></text>
      <text class="note" x="${RIGHT + 122}" y="${middle + 6}">SD ${sd.toFixed(1)}</text>
    </g>`;
}

function drawBlock(rate, block) {
  const top = topOf(block);
  return `
    <rect class="frame" x="${LEFT}" y="${top}" width="${RIGHT - LEFT}" height="${BLOCK}"/>
    <text class="rate" x="56" y="${top + BLOCK / 2 + 2}">${rate.hz}<tspan class="unit" dx="6">Hz</tspan></text>
    <text class="note" x="56" y="${top + BLOCK / 2 + 26}">a refresh every ${rate.refreshMs.toFixed(1)} ms</text>
    ${rate.rows.map((row, index) => drawRow(row, top + index * ROW)).join("")}`;
}

const rates = RATES.map(readRate);
const { chrome } = rates[0];
const counts = rates.flatMap(({ rows }) =>
  rows.map(({ errors }) => errors.length),
);
const clicks = `${Math.min(...counts)} to ${Math.max(...counts)}`;
const ticks = [0, 10, 20, 30];
const grid = ticks
  .map(
    (ms) => `
    ${rates.map((_, block) => `<line class="${ms ? "grid" : "zero"}" x1="${x(ms)}" x2="${x(ms)}" y1="${topOf(block)}" y2="${topOf(block) + BLOCK}"/>`).join("")}
    <text class="tick" x="${x(ms)}" y="${BOTTOM + 26}" text-anchor="middle">${ms ? signed(ms, 0) + " ms" : "exact"}</text>`,
  )
  .join("");

const font = readFileSync(here("../fonts/oxanium.woff2"), "base64");
const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Result error of browser reaction tests</title>
<style>
  @font-face {
    font-family: Oxanium;
    src: url("data:font/woff2;base64,${font}") format("woff2");
    font-weight: 400 700;
  }
  html, body { margin: 0; background: #0b0c0f; }
  svg { display: block; font-family: Oxanium, system-ui, sans-serif; font-variant-numeric: tabular-nums; }
  .brand { font-size: 19px; fill: #a3a9b2; letter-spacing: 0.02em; }
  .brand tspan { fill: #e8eaed; font-weight: 600; }
  .title { font-size: 34px; font-weight: 600; fill: #e8eaed; }
  .sub { font-size: 17px; fill: #a3a9b2; }
  .name { font-size: 19px; fill: #a3a9b2; }
  .ours .name { fill: #e8eaed; font-weight: 600; }
  .note, .tick, .foot { font-size: 14px; fill: #878e98; }
  .side { font-size: 13px; fill: #878e98; letter-spacing: 0.16em; }
  .rate { font-size: 34px; font-weight: 700; fill: #e8eaed; }
  .value { font-size: 24px; font-weight: 700; fill: #e8eaed; }
  .unit { font-size: 15px; font-weight: 400; fill: #a3a9b2; }
  .other .dots { fill: #878e98; }
  .ours .dots { fill: #9d7cff; }
  .median { stroke: #e8eaed; stroke-width: 2; }
  .grid { stroke: #262a31; }
  .zero { stroke: #3a404b; stroke-width: 2; }
  .frame { fill: #15171c; stroke: #262a31; }
</style>
<svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Result error of three browser reaction tests at 60, 240 and 540 Hz">
  <text class="brand" x="${MIDDLE}" y="44" text-anchor="middle"><tspan>pure</tspan>Reaction</text>
  <text class="title" x="${MIDDLE}" y="96" text-anchor="middle">How far is the number on screen from the real reaction?</text>
  <text class="sub" x="${MIDDLE}" y="128" text-anchor="middle">A robot clicks a fixed time after the screen turns green. One dot is one click: what the page showed minus what really happened.</text>
  <text class="side" x="${x(0)}" y="${TOP - 14}">SHOWS MORE THAN REAL →</text>
  ${rates.map(drawBlock).join("")}
  ${grid}
  <text class="foot" x="${MIDDLE}" y="${BOTTOM + 62}" text-anchor="middle">${chrome} on Linux (Wayland, GeForce RTX 5070 Ti), one 2560×1440 monitor set to each refresh rate. ${clicks} clicks per row.</text>
  <text class="foot" x="${MIDDLE}" y="${BOTTOM + 84}" text-anchor="middle">Real starts at the screen refresh that first shows green, as the graphics driver reports it. The delay of the panel and of a real mouse is not in these numbers.</text>
  <text class="foot" x="${MIDDLE}" y="${BOTTOM + 106}" text-anchor="middle">Method and raw data: github.com/kryo1337/purereaction/tree/master/bench</text>
</svg>
</html>
`;

writeFileSync(here("./chart.html"), html);
for (const { hz, rows } of rates) {
  for (const { name, errors } of rows) {
    const { median, sd, n } = summarize(errors);
    console.log(
      `${hz} Hz, ${name}: ${signed(median, 2)} ms, SD ${sd.toFixed(2)}, n ${n}`,
    );
  }
}
