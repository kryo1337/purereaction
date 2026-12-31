import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildComparison } from "./lib/comparison.mjs";
import { liveTrialLimit } from "./lib/ledger.mjs";
import { readRecords } from "./lib/records.mjs";
import { replaceSection } from "./lib/results.mjs";
import { summarize, table } from "./lib/stats.mjs";
import {
  dropLimitMs,
  gridFlips,
  groupTrials,
  isKept,
  labelOf,
} from "./lib/trials.mjs";

const dataDir = fileURLToPath(new URL("./data/", import.meta.url));

const realRates = [
  {
    hz: 60,
    without: [8.73, 9.34, 9.03],
    withRobot: [8.99, 8.91, 9.26],
    latency: [0.18, 0.24],
  },
  {
    hz: 240,
    without: [4.78, 3.78, 3.91],
    withRobot: [6.27, 5.54, 6.31],
    latency: [0.17, 0.21],
    note: `At this refresh rate the delay comes in steps of one refresh, about 2.6, 6.3 and 10 ms, and the share of each step changes from run to run. The robot may shift that share: its runs were about 2 ms slower here. The result errors of Human Benchmark and FreeScreenTest contain this delay, so they may be that much too high. The result error of the finished page does not contain it.`,
  },
  {
    hz: 540,
    without: [11.03, 10.67, 11.44],
    withRobot: [11.23, 11.54, 11.32],
    latency: [0.06, 0.12],
    note: `The delay also changes between sessions: this measurement was 2 ms faster than both kinds of runs. The result errors of Human Benchmark and FreeScreenTest contain this delay and change with it.`,
  },
];

const realTitle = (hz) => `On a real screen at ${hz} Hz`;

const realIntro = `Human Benchmark, FreeScreenTest and the finished page, measured on a desktop instead of the virtual screen: Chrome as a native Wayland window, fullscreen on a real monitor, composited by the GPU. Only the left mouse button is used, because Human Benchmark takes no key. The same monitor was set to 60, 240 and 540 Hz, one section for each.

The machine:

- CPU: AMD Ryzen 7 9850X3D
- GPU: NVIDIA GeForce RTX 5070 Ti, driver 620.85.02 with the open kernel modules
- Monitor: ASUS PG27AQWP-G on DisplayPort, 2560x1440, variable refresh rate off
- Linux 7.3.11, Hyprland 0.57.2 with Aquamarine 0.16.0, no tearing, no direct scanout

The robot is another program here, \`robot-wl/\`, written in Rust. It asks the compositor for a copy of one pixel (wlr-screencopy) with a request that is only answered when the screen is drawn anyway. So the robot does not make the compositor draw. Green is the time that the compositor puts on the first green copy: the moment right after it handed that frame to the graphics driver. The robot presses through a virtual pointer (zwlr_virtual_pointer_v1).

Two things to know before reading the numbers:

- **Green is the handover, not the light.** The driver shows a frame at the next refresh after the handover, so green lights up between 0 and one refresh later (${realRates.map(({ hz }) => `${(1000 / hz).toFixed(1)} ms at ${hz} Hz`).join(", ")}). "From the handover to the refresh" estimates this wait for every trial, and "Result error at the refresh" adds it to the result error. The time that the panel needs after the refresh is in no number here.
- **The presentation time of Chrome is the handover too.** This driver reports a frame as shown when the display hardware has accepted it, mostly a fraction of a millisecond after the handover, and not at the refresh (\`nvidia_drm\` runs without vblank notification, its default). The finished page takes its onset from that time. So on this machine the page does not see the wait for the refresh: its result error is near 0 against the handover, and against the refresh it is that wait. With a driver that reports the time of the refresh, the page would contain the wait. That was not measured.

A robot that copies every refresh is easier to build, but it changes the result: the compositor then draws all the time, and the frames of Chrome reach the screen about two refreshes later. At 60 Hz the presentation time of the finished page then came 33 ms after its drawing frame, not 9 ms.`;

function realAbout({ hz, without, withRobot, latency, note }) {
  const [median, max] = latency.map((value) => value.toFixed(2));
  const list = (times) => times.map((time) => time.toFixed(2)).join(", ");
  const first = hz === realRates[0].hz;
  const intro = first
    ? realIntro
    : `The same measurement as in "${realTitle(realRates[0].hz)}", with the monitor at ${hz} Hz. The machine, the robot and what green means are described there.`;
  return (records) => `${intro}

Two checks at ${hz} Hz:

- **The robot and the delay of Chrome.** The finished page records the time of the frame in which it draws green and the presentation time of that frame. After the measurement, runs of 10 trials with the robot took turns with runs without it, where the page is clicked through the DevTools protocol (\`BENCH_BACKEND=wayland node control-real.mjs --runs 1\`). The medians of the delay between the two times were ${list(without)} ms without the robot and ${list(withRobot)} ms with it. In the measurement itself the median was ${drawToOnset(records).toFixed(2)} ms.${note ? ` ${note}` : ""}
- **The press.** Before the measurement the robot pressed 50 times on a surface of its own. The event arrived ${median} ms after the send in the median and ${max} ms at most.`;
}

function drawToOnset(records) {
  const times = records
    .filter(({ kind, page }) => kind === "trial" && page?.drawMs != null)
    .map(({ page }) => page.onsetMs - page.drawMs)
    .filter(Number.isFinite);
  return summarize(times).median;
}

const realMethod = (hz) => (records) =>
  `Set the monitor to ${hz} Hz and to scale 1 first: at a fractional scale Hyprland 0.57.2 opens a new capture session for every request. A run is a new Chrome with a new profile, one page load, 2 s of rest and then the trials. The robot starts a trial with a click, waits for green, waits 200 ms plus a random 0 to 16.7 ms and clicks. On Human Benchmark it declines the cookie dialog first.${describePoints(records)} A trial is dropped when the request of the robot was not yet waiting at the frame before green, because the robot may then have missed a frame, when a later copy of the pixel is not green, or when the press left over ${dropLimitMs} ms late. The strict rule is the same rule here. The live sites have a limit of ${liveTrialLimit} trials each for one data file, counted in \`data/live-ledger-${records[0].name}.json\`. The runs of all pages take turns, in an order shuffled with seed ${records[0].seed}. A run that was stopped is measured again from its start, and its trials from before the stop count as failed. Raw trials: \`data/${records[0].name}.jsonl\`. All values are in ms, and the words in the tables are the same as in "Before any change".`;

const realWait = (groups) => `### From the handover to the refresh

The time from green, the handover of the frame, to the next refresh of the screen. No result above contains it. After each trial the robot shows a few frames of its own back to back, and the driver reports those at the refresh. The refresh times of a trial are taken from them: the reports come up to about 1 ms late, so the earliest one counts. This makes the estimate good to about 0.5 ms. A frame that is handed over less than about 1 ms before a refresh can miss it, and then the real wait is one refresh longer than the estimate. A trial has no value when the robot got fewer than ${gridFlips + 1} such reports.

${metricTable(groups, "refresh")}

### Result error at the refresh

The result error plus that wait, trial by trial: the number the page shows minus the time from the refresh that first shows green to the send. This is the error against the screen, without the time the panel needs. The chart in the README shows these values.

${metricTable(groups, "atRefresh")}
`;

function realSections() {
  return Object.fromEntries(
    realRates.map((rate) => [
      `real-${rate.hz}`,
      {
        title: realTitle(rate.hz),
        about: realAbout(rate),
        commands: [
          `node run.mjs --backend wayland --plan real --out real-${rate.hz}`,
          `node report.mjs --section real-${rate.hz}`,
        ],
        method: realMethod(rate.hz),
        after: realWait,
      },
    ]),
  );
}

const sections = {
  before: {
    title: "Before any change",
    note: `The page \`current\` is the page as it was before this work (commit 36eb664), not the page of today.`,
  },
  variants: {
    title: "The three variants",
    about: `Three ways to show green and to find out when it was shown, all built from commit 5141e25:

- **variant-a**: the page draws green in the DOM on the first animation frame at or after the planned moment. It takes the start of green from the Element Timing presentation time of an element that it adds in that same frame.
- **variant-b**: a worker draws green on a canvas. The start of green is estimated: the time of the frame plus a pipeline delay that was measured on the main thread.
- **variant-c**: the main thread draws green on a canvas right at the planned moment, from a timer. The start of green is the time of the draw plus the part of that delay that comes after the draw. The canvas is 2D; variant-c-webgl does the same with WebGL.

The page \`current\` is measured again as a control. Its numbers should be close to those in "Before any change".

To try the three variants by hand, run \`PORT=3000 node server.mjs\` in the root of the repository and open \`http://localhost:3000/bench/variants/index.html?variant=a\`, or \`b\` or \`c\`. For variant-c-webgl, add \`&ctx=webgl\` to \`c\`.`,
  },
  load: {
    title: "With a busy main thread",
    about: `The same three variants as in "The three variants", but now other work blocks the main thread of the page around the planned moment of green. The work takes 30 ms: it begins 15 ms before that moment and ends 15 ms after it. A page may then show green late, but the number it shows should still be right, or the page should not record the trial.`,
  },
  page: {
    title: "The finished page",
    about: `The page of this repository as visitors get it, built from the files as they were at the time of the measurement. It is measured in the same way as the variants.`,
  },
  ...realSections(),
};

const mayRefuse = (records) =>
  records.some(({ page }) => page && "status" in page);

function countTable(groups, showsRefusals) {
  const rows = [...groups].map(([name, { trials }]) => {
    const complete = trials.filter(({ reason }) => !reason);
    const refused = trials.filter((trial) => trial.refused).length;
    const counts = [
      new Set(trials.map(({ run }) => run)).size,
      trials.length,
      ...(showsRefusals ? [refused] : []),
      trials.length - complete.length - refused,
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
      ...(showsRefusals ? ["not recorded by the page"] : []),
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

function listCounts(texts) {
  const counts = Map.groupBy(texts, (text) => text);
  return [...counts].map(([text, { length }]) => `- ${length} x ${text}`);
}

function describeFailures(groups, records) {
  const trials = [...groups.values()]
    .flatMap((group) => group.trials)
    .filter(({ reason, refused }) => reason && !refused)
    .map(({ label, input, reason }) => `${label}, ${input}, trial: ${reason}`);
  const runs = records
    .filter(({ kind, status }) => kind === "run-end" && status === "failed")
    .map(({ key, reason }) => `run ${key}: ${reason}`);
  const lines = listCounts([...trials, ...runs]);
  if (!lines.length) return "No trial and no run failed.";
  return ["Failed trials and runs:", "", ...lines].join("\n");
}

function describeRefusals(groups) {
  const refused = [...groups.values()]
    .flatMap(({ trials }) => trials)
    .filter((trial) => trial.refused)
    .map(({ label, input, reason }) => `${label}, ${input}: ${reason}`);
  if (!refused.length) return "The pages refused no trial.";
  return ["Trials not recorded by the page:", "", ...listCounts(refused)].join(
    "\n",
  );
}

function describeLoad(records) {
  const loaded = records.filter(({ kind, load }) => kind === "trial" && load);
  if (!loaded.length) return "";
  const rows = [...Map.groupBy(loaded, labelOf)]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, trials]) => {
      const ran = trials.filter(({ loadEndMs }) => loadEndMs != null);
      if (!ran.length) return [label, trials.length, 0, "-", "-", "-", "-"];
      const begins = ran.map(({ loadBeginMs }) => loadBeginMs);
      const ends = ran.map(({ loadEndMs }) => loadEndMs);
      const times = [
        summarize(begins).median,
        Math.max(...begins),
        summarize(ends).median,
        Math.min(...ends),
      ];
      const cells = times.map((value) => value.toFixed(2));
      return [label, trials.length, ran.length, ...cells];
    });
  const head = [
    "page",
    "trials",
    "with load",
    "begin, median",
    "latest begin",
    "end, median",
    "earliest end",
  ];
  return `When the main thread was really busy, as seen by the page itself. The times are relative to the planned moment of green; below 0 is before it.

${table(head, rows, 1)}`;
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
  return [...Map.groupBy(groups.values(), ({ label }) => label)]
    .map(([label, sameLabel]) => [
      label,
      sameLabel
        .flatMap(({ trials }) => trials)
        .filter((trial) => trial[property]).length,
    ])
    .filter(([, count]) => count);
}

function describeShownSource(groups) {
  const counts = countByPage(groups, "shownInState");
  if (!counts.length) return "";
  const pages = counts.map(([label, count]) => `${count} on ${label}`);
  return `Some trials end a session of the page, and then the page shows only the average (${pages.join(", ")}). The number of such a trial comes from the state of the page: it is the whole number that goes into the average.`;
}

function describeUnfinished(groups) {
  const counts = countByPage(groups, "shownFromExact");
  if (!counts.length) return "";
  const pages = counts.map(([label, count]) => `${count} on ${label}`);
  return `Some runs stopped before the page had a full list of results, because it refused too many trials. The number of the trials that it did record in these runs (${pages.join(", ")}) is the exact value of the page, rounded in the same way as the page does it.`;
}

function describeDateOnset(groups) {
  const pages = countByPage(groups, "onsetFromDate").map(([label]) => label);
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

function describeMethod(records) {
  const [plan] = records;
  return `\`run.mjs\` never overwrites a data file: move the old one away first. After a stop, the same command goes on where it stopped. The robot may make at most ${liveTrialLimit} trials on each live site in total, counted in \`data/live-ledger.json\`. Used trials cannot be measured again: with the old data file moved away, the runs that have trials in the ledger are recorded as failed, without new trials. Commit the ledger together with the data file right after a run.

A run is a new Chrome with a new profile, one page load, 2 s of rest and then the trials. The robot starts a trial, waits for green, waits 200 ms plus a random 0 to 16.7 ms and presses. It starts and presses with the same input.${describePoints(records)} The runs of all pages take turns, in an order shuffled with seed ${plan.seed}. A run that stops early goes on in a new Chrome. Raw trials: \`data/${plan.name}.jsonl\`.

All values are in ms. "Green" is the time the robot saw the green pixel and "send" the time it sent the press.

- **median**, **SD**: of the kept trials. **p95**: 95th percentile of the absolute value.
- **n**: kept trials. **dropped**: complete trials left out because the robot itself was over ${dropLimitMs} ms late, at the colour change or at the press. **no value**: failed trials, and pages that do not give this value.
- **median of each run**: shows how stable the result is.
- **strict rule would drop**: complete trials with any pause of the robot over ${dropLimitMs} ms, also where it does no harm. This rule is not used.`;
}

function describeMethodShortly(records) {
  const [plan] = records;
  return `The robot, a run, the limits and the words in the tables are the same as in "Before any change".${describePoints(records)} The runs of all pages take turns, in an order shuffled with seed ${plan.seed}. Raw trials: \`data/${plan.name}.jsonl\`. All values are in ms.`;
}

const refusalNote = `**not recorded by the page**: trials that the page refused, because it could not tell when green was shown. The page says so and does not count the trial. These trials are not failures of the bench. In the tables below they are part of "no value".`;

function buildReport(records, settings) {
  const { title, note, commands, method, after } = settings;
  const about =
    typeof settings.about === "function"
      ? settings.about(records)
      : settings.about;
  const groups = groupTrials(records);
  const [plan] = records;
  const chrome = records.find(({ kind }) => kind === "run-start")?.chrome;
  const showsRefusals = mayRefuse(records);
  return `## ${title}

${note ? `${note}\n\n` : ""}${about ? `${about}\n\n` : ""}Measured from ${plan.date.slice(0, 16).replace("T", " ")} UTC with ${chrome}. To measure and to write this section again:

\`\`\`sh
cd bench
npm ci
${commands.join("\n")}
\`\`\`

${method ? method(records) : about ? describeMethodShortly(records) : describeMethod(records)}

${paragraphs(
  showsRefusals && refusalNote,
  countTable(groups, showsRefusals),
  describeFailures(groups, records),
  showsRefusals && describeRefusals(groups),
  describeLoad(records),
)}

### Result error

The number the page shows minus (send - green). Above 0 the page shows too much time, below 0 too little.

${paragraphs(describeShownSource(groups), describeUnfinished(groups), metricTable(groups, "result"))}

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
${after ? `\n${after(groups)}` : ""}`;
}

const commandsFor = (section) => [
  `node run.mjs --plan ${section}`,
  `node report.mjs --section ${section}`,
];

function buildSection(name, folder) {
  if (name === "comparison") return buildComparison(folder);
  if (!sections[name]) throw new Error(`unknown section ${name}`);
  const file = `${folder}${name}.jsonl`;
  if (!existsSync(file)) throw new Error(`${file} is missing: measure first`);
  const settings = { commands: commandsFor(name), ...sections[name] };
  return buildReport(readRecords(file), settings);
}

function buildFromFile(file) {
  const records = readRecords(resolve(file));
  return buildReport(records, {
    title: `Data file ${records[0].name}`,
    commands: [`node report.mjs --data ${file}`],
  });
}

const { values: options } = parseArgs({
  options: {
    section: { type: "string" },
    data: { type: "string" },
    folder: { type: "string" },
    out: { type: "string" },
  },
});
const { section, data, folder, out } = options;

if (Boolean(section) === Boolean(data)) {
  throw new Error("give either --section or --data");
}
const text = data
  ? buildFromFile(data)
  : buildSection(section, folder ? `${resolve(folder)}/` : dataDir);
if (out) writeFileSync(resolve(out), text);
else if (section && !folder) replaceSection(section, text);
console.log(text);
