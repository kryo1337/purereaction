import { existsSync, renameSync, writeFileSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { currentBackend, isRealScreen, StopPlanError } from "./backend.mjs";
import {
  focusPage,
  usedChromeFlags,
  viewportOnScreen,
  withBench,
} from "./bench.mjs";
import { monotonicClock, wallClockOffsetMs } from "./browser.mjs";
import { LedgerFullError } from "./ledger.mjs";
import { keepBusy, readLoad } from "./load.mjs";
import { readRecords } from "./records.mjs";
import { startServer } from "./server.mjs";

const press = { delayMs: 200, jitterMs: 16.7, timeoutMs: 8000 };
const extraTrials = 5;
const refusalsPerTrial = 5;
const failuresInARow = 3;

const lockPath =
  process.platform === "win32"
    ? "\\\\.\\pipe\\purereaction-bench"
    : "\0purereaction-bench";

class BlockedError extends Error {}

function shuffled(items, seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function orderRuns(rounds, entries, seed) {
  const runs = [];
  for (let round = 1; round <= rounds; round++) {
    for (const entry of shuffled(entries, seed + round)) {
      runs.push({
        key: `${entry.target}/${entry.name}/${round}`,
        target: entry.target,
        run: round,
        load: entry.load,
        inputs: entry.inputs(round),
        robotSeed: seed * 1000 + runs.length,
      });
    }
  }
  return runs;
}

function lockBench() {
  const lock = net.createServer();
  return new Promise((resolve, reject) => {
    lock.once("error", (err) => {
      const taken = err.code === "EADDRINUSE";
      reject(taken ? new Error("another bench run is still going") : err);
    });
    lock.listen(lockPath, () => resolve(lock));
  });
}

function openDataFile(file, header, retry) {
  const partial = `${file}.partial`;
  if (existsSync(file)) {
    if (existsSync(partial)) {
      throw new Error(`${file} and ${partial} both exist: move one away`);
    }
    if (!retry) {
      throw new Error(
        `${file} exists: use --retry to repeat its failed runs, or another --out`,
      );
    }
    renameSync(file, partial);
  }
  let records = existsSync(partial) ? readRecords(partial) : [];
  if (!records.length) records = [header];
  const planOf = ({ seed, runs, backend }) =>
    JSON.stringify([seed, runs, backend]);
  if (planOf(records[0]) !== planOf(header)) {
    throw new Error(`${partial} belongs to another plan: use another --out`);
  }
  const next = `${file}.next.partial`;
  writeFileSync(
    next,
    records.map((record) => `${JSON.stringify(record)}\n`).join(""),
  );
  renameSync(next, partial);
  return {
    name: header.name,
    records,
    async record(entry) {
      records.push(entry);
      await appendFile(partial, `${JSON.stringify(entry)}\n`);
    },
    finish() {
      if (existsSync(file)) throw new Error(`${file} exists: see ${partial}`);
      renameSync(partial, file);
    },
  };
}

function matchesColour(seen, wanted, tolerance) {
  const channels = (colour) =>
    [0, 2, 4].map((at) => parseInt(colour.slice(at, at + 2), 16));
  const expected = channels(wanted);
  return channels(seen).every(
    (value, i) => Math.abs(value - expected[i]) <= tolerance,
  );
}

function findBlock(stage) {
  const words =
    /verify (that )?you are (a )?human|are you a robot|not a robot|just a moment|(checking|verifying) your browser|security check|captcha|unusual traffic|access denied|you have been blocked/i;
  const text = `${document.title}\n${document.body?.innerText ?? ""}`;
  const phrase = words.exec(text)?.[0];
  if (phrase) return `the page says "${phrase}"`;
  const frame = [...document.querySelectorAll("iframe")].find((node) => {
    const { width, height } = node.getBoundingClientRect();
    return (
      width > 0 &&
      height > 0 &&
      /captcha|challenges\.cloudflare|turnstile/i.test(node.src)
    );
  });
  if (frame) return `a visible frame from ${frame.src.slice(0, 80)}`;
  const missing = stage && !document.querySelector(stage);
  return missing ? "the stage of the test is not on the page" : null;
}

async function refuseBlock(page, target, stage = target.stage) {
  if (!target.site) return;
  const block = await page.evaluate(findBlock, stage);
  if (block) throw new BlockedError(`blocked: ${block}`);
}

function findCover({ stage, positions }) {
  for (const [name, x, y] of positions) {
    const top = document.elementFromPoint(x, y);
    if (!top?.closest(stage)) {
      const seen = top && `${top.tagName} ${top.id} ${top.className}`.trim();
      return `the ${name} point is not on the stage but on ${seen}`;
    }
  }
  return null;
}

async function checkPage(page, target, viewport) {
  await refuseBlock(page, target);
  const cover = await page.evaluate(findCover, {
    stage: target.stage,
    positions: ["press", "sample"].map((name) => [
      name,
      target[name][0] - viewport.x,
      target[name][1] - viewport.y,
    ]),
  });
  if (cover) throw new Error(cover);
}

async function loadTarget({ page }, target, origin, load) {
  if (load) await page.addInitScript(keepBusy, load);
  if (target.probe) {
    await page.addInitScript(target.probe.script, target.probe.argument);
  }
  const address = target.url ?? `${origin}${target.path}`;
  const response = await page.goto(address, { timeout: 60000 });
  await refuseBlock(page, target, null);
  const status = response.status();
  if (status < 400) return;
  const message = `the page answered with status ${status}`;
  const refused = target.site && status < 500;
  throw refused ? new BlockedError(message) : new Error(message);
}

async function placePoints({ chrome, findPoints }, target) {
  Object.assign(target, await findPoints?.(chrome.page, target.stage));
}

async function openTarget(bench, target, trials) {
  const { page } = bench.chrome;
  await page.waitForSelector(target.stage);
  await focusPage(bench.robot, page);
  await target.prepare?.(page, trials);
  await sleep(2000);
  const viewport = await viewportOnScreen(page);
  await placePoints(bench, target);
  await checkPage(page, target, viewport);
  return { viewport, clock: await monotonicClock(page) };
}

async function leaveTrial(bench, target, viewport) {
  const { robot, chrome } = bench;
  for (let i = 0; i < 5; i++) {
    const { colour } = await robot.pixel(...target.sample);
    const inTrial = [target.wait, target.go].some((wanted) =>
      matchesColour(colour, wanted, target.tolerance),
    );
    if (!inTrial) return;
    await bench.guard?.(target);
    const [x, y] = target.press;
    await chrome.page.mouse.click(x - viewport.x, y - viewport.y);
    await sleep(300);
  }
}

const isRecorded = (before, after) => after.recorded > before.recorded;

const isRefused = (robotLog, before, after) =>
  robotLog.status === "ok" &&
  isRecorded(before, after) &&
  after.status === "unknown";

function describeResult(robotLog, before, after, shownLater) {
  if (robotLog.status !== "ok") return `robot: ${robotLog.status}`;
  if (after.unreadable) return `the page was not readable: ${after.unreadable}`;
  if (isRefused(robotLog, before, after)) {
    return `the page did not record it: ${after.source}`;
  }
  if (after.count !== before.count + 1) {
    return `not counted by the page: ${after.message}`;
  }
  if (after.shown === null && !shownLater) return "no number shown";
  return null;
}

async function measureTrial(bench, target, opened, place, spend) {
  const { viewport, clock } = opened;
  const { page } = bench.chrome;
  await refuseBlock(page, target);
  const prepared = await target.beforeTrial?.(page);
  if (prepared?.scrolled) await placePoints(bench, target);
  await checkPage(page, target, viewport);
  const before = await target.read(page);
  await sleep(200 + Math.random() * 100);
  await bench.guard?.(target);
  const ledgerCount = spend?.();
  const robotLog = await bench.robot
    .trial({
      id: `${place.run}-${place.trial}`,
      input: place.input,
      start: place.input,
      press: target.press,
      sample: target.sample,
      wait: target.wait,
      go: target.go,
      tolerance: target.tolerance,
      ...press,
    })
    .catch((err) => ({ status: err.message }));
  await sleep(200);
  if (robotLog.status === "ok") {
    await target.waitForRecord?.(page, before).catch(() => {});
  }
  const after = await target
    .read(page)
    .catch((err) => ({ unreadable: err.message.split("\n")[0] }));
  const recordedTrial = isRecorded(before, after) ? after.trial : null;
  const busy = place.load ? await readLoad(page, recordedTrial) : null;
  const reason =
    describeResult(robotLog, before, after, Boolean(target.readSession)) ??
    (busy && busy.loadEndMs === null ? "the load did not run" : null);
  return {
    kind: "trial",
    ...place,
    site: target.site,
    ledgerCount,
    navigationStartMs: clock.navigationStartMs,
    wallOffsetMs: wallClockOffsetMs(),
    ...busy,
    reason,
    refused: isRefused(robotLog, before, after),
    robot: robotLog,
    page: reason ? { ...after, shown: null, exact: null } : after,
  };
}

async function countUsedTrials(target, planned, place, data, ledger) {
  const { key, inputs } = planned;
  const logged = data.records.filter(
    (record) => record.key === key && record.kind === "trial",
  ).length;
  if (target.readSession) return 0;
  if (!target.site) return logged;
  const used = ledger
    .entries(target.site)
    .filter((entry) => entry.data === data.name && entry.key === key).length;
  if (used === logged) return used;
  if (used !== logged + 1 || !countStarts(data, key)) {
    throw new Error(
      `the ledger has ${used} trials of this run but this data file has ${logged}: they were spent in another data file`,
    );
  }
  await data.record({
    kind: "trial",
    ...place,
    attempt: place.attempt - 1,
    input: inputs[used - 1],
    trial: used,
    reason: "interrupted before the robot answered",
  });
  return used;
}

function countStarts(data, key) {
  return data.records.filter(
    (record) => record.key === key && record.kind === "run-start",
  ).length;
}

async function performRun(bench, target, origin, planned, data, ledger) {
  const { key, run, load, inputs } = planned;
  const { page } = bench.chrome;
  const attempt = 1 + countStarts(data, key);
  const place = { key, target: target.name, run, load, attempt };
  const used = await countUsedTrials(target, planned, place, data, ledger);
  if (used >= inputs.length) return;

  await data.record({
    kind: "run-start",
    ...place,
    date: new Date().toISOString(),
    chrome: bench.chrome.product,
    robot: bench.robot.ready,
    ...(bench.notes && { notes: bench.notes }),
  });
  await loadTarget(bench.chrome, target, origin, load);
  try {
    await measureRun(bench, target, planned, place, used, data, ledger);
  } catch (err) {
    if (err instanceof StopPlanError) throw err;
    const block = await refuseBlock(page, target).catch((found) => found);
    throw block instanceof BlockedError ? block : err;
  }
}

async function measureRun(bench, target, planned, place, used, data, ledger) {
  const { key, inputs } = planned;
  const { page } = bench.chrome;
  const opened = await openTarget(bench, target, inputs.length);
  await data.record({ kind: "clock", ...place, ...opened });
  const counted = new Map();
  let failures = 0;
  let refusals = 0;
  let latest = null;
  const sessionOver = () => target.readSession && latest?.finished;
  const planCount = inputs.length;
  const limit = target.readSession ? planCount + extraTrials : planCount;
  const refusalLimit = planCount * refusalsPerTrial;
  const trialsAllowed = () => limit + Math.min(refusals, refusalLimit);
  for (let i = used; i < trialsAllowed() && !sessionOver(); i++) {
    const input = inputs[Math.min(i, planCount - 1)];
    const trialPlace = { ...place, input, trial: i + 1 };
    const spend =
      target.site &&
      (() =>
        ledger.spend(target.site, {
          data: data.name,
          key,
          input,
          trial: i + 1,
        }));
    const trial = await measureTrial(bench, target, opened, trialPlace, spend);
    await data.record(trial);
    latest = trial.page;
    if (!trial.reason) {
      counted.set(latest.count, { trialPlace, exact: latest.exact });
      failures = 0;
      continue;
    }
    console.log(`  ${key} trial ${i + 1}: ${trial.reason}`);
    if (trial.refused) {
      refusals++;
      failures = 0;
      continue;
    }
    await refuseBlock(page, target);
    if (++failures === failuresInARow) {
      throw new Error(`${failures} failed trials in a row: ${trial.reason}`);
    }
    await leaveTrial(bench, target, opened.viewport);
    latest = await target.read(page);
  }
  const refusedTooOften = refusals >= refusalLimit && !sessionOver();
  if (refusedTooOften) {
    console.log(`  ${key}: no full session, ${refusals} trials not recorded`);
    for (const { trialPlace, exact } of counted.values()) {
      const shown = Math.round(exact);
      await data.record({
        kind: "shown",
        ...trialPlace,
        shown,
        fromExact: true,
      });
    }
  }
  if (target.readSession && !refusedTooOften) {
    if (!sessionOver()) throw new Error("the session did not end");
    const session = await target.readSession(page);
    if (session.shown.length !== latest.count) {
      throw new Error("the result list does not have one number per trial");
    }
    await data.record({ kind: "session", ...place, ...session });
    for (const [count, { trialPlace }] of counted) {
      const shown = session.shown[count - 1];
      await data.record({ kind: "shown", ...trialPlace, shown });
    }
  }
  const clock = await monotonicClock(page);
  await data.record({ kind: "clock", ...place, clock });
}

export async function runPlan(plan) {
  const lock = await lockBench();
  try {
    return await runLocked(plan);
  } finally {
    lock.close();
  }
}

async function runLocked({ name, file, seed, runs, targets, ledger, retry }) {
  const header = {
    kind: "plan",
    name,
    date: new Date().toISOString(),
    seed,
    runs,
    press,
    chromeFlags: usedChromeFlags(),
    kernel: os.release(),
    ...(isRealScreen() && { backend: currentBackend() }),
  };
  const data = openDataFile(file, header, retry);
  const isOver = (key) =>
    data.records.some(
      (record) =>
        record.kind === "run-end" &&
        record.key === key &&
        record.status === "done",
    );
  const blockOf = (target) =>
    data.records.find(
      (record) =>
        record.kind === "run-end" && record.target === target && record.blocked,
    );
  let failed = 0;
  for (const planned of runs) {
    const { key, target: targetName } = planned;
    if (isOver(key)) continue;
    const target = targets[targetName];
    const started = Date.now();
    const end = { kind: "run-end", key, target: targetName };
    const block = blockOf(targetName);
    let server;
    try {
      if (block) throw new BlockedError(`skipped after "${block.reason}"`);
      if (target.root) server = await startServer(await target.root());
      const robotSeed = planned.robotSeed + 100 * countStarts(data, key);
      await withBench(robotSeed, (bench) =>
        performRun(bench, target, server?.origin, planned, data, ledger),
      );
      await data.record({ ...end, status: "done", ms: Date.now() - started });
      console.log(
        `${key}: done in ${Math.round((Date.now() - started) / 1000)} s`,
      );
    } catch (err) {
      failed++;
      const blocked =
        err instanceof BlockedError || err instanceof LedgerFullError;
      const reason = err.message.split("\n")[0];
      await data.record({ ...end, status: "failed", blocked, reason });
      console.log(`${key}: failed, ${reason}`);
      if (err instanceof StopPlanError) throw err;
    } finally {
      await server?.close();
    }
  }
  data.finish();
  return { failed };
}
