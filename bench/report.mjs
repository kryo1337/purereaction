import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { liveTrialLimit } from "./lib/ledger.mjs";
import { readRecords } from "./lib/records.mjs";
import { summarize } from "./lib/stats.mjs";

const dropLimitMs = 0.2;
const dataDir = fileURLToPath(new URL("./data/", import.meta.url));
const resultsFile = new URL("./RESULTS.md", import.meta.url);

const sections = {
  before: {
    title: "Before any change",
    commands: [
      "node run.mjs --plan before",
      "node report.mjs --section before",
    ],
  },
};

function derive(record, shownLater) {
  const { key, attempt, trial, target, input, run, robot, page } = record;
  const place = { target, input, run };
  const shown = page?.shown ?? shownLater.get(`${key} ${attempt} ${trial}`);
  const reason =
    record.reason ?? (shown == null ? "session not finished" : null);
  if (reason) return { ...place, reason };
  const green = robot.greenNs / 1e6;
  const onMonotonic = (pageTime) => pageTime + record.navigationStartMs;
  const elapsed = (robot.sendBeforeNs - robot.greenNs) / 1e6;
  const values = { result: shown - elapsed };
  if (page.exact != null) values.exact = page.exact - elapsed;
  if (page.onsetMs != null) values.onset = onMonotonic(page.onsetMs) - green;
  else if (page.wallOnsetMs != null) {
    values.onset = page.wallOnsetMs + record.wallOffsetMs - green;
  }
  if (page.deadlineMs != null) {
    values.draw = green - onMonotonic(page.deadlineMs);
  }
  const gaps = [robot.transitionGapNs, robot.overshootNs];
  return {
    ...place,
    values,
    dropped: Math.max(...gaps) / 1e6 > dropLimitMs,
    dropStrict: robot.dropStrict,
    shownInState: page.shownFrom === "page state",
    onsetFromDate: page.onsetMs == null && page.wallOnsetMs != null,
    source: page.source,
    roundsToShown: page.exact == null ? null : Math.round(page.exact) === shown,
  };
}

function groupTrials(records) {
  const shownLater = new Map(
    records
      .filter(({ kind }) => kind === "shown")
      .map(({ key, attempt, trial, shown }) => [
        `${key} ${attempt} ${trial}`,
        shown,
      ]),
  );
  const groups = new Map();
  for (const { target, inputs } of records[0].runs) {
    for (const input of [...new Set(inputs)].sort()) {
      const name = `${target} | ${input === "space" ? "Space" : input}`;
      if (!groups.has(name)) groups.set(name, { target, input, trials: [] });
    }
  }
  const trials = records
    .filter(({ kind }) => kind === "trial")
    .map((record) => derive(record, shownLater));
  for (const group of groups.values()) {
    group.trials = trials.filter(
      ({ target, input }) => target === group.target && input === group.input,
    );
  }
  return new Map([...groups].sort(([a], [b]) => a.localeCompare(b)));
}

function table(head, rows) {
  const align = head.map((_, i) => (i < 2 ? "---" : "---:"));
  return [head, align, ...rows]
    .map((cells) => `| ${cells.join(" | ")} |`)
    .join("\n");
}

const isKept = ({ reason, dropped }) => !reason && !dropped;

function countTable(groups) {
  const rows = [...groups].map(([name, { trials }]) => {
    const complete = trials.filter(({ reason }) => !reason);
    const counts = [
      new Set(trials.map(({ run }) => run)).size,
      trials.length,
      trials.length - complete.length,
      complete.filter(({ dropped }) => dropped).length,
      trials.filter(isKept).length,
      complete.filter(({ dropStrict }) => dropStrict).length,
    ];
    return [name, ...counts];
  });
  return table(
    [
      "page",
      "input",
      "runs",
      "trials",
      "failed",
      "dropped",
      "kept",
      "strict rule would drop",
    ],
    rows,
  );
}

function metricTable(groups, metric) {
  const rows = [...groups].map(([name, { trials }]) => {
    const complete = trials.filter(({ values }) => values?.[metric] != null);
    const kept = complete.filter(isKept);
    const missing = trials.length - complete.length;
    const counts = [kept.length, complete.length - kept.length, missing];
    if (kept.length < 2) return [name, "-", "-", "-", ...counts, "-"];
    const valuesOf = (list) => list.map(({ values }) => values[metric]);
    const { median, sd, p95 } = summarize(valuesOf(kept));
    const runs = [...new Set(kept.map(({ run }) => run))].sort((a, b) => a - b);
    const runMedians = runs.map((run) =>
      summarize(
        valuesOf(kept.filter((trial) => trial.run === run)),
      ).median.toFixed(2),
    );
    const cells = [median, sd, p95].map((value) => value.toFixed(2));
    return [name, ...cells, ...counts, runMedians.join(", ")];
  });
  return table(
    [
      "page",
      "input",
      "median",
      "SD",
      "p95",
      "n",
      "dropped",
      "no value",
      "median of each run",
    ],
    rows,
  );
}

function describeFailures(groups, records) {
  const counts = new Map();
  const add = (text) => counts.set(text, (counts.get(text) ?? 0) + 1);
  for (const { target, input, trials } of groups.values()) {
    for (const { reason } of trials) {
      if (reason) add(`${target}, ${input}, trial: ${reason}`);
    }
  }
  for (const { kind, status, key, reason } of records) {
    if (kind === "run-end" && status === "failed") add(`run ${key}: ${reason}`);
  }
  if (!counts.size) return "No trial and no run failed.";
  const lines = [...counts].map(([text, count]) => `- ${count} x ${text}`);
  return ["Failed trials and runs:", "", ...lines].join("\n");
}

function describeRounding(groups) {
  const compared = [...groups.values()]
    .flatMap(({ trials }) => trials)
    .filter(({ roundsToShown }) => roundsToShown != null);
  const equal = compared.filter(({ roundsToShown }) => roundsToShown).length;
  return `In ${equal} of ${compared.length} trials with an exact value, that value rounds to the number the page shows.`;
}

function describePoints(records) {
  const points = new Set();
  for (const { kind, robot } of records) {
    if (kind !== "trial" || !robot?.sample) continue;
    const [sample, press] = [robot.sample, robot.press].map(
      ([x, y]) => `x ${x}, y ${y}`,
    );
    points.add(`watches the screen pixel at ${sample} and presses at ${press}`);
  }
  if (!points.size) return "";
  return ` The robot ${[...points].join(" or ")}${points.size === 1 ? ", on every page" : ""}.`;
}

function countByPage(groups, property) {
  return [...Map.groupBy(groups.values(), ({ target }) => target)]
    .map(([target, sameTarget]) => [
      target,
      sameTarget
        .flatMap(({ trials }) => trials)
        .filter((trial) => trial[property]).length,
    ])
    .filter(([, count]) => count);
}

function describeShownSource(groups) {
  const counts = countByPage(groups, "shownInState");
  if (!counts.length) return "";
  const pages = counts.map(([target, count]) => `${count} on ${target}`);
  return `Some trials end a session of the page, and then the page shows only the average (${pages.join(", ")}). The number of such a trial comes from the state of the page: it is the whole number that goes into the average.`;
}

function describeDateOnset(groups) {
  const pages = countByPage(groups, "onsetFromDate").map(([target]) => target);
  if (!pages.length) return "";
  return `Pages that take this time from \`Date\` (${pages.join(", ")}) give whole milliseconds, always cut down. Their onset error reads 0.5 ms too early on average. The result error does not have this shift, because the press is cut down too.`;
}

function describeSources(groups) {
  const lines = [...groups].flatMap(([name, { trials }]) => {
    const known = trials.filter(({ source }) => source);
    if (!known.length) return [];
    const counts = [...Map.groupBy(known, ({ source }) => source)].map(
      ([source, { length }]) => `${length} x ${source}`,
    );
    return [`- ${name.replace(" | ", ", ")}: ${counts.join(", ")}`];
  });
  if (!lines.length) return "";
  return ["Where the pages took this time from:", "", ...lines].join("\n");
}

const paragraphs = (...texts) => texts.filter(Boolean).join("\n\n");

function buildReport(records, { title, commands }) {
  const groups = groupTrials(records);
  const [plan] = records;
  const chrome = records.find(({ kind }) => kind === "run-start")?.chrome;
  return `## ${title}

Measured from ${plan.date.slice(0, 16).replace("T", " ")} UTC with ${chrome}. To measure and to write this section again:

\`\`\`sh
cd bench
npm ci
${commands.join("\n")}
\`\`\`

\`run.mjs\` never overwrites a data file: move the old one away first. After a stop, the same command goes on where it stopped. The robot may make at most ${liveTrialLimit} trials on each live site in total, counted in \`data/live-ledger.json\`. Used trials cannot be measured again: with the old data file moved away, the runs that have trials in the ledger are recorded as failed, without new trials. Commit the ledger together with the data file right after a run.

A run is a new Chrome with a new profile, one page load, 2 s of rest and then the trials. The robot starts a trial, waits for green, waits 200 ms plus a random 0 to 16.7 ms and presses. It starts and presses with the same input.${describePoints(records)} The runs of all pages take turns, in an order shuffled with seed ${plan.seed}. A run that stops early goes on in a new Chrome. Raw trials: \`data/${plan.name}.jsonl\`.

All values are in ms. "Green" is the time the robot saw the green pixel and "send" the time it sent the press.

- **median**, **SD**: of the kept trials. **p95**: 95th percentile of the absolute value.
- **n**: kept trials. **dropped**: complete trials left out because the robot itself was over ${dropLimitMs} ms late, at the colour change or at the press. **no value**: failed trials, and pages that do not give this value.
- **median of each run**: shows how stable the result is.
- **strict rule would drop**: complete trials with any pause of the robot over ${dropLimitMs} ms, also where it does no harm. This rule is not used.

${countTable(groups)}

${describeFailures(groups, records)}

### Result error

The number the page shows minus (send - green). Above 0 the page shows too much time, below 0 too little.

${paragraphs(describeShownSource(groups), metricTable(groups, "result"))}

### Exact result error

The same with the value the page has before rounding. Pages that only work with whole milliseconds have no such value.

${metricTable(groups, "exact")}

${describeRounding(groups)}

### Onset error

The time the page takes as the start of green, minus green. Below 0 the page starts its clock too early.

${paragraphs(describeDateOnset(groups), metricTable(groups, "onset"), describeSources(groups))}

### Draw latency

Green minus the moment the page had planned for green.

${metricTable(groups, "draw")}
`;
}

function replaceSection(name, text) {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const results = readFileSync(resultsFile, "utf8");
  const from = results.indexOf(start);
  const to = results.indexOf(end);
  if (from < 0 !== to < 0 || to < from) {
    throw new Error(`the ${name} markers in RESULTS.md are damaged`);
  }
  const section = `${start}\n\n${text}\n${end}`;
  const next =
    from < 0
      ? `${results.trimEnd()}\n\n${section}\n`
      : results.slice(0, from) + section + results.slice(to + end.length);
  writeFileSync(resultsFile, next);
}

const { values: options } = parseArgs({
  options: {
    section: { type: "string" },
    data: { type: "string" },
    out: { type: "string" },
  },
});

if (Boolean(options.section) === Boolean(options.data)) {
  throw new Error("give either --section or --data");
}
if (options.section) {
  const section = sections[options.section];
  if (!section) throw new Error(`unknown section ${options.section}`);
  const file = `${dataDir}${options.section}.jsonl`;
  if (!existsSync(file)) throw new Error(`${file} is missing: measure first`);
  const text = buildReport(readRecords(file), section);
  replaceSection(options.section, text);
  console.log(text);
} else {
  const records = readRecords(resolve(options.data));
  const text = buildReport(records, {
    title: `Data file ${records[0].name}`,
    commands: [`node report.mjs --data ${options.data}`],
  });
  if (options.out) writeFileSync(resolve(options.out), text);
  console.log(text);
}
