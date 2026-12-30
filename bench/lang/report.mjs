import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { replaceSection } from "../lib/results.mjs";
import { summarize } from "../lib/stats.mjs";

const refreshMs = 1000 / 60;
const titles = {
  blood: "Blood",
  rust: "Rust (the shipped file)",
  c: "C",
  wat: "WebAssembly text, by hand",
  js: "JavaScript",
  "store-wasm": "only the calls, WebAssembly",
  "store-js": "only the calls, JavaScript",
};

const { values: options } = parseArgs({
  options: {
    data: {
      type: "string",
      default: fileURLToPath(new URL("../data/lang.json", import.meta.url)),
    },
    print: { type: "boolean", default: false },
  },
});

const data = JSON.parse(readFileSync(options.data, "utf8"));
const builds = JSON.parse(
  readFileSync(new URL("builds.json", import.meta.url), "utf8"),
);
const whole = (value) => Math.round(value).toLocaleString("en-US");
const nsPerPair = (ms) => (ms * 1e6) / data.rounds;
const medianOf = (values) => summarize(values).median;
const range = (values, digits) =>
  [Math.min(...values), Math.max(...values)]
    .map((value) => value.toFixed(digits))
    .join(" to ");

const rows = Object.keys(titles).map((name) => {
  const timesOf = (mix) =>
    data.runs
      .filter((run) => run.name === name && run.mix === mix)
      .map((run) => run.timesMs);
  const presses = timesOf("presses");
  const { median, sd } = summarize(presses.flat());
  const startMedians = presses.map(medianOf);
  return {
    name,
    median,
    sd,
    pairNs: nsPerPair(median),
    quietNs: nsPerPair(medianOf(timesOf("quiet").flat())),
    moveNs: nsPerPair(Math.max(...startMedians) - Math.min(...startMedians)),
  };
});

const table = [
  [
    "version",
    "tool",
    "size (bytes)",
    `${whole(data.rounds)} pairs, median (ms)`,
    "SD (ms)",
    "one pair (ns)",
    "one pair, no presses (ns)",
  ],
  ["---", "---", "---:", "---:", "---:", "---:", "---:"],
  ...rows.map(({ name, median, sd, pairNs, quietNs }) => {
    const { tool, bytes } = builds[name] ?? { tool: "-", bytes: "-" };
    const times = [median, sd, pairNs, quietNs].map((value) =>
      value.toFixed(2),
    );
    return [titles[name], tool, bytes, ...times];
  }),
]
  .map((cells) => `| ${cells.join(" | ")} |`)
  .join("\n");

const machines = rows.filter(({ name }) => builds[name]);
const pairs = machines.map(({ pairNs }) => pairNs);
const quietPairs = machines.map(({ quietNs }) => quietNs);
const move = Math.max(...machines.map(({ moveNs }) => moveNs));
const [startPresses, endPresses] = ["startMs", "endMs"].map((field) =>
  machines.map(({ name }) =>
    medianOf(
      data.firstTrials
        .filter((trial) => trial.name === name)
        .map((trial) => trial[field]),
    ),
  ),
);
const share = Number((refreshMs / Math.max(...startPresses)).toPrecision(2));
const { presses, delays } = data.counts.presses;

const text = `## Languages

The page keeps its state in a small machine that is written in Rust and
compiled to WebAssembly. The same machine was also written in Blood, in C, in
WebAssembly text and in JavaScript. The page used the Blood version before this
comparison. \`check.mjs\` gives all five the same inputs and stops at the first
output that differs.

For the times, Chrome calls \`update\` and then \`on_action\` ${whole(data.rounds)} times in a
row, with a time that grows. \`on_action\` gets 1 (a press) in ${whole(presses)} of these rounds
and 0 in the others, always in the same pattern. Every state of the machine
occurs, and ${whole(delays)} rounds draw a new random delay, each with at least two
logarithms. A second loop has no presses, so it never draws a delay. Chrome was
started ${data.starts} times. After each start, and ${data.warmups} runs to warm up, each version ran
each loop ${data.repeats} times, in an order that was shuffled for every repeat.

\`\`\`sh
cd bench
npm ci
node lang/check.mjs
node lang/time.mjs
node lang/report.mjs
\`\`\`

These commands use the compiled files in \`lang/\` and the shipped \`reaction.wasm\`. To compile them again, first run
\`npm ci\` in the root of the repository, which installs esbuild. Then run
\`node lang/build.mjs\` in \`bench/\`. It needs clang, wasm-ld, wat2wasm and rustc with the
target \`wasm32-unknown-unknown\`. It does not compile the Blood version. For that,
run this in \`bench/lang/blood/\`:

\`\`\`sh
blood build reaction --target=wasm32 --emit=cdylib --opt=z --lto=full -o ../blood.wasm
\`\`\`

Blood, Rust and C were compiled for small size: Blood with \`--opt=z --lto=full\`,
Rust with \`opt-level=z\` and \`lto=fat\`, C with \`-Oz\`. The WebAssembly text was not
optimised. No file has a name or debug section. The size of the JavaScript
version is its size after esbuild has minified it.

Browser: ${data.chrome}, ${data.date.slice(0, 10)}. A pair is one call of
\`update\` and one call of \`on_action\`. The last two rows call functions that only
store their argument, so they show the cost of the loop and the calls.

${table}

The average pair takes ${range(pairs, 1)} ns with presses and ${range(quietPairs, 1)} ns
without them, depending on the version. These are averages over the rounds of a
loop, so the order of the versions can change with the number of presses and new
delays. The median of one version moved by up to ${move.toFixed(1)} ns from one
start of Chrome to another, so smaller differences do not count.

These are times after a warm-up. A real trial calls the machine only a few times,
so it was also timed cold: one trial in a new Chrome, ${data.starts} times for each version. The
press that starts the trial took ${range(startPresses, 3)} ms and the press that ends it
${range(endPresses, 3)} ms (medians of the versions; the clock has steps of 0.005 ms).
One refresh of a 60 Hz screen lasts ${refreshMs.toFixed(1)} ms, about ${whole(share)} times as long as the
slowest of these medians, so the language makes no difference that a reaction
time could show.
`;

if (options.print) console.log(text);
else replaceSection("lang", text);
