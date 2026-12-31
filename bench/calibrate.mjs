import {
  appendFile,
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { focusPage, viewportOnScreen, withBench } from "./lib/bench.mjs";
import { chromeFlags, monotonicClock } from "./lib/browser.mjs";
import { xvfbArgs } from "./lib/display.mjs";
import { startServer } from "./lib/server.mjs";
import { formatTable, summarize } from "./lib/stats.mjs";
import {
  findDisplayedFrame,
  findMark,
  parseTrace,
  traceCategories,
} from "./lib/trace.mjs";

const dataDir = new URL("./data/", import.meta.url);
const dataFile = new URL("calibration.jsonl", dataDir);
const partialFile = new URL("calibration.jsonl.partial", dataDir);
const tableFile = new URL("calibration-table.md", dataDir);
const pagesDir = new URL("./pages/", import.meta.url);

const settings = {
  seed: 20261230,
  plainTrials: 224,
  tracedTrials: 48,
  positionTrials: 24,
};

const colours = { wait: "c02020", go: "20c040" };

function planTrials() {
  const plan = [];
  const add = (count, describe) => {
    for (let i = 0; i < count; i++) {
      plan.push({ input: i % 2 ? "space" : "click", ...describe(i) });
    }
  };
  add(settings.plainTrials, (i) => ({
    phase: "plain",
    sampleAt: "middle",
    observe: Math.floor(i / 2) % 4 !== 3,
  }));
  add(settings.positionTrials * 2, (i) => ({
    phase: "position",
    sampleAt: Math.floor(i / 2) % 2 ? "bottom" : "top",
    observe: true,
  }));
  add(settings.tracedTrials, () => ({
    phase: "traced",
    sampleAt: "middle",
    observe: true,
  }));
  return plan;
}

function samplePoint(viewport, sampleAt) {
  const offsets = {
    top: 12,
    middle: Math.round(viewport.height / 2),
    bottom: viewport.height - 5,
  };
  return [
    Math.round(viewport.x + viewport.width / 2),
    viewport.y + offsets[sampleAt],
  ];
}

function describeTrace(buffer, index) {
  const events = parseTrace(buffer);
  const goMark = findMark(events, `bench-go-${index}`);
  return {
    status: goMark ? "ok" : "no_go_mark",
    startMark: findMark(events, `bench-start-${index}`),
    goMark,
    pressMark: findMark(events, `bench-press-${index}`),
    ...(goMark && findDisplayedFrame(events, goMark.ts)),
  };
}

async function openPage({ robot, chrome }, origin) {
  const { page } = chrome;
  await page.goto(`${origin}/calibrate.html`);
  await focusPage(robot, page);
  await sleep(1500);
  const clock = await monotonicClock(page);
  const isolated = await page.evaluate(() => crossOriginIsolated);
  if (!isolated) throw new Error("the page is not cross-origin isolated");
  return { clock, viewport: await viewportOnScreen(page) };
}

async function runTrial({ robot, chrome }, opened, plan, id) {
  const { page, browser } = chrome;
  const { viewport, clock } = opened;
  if (plan.phase === "traced") {
    await browser.startTracing(page, { categories: traceCategories });
  }
  await sleep(200 + Math.random() * 100);
  const robotLog = await robot.trial({
    id,
    input: plan.input,
    start: plan.input,
    press: [viewport.x + 200, viewport.y + 400],
    sample: samplePoint(viewport, plan.sampleAt),
    ...colours,
    timeoutMs: 5000,
    delayMs: 200,
    jitterMs: 16.7,
    observe: plan.observe ? 1 : 0,
  });
  await sleep(200);
  const pageLog = await page.evaluate(() => trials.at(-1) ?? null);
  const trial = {
    kind: "trial",
    phase: plan.phase,
    sampleAt: plan.sampleAt,
    navigationStartMs: clock.navigationStartMs,
    robot: robotLog,
    page: pageLog,
  };
  if (plan.phase === "traced") {
    const buffer = await browser.stopTracing();
    if (robotLog.status === "ok") {
      trial.trace = describeTrace(buffer, pageLog.index);
    }
  }
  return trial;
}

async function measure() {
  await mkdir(dataDir, { recursive: true });
  await writeFile(partialFile, "");
  const record = (entry) =>
    appendFile(partialFile, `${JSON.stringify(entry)}\n`);
  const server = await startServer(pagesDir);
  try {
    await withBench(settings.seed, async (bench) => {
      const { ready } = bench.robot;
      let opened = await openPage(bench, server.origin);
      await record({
        kind: "run",
        date: new Date().toISOString(),
        settings,
        chrome: bench.chrome.product,
        chromeFlags,
        xvfbArgs,
        viewport: opened.viewport,
        robot: ready,
        kernel: os.release(),
        cpu: os.cpus()[0].model,
        cpus: os.cpus().length,
      });
      await record({ kind: "clock", at: "start", ...opened.clock });
      const plan = planTrials();
      for (const [i, planned] of plan.entries()) {
        const trial = await runTrial(bench, opened, planned, String(i));
        await record(trial);
        if (trial.robot.status !== "ok" || !trial.page?.press) {
          console.log(`trial ${i}: ${trial.robot.status}, reloading the page`);
          opened = await openPage(bench, server.origin);
        }
        if ((i + 1) % 20 === 0)
          console.log(`${i + 1} of ${plan.length} trials`);
      }
      const clock = await monotonicClock(bench.chrome.page);
      await record({ kind: "clock", at: "end", ...clock });
    });
  } finally {
    await server.close();
  }
  await rename(partialFile, dataFile);
}

function derive({ phase, sampleAt, navigationStartMs, robot, page, trace }) {
  const ms = (ns) => ns / 1e6;
  const onMonotonic = (pageTime) => pageTime + navigationStartMs;
  const green = ms(robot.greenNs);
  const send = ms(robot.sendBeforeNs);
  const delivery = robot.deliveredNs && ms(robot.deliveredNs) - send;
  const transitionGap = ms(robot.transitionGapNs);
  const overshoot = ms(robot.overshootNs);
  const pressStamp = onMonotonic(page.press.timeStamp);
  return {
    phase,
    sampleAt,
    input: robot.input,
    observed: robot.observed,
    dropStrict: robot.dropStrict,
    dropNear: robot.dropNear,
    longestGap: ms(robot.longestGapNs),
    nearGap: ms(robot.nearGapNs),
    transitionGap,
    overshoot,
    delivery,
    robotError: delivery && transitionGap + overshoot + delivery,
    stampAfterSend: pressStamp - send,
    stampAfterServer: robot.serverMs && pressStamp - robot.serverMs,
    handlerAfterSend: onMonotonic(page.press.handler) - send,
    greenAfterFrame: green - onMonotonic(page.frame),
    changeAfterFrame: page.change - page.frame,
    greenAfterChange: green - onMonotonic(page.change),
    greenAfterPresentation:
      page.element && green - onMonotonic(page.element.presentationTime),
    greenAfterDisplayed: trace?.displayedTs && green - trace.displayedTs / 1000,
    presentationAfterDisplayed:
      trace?.displayedTs &&
      page.element &&
      onMonotonic(page.element.presentationTime) - trace.displayedTs / 1000,
    displayedAfterSwap:
      trace?.displayedTs && (trace.displayedTs - trace.swapFinishedTs) / 1000,
    markAfterTrace:
      trace?.goMark &&
      onMonotonic(trace.goMark.startTime) - trace.goMark.ts / 1000,
  };
}

function row(quantity, trials, field) {
  const values = trials.map((trial) => trial[field]);
  return { quantity, values: values.filter((value) => Number.isFinite(value)) };
}

function gapRhythm(trials) {
  const counts = new Array(8).fill(0);
  for (const { robot } of trials) {
    for (const [end, length] of robot.gapsOverLimit) {
      const startMs = (robot.greenNs + end - length) / 1e6;
      counts[Math.floor((startMs % 4) / 0.5)]++;
    }
  }
  const from = counts.map((_, i) => (i / 2).toFixed(1));
  return [
    `| start modulo 4 ms, from | ${from.join(" | ")} |`,
    `| --- | ${from.map(() => "---:").join(" | ")} |`,
    `| gaps over 0.2 ms | ${counts.join(" | ")} |`,
  ].join("\n");
}

function buildTables(records) {
  const logged = records.filter(({ kind }) => kind === "trial");
  const complete = logged.filter(
    ({ robot, page }) => robot.status === "ok" && page?.press,
  );
  const all = complete.map(derive);
  const plain = all.filter(({ phase }) => phase === "plain");
  const traced = all.filter(({ phase }) => phase === "traced");
  const at = (place) => all.filter(({ sampleAt }) => sampleAt === place);
  const by = (input, observed) =>
    plain.filter(
      (trial) => trial.input === input && trial.observed === observed,
    );
  const observed = plain.filter((trial) => trial.observed);

  const main = formatTable([
    row("1. longest polling gap in the trial", plain, "longestGap"),
    row("1. longest gap near the two moments", plain, "nearGap"),
    row("1. gap at the transition", plain, "transitionGap"),
    row("1. send overshoot", plain, "overshoot"),
    row("2. send to X client, click", by("click", true), "delivery"),
    row("2. send to X client, Space", by("space", true), "delivery"),
    row(
      "3. send to event.timeStamp, click",
      by("click", true),
      "stampAfterSend",
    ),
    row(
      "3. send to event.timeStamp, Space",
      by("space", true),
      "stampAfterSend",
    ),
    row(
      "3. send to page handler, click",
      by("click", true),
      "handlerAfterSend",
    ),
    row(
      "3. send to page handler, Space",
      by("space", true),
      "handlerAfterSend",
    ),
    row(
      "4. green minus Display::FrameDisplayed, traced",
      traced,
      "greenAfterDisplayed",
    ),
    row("5. green minus presentationTime", plain, "greenAfterPresentation"),
    row(
      "5. green minus presentationTime, traced",
      traced,
      "greenAfterPresentation",
    ),
    row("5. green minus rAF timestamp", plain, "greenAfterFrame"),
    row("5. green minus rAF timestamp, traced", traced, "greenAfterFrame"),
    row("**6. robot's own error**", observed, "robotError"),
  ]);

  const checks = formatTable(
    [
      row(
        "event.timeStamp minus X server millisecond, click",
        by("click", true),
        "stampAfterServer",
      ),
      row(
        "event.timeStamp minus X server millisecond, Space",
        by("space", true),
        "stampAfterServer",
      ),
      row(
        "send to page handler, click, no X listener",
        by("click", false),
        "handlerAfterSend",
      ),
      row(
        "send to page handler, Space, no X listener",
        by("space", false),
        "handlerAfterSend",
      ),
      row(
        "green minus presentationTime, top of the page",
        at("top"),
        "greenAfterPresentation",
      ),
      row(
        "green minus presentationTime, bottom of the page",
        at("bottom"),
        "greenAfterPresentation",
      ),
      row(
        "presentationTime minus Display::FrameDisplayed",
        traced,
        "presentationAfterDisplayed",
      ),
      row(
        "Display::FrameDisplayed minus buffer swap finished",
        traced,
        "displayedAfterSwap",
      ),
      row(
        "mark mapped by NavigationStart minus its trace time",
        traced,
        "markAfterTrace",
      ),
      row(
        "green minus performance.now() at the change",
        plain,
        "greenAfterChange",
      ),
      row(
        "performance.now() at the change minus rAF timestamp",
        plain,
        "changeAfterFrame",
      ),
    ],
    4,
  );

  const rules = [
    ["nothing dropped", () => true],
    ["strict rule", (trial) => !trial.dropStrict],
    ["narrow rule", (trial) => !trial.dropNear],
    [
      "used: over 0.2 ms at the transition or the send",
      (trial) => Math.max(trial.transitionGap, trial.overshoot) <= 0.2,
    ],
  ].map(([name, keep]) => {
    const kept = plain.filter(keep);
    const errors = row(name, kept, "robotError").values;
    const { n, median, p95, max } = summarize(errors);
    const share = (100 * (plain.length - kept.length)) / plain.length;
    const cells = [median, p95, max].map((value) => value.toFixed(3));
    return `| ${name} | ${plain.length - kept.length} of ${plain.length} (${share.toFixed(1)}%) | ${n} | ${cells.join(" | ")} |`;
  });

  const incomplete = logged.length - complete.length;
  const undelivered = logged.filter(
    ({ robot }) => robot.delivery === "timeout",
  ).length;
  const unmatched = complete.filter(
    ({ phase, trace }) => phase === "traced" && !trace?.displayedTs,
  ).length;
  return [
    `Trials: ${logged.length} logged, ${incomplete} incomplete, ${undelivered} with a press the X listener never saw, ${unmatched} traced without a matching frame. Plain ${plain.length}, traced ${traced.length}, top and bottom ${at("top").length + at("bottom").length}.`,
    main,
    `Drop rules. Drops are counted over all ${plain.length} plain trials. The columns n, median, p95 and max are the robot's own error (row 6) over the kept trials in which the X listener ran.`,
    [
      "| rule | dropped | n | median | p95 | max |",
      "| --- | ---: | ---: | ---: | ---: | ---: |",
      ...rules,
    ].join("\n"),
    "Checks:",
    checks,
    `Rhythm of the gaps over 0.2 ms, all ${complete.length} complete trials:`,
    gapRhythm(complete),
  ].join("\n\n");
}

if (!process.argv.includes("--table")) await measure();
const text = await readFile(dataFile, "utf8");
const tables = buildTables(text.trim().split("\n").map(JSON.parse));
await writeFile(tableFile, `${tables}\n`);
console.log(tables);
