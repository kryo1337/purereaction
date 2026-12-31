import { existsSync } from "node:fs";
import { chooseWinner, describeChoice } from "./choice.mjs";
import { readRecords } from "./records.mjs";
import { summarize, table } from "./stats.mjs";
import { groupTrials, isKept, isWrong, wrongLimitMs } from "./trials.mjs";

const candidates = ["variant-a", "variant-b", "variant-c"];
const onlyCompared = "variant-c-webgl";

const sources = [
  { name: "before", needed: true },
  { name: "variants", needed: true, rename: { current: "current, control" } },
  { name: "load", needed: true },
  { name: "page", needed: false },
];

function readSources(folder) {
  const found = sources.map((source) => {
    const file = `${folder}${source.name}.jsonl`;
    return { ...source, file, exists: existsSync(file) };
  });
  const missing = found.filter(({ needed, exists }) => needed && !exists);
  if (missing.length) {
    const lines = missing.map(
      ({ name, file }) =>
        `${file} is missing: measure first with node run.mjs --plan ${name}`,
    );
    throw new Error(lines.join("\n"));
  }
  return found
    .filter(({ exists }) => exists)
    .map(({ name, file, rename = {} }) => ({
      name,
      groups: [...groupTrials(readRecords(file)).values()].map((group) => ({
        ...group,
        label: rename[group.label] ?? group.label,
      })),
    }));
}

const countOf = (trials, matches) => trials.filter(matches).length;

function summarizeMetric(trials, metric) {
  const values = trials
    .filter(isKept)
    .map((trial) => trial.values[metric])
    .filter((value) => value != null);
  return values.length < 2 ? null : summarize(values);
}

const show = (value) => (value == null ? "-" : value.toFixed(2));

function pageRow({ label, input, trials }) {
  const result = summarizeMetric(trials, "result");
  return [
    label,
    input === "space" ? "Space" : input,
    show(result?.median),
    show(result?.sd),
    show(result?.p95),
    show(summarizeMetric(trials, "onset")?.median),
    show(summarizeMetric(trials, "draw")?.median),
    countOf(trials, isKept),
    countOf(trials, ({ reason, dropped }) => !reason && dropped),
    countOf(trials, ({ refused }) => refused),
    countOf(trials, ({ reason, refused }) => reason && !refused),
    countOf(trials, isWrong),
  ];
}

function poolVariant(name, plain, loaded) {
  const trials = plain
    .filter(({ label }) => label === name)
    .flatMap((group) => group.trials);
  const keptLoaded = loaded
    .filter(({ label }) => label.startsWith(`${name}, `))
    .flatMap((group) => group.trials)
    .filter(isKept);
  const wrongLoaded = keptLoaded.length ? countOf(keptLoaded, isWrong) : null;
  const wrongPlain = countOf(trials, isWrong);
  return {
    name,
    ...summarizeMetric(trials, "result"),
    n: countOf(trials, isKept),
    wrongPlain,
    wrongLoaded,
    wrong: wrongPlain + (wrongLoaded ?? 0),
  };
}

const poolRow = ({ name, median, sd, p95, n, wrongPlain, wrongLoaded }) => [
  name === onlyCompared ? `${name} (not a candidate)` : name,
  show(median),
  show(sd),
  show(p95),
  n,
  wrongPlain,
  wrongLoaded ?? "-",
];

export function buildComparison(folder) {
  const measured = readSources(folder);
  const groupsOf = (wanted) =>
    measured.find(({ name }) => name === wanted).groups;
  const pool = (name) =>
    poolVariant(name, groupsOf("variants"), groupsOf("load"));
  const pooled = candidates.map(pool);
  const files = measured.map(({ name }) => `\`data/${name}.jsonl\``);
  return `## Comparison

The result error is the number the page shows minus the true time from the green pixel to the press. The smaller its absolute value and its SD, the better.

All of this was measured on one machine without a GPU and without a monitor (see "Machine"). Green is a pixel in the memory of a virtual screen, so the values can be different on a real display.

${table(
  [
    "page",
    "input",
    "result error median",
    "SD",
    "p95",
    "onset error median",
    "draw latency median",
    "kept",
    "dropped",
    "not recorded",
    "failed",
    "wrong",
  ],
  measured.flatMap(({ groups }) => groups.map(pageRow)),
)}

All times are in ms. The words are explained in "Before any change". "Not recorded" counts the trials that the page itself refused, because it could not tell when green was shown. \`current\` is the page as it was before this work (commit 36eb664), not the page of today. "current, control" is the same page, measured again together with the variants. "-" means that there is no value.

This section is computed from ${files.join(", ")}. To write it again:

\`\`\`sh
cd bench
node report.mjs --section comparison
\`\`\`

### The choice

This rule was fixed before the measurement: "The winner has the smallest absolute median result error, over click and Space together. When two are within 0.5 ms of each other, the smaller SD wins. A variant that ever records a wrong result as valid loses."

A wrong result is a kept trial, with or without load, that the page recorded as valid and whose result error is over ${wrongLimitMs} ms, in either direction. That is half a refresh at 60 Hz. The median, SD, p95 and n below are from the trials without load.

${table(
  ["variant", "median", "SD", "p95", "n", "wrong plain", "wrong with load"],
  [...pooled, pool(onlyCompared)].map(poolRow),
  1,
)}

${describeChoice(chooseWinner(pooled))}
`;
}
