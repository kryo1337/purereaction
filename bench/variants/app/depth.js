import {
  hasElementTiming,
  PRESENTATION_LIMIT,
  readPresentation,
  stepNote,
} from "./presentation.js";

const SETTLE_TIME = 300;
const RUN_TIME = 2300;
const FRAMES_PER_MARKER = 3;
const ENOUGH_SAMPLES = 8;
const MOST_SAMPLES = 40;
const LATE_SHARE = 0.25;
const LEAST_LATE = 2;

const MARKER = "depth-";
const HOST_STYLE = `
  position: fixed;
  z-index: -1;
  contain: strict;
  color: var(--bg);
  pointer-events: none;
`;
const MARKER_STYLE = `
  position: absolute;
  inset: 0;
  background: var(--bg);
`;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function keepOnTime(depths, interval) {
  const sorted = [...depths].sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length / 10)];
  return sorted.filter((depth) => depth <= low + interval / 2);
}

function remember(samples, sample) {
  samples.push(sample);
  if (samples.length > MOST_SAMPLES) samples.shift();
}

export function createDepth(stage) {
  const host = document.createElement("div");
  let measured = null;
  let markReady;
  const ready = new Promise((resolve) => (markReady = resolve));

  let request = 0;
  let firstFrame = null;
  let previousFrame = 0;
  let framesToMarker = 0;
  let markerCount = 0;
  let intervals = [];
  let drawDelays = [];
  let depths = [];
  const markedFrames = new Map();
  const checks = new Map();

  function publish(isLast) {
    if (intervals.length < ENOUGH_SAMPLES) return;
    const interval = median(intervals);
    const drawDelay = median(drawDelays);
    const onTime = keepOnTime(depths, interval);
    if (onTime.length >= ENOUGH_SAMPLES) {
      measured = {
        depth: median(onTime),
        interval,
        drawDelay,
        samples: onTime.length,
        source: "estimate" + stepNote,
      };
    } else if (
      !hasElementTiming ||
      (isLast && measured === null && depths.length === 0)
    ) {
      measured = {
        depth: interval,
        interval,
        drawDelay,
        samples: 0,
        source: "refresh",
      };
    } else {
      return;
    }
    markReady();
  }

  const nameMarker = () => MARKER + ++markerCount;

  function insertMarker(name) {
    const marker = document.createElement("div");
    marker.setAttribute("elementtiming", name);
    marker.style.cssText = MARKER_STYLE;
    marker.textContent = "0";
    host.replaceChildren(marker);
  }

  function coverStage() {
    const { top, left, width, height } = stage.getBoundingClientRect();
    host.style.top = `${top}px`;
    host.style.left = `${left}px`;
    host.style.width = `${width}px`;
    host.style.height = `${height}px`;
  }

  function forget() {
    intervals = [];
    drawDelays = [];
    depths = [];
  }

  function dropOldRefreshRate() {
    const recent = intervals.slice(-ENOUGH_SAMPLES);
    const interval = median(intervals);
    if (Math.abs(median(recent) - interval) <= interval / 4) return;
    intervals = recent;
    depths = [];
  }

  function sample(frameTime) {
    remember(drawDelays, performance.now() - frameTime);
    remember(intervals, frameTime - previousFrame);
    dropOldRefreshRate();
    if (!hasElementTiming || --framesToMarker > 0) return;
    framesToMarker = FRAMES_PER_MARKER;
    const name = nameMarker();
    insertMarker(name);
    markedFrames.set(name, frameTime);
  }

  function step(frameTime) {
    firstFrame ??= frameTime;
    const elapsed = frameTime - firstFrame;
    if (elapsed > SETTLE_TIME) sample(frameTime);
    previousFrame = frameTime;
    const isLast = elapsed > RUN_TIME;
    publish(isLast);
    if (!isLast || measured === null) request = requestAnimationFrame(step);
  }

  function pause() {
    cancelAnimationFrame(request);
    markedFrames.clear();
  }

  function measure() {
    pause();
    if (hasElementTiming) coverStage();
    firstFrame = null;
    framesToMarker = 0;
    request = requestAnimationFrame(step);
  }

  function settleCheck(name, isOnTime) {
    const { found, timer, done } = checks.get(name);
    checks.delete(name);
    clearTimeout(timer);
    done(isOnTime ? found : { onset: null, source: "late frame" });
  }

  function readEntry(entry) {
    const { identifier: name } = entry;
    const presented = readPresentation(entry);
    if (presented === null) return;
    if (checks.has(name)) {
      settleCheck(name, presented <= checks.get(name).latest);
    } else if (markedFrames.has(name)) {
      remember(depths, presented - markedFrames.get(name));
      markedFrames.delete(name);
    }
  }

  if (hasElementTiming) {
    host.ariaHidden = "true";
    host.style.cssText = HOST_STYLE;
    document.body.append(host);
    new PerformanceObserver((list) => {
      list.getEntries().forEach(readEntry);
    }).observe({ type: "element" });
  }

  return {
    ready,
    measure,
    remeasure() {
      forget();
      measure();
    },
    pause,
    get isMeasured() {
      return measured !== null;
    },
    get depth() {
      return measured?.depth ?? null;
    },
    get interval() {
      return measured?.interval ?? null;
    },
    get samples() {
      return measured?.samples ?? 0;
    },
    get source() {
      return measured?.source ?? "unknown";
    },
    estimate(frameTime, drawTime) {
      if (measured === null) return { onset: null, source: "unknown" };
      const { depth, interval, drawDelay, source } = measured;
      const late = drawTime - frameTime - drawDelay;
      if (late > Math.max(LEAST_LATE, interval * LATE_SHARE)) {
        return { onset: null, source: "late draw" };
      }
      return { onset: Math.max(frameTime + depth, drawTime), source };
    },
    estimateFromDraw(drawTime) {
      if (measured === null) return { onset: null, source: "unknown" };
      const { depth, drawDelay, samples, source } = measured;
      const drawDepth = samples ? depth - drawDelay : depth;
      return {
        onset: drawTime + drawDepth,
        source: `draw+${source}, off by up to one refresh`,
      };
    },
    confirm(found, done) {
      if (!hasElementTiming || found.onset === null) {
        done(found);
        return;
      }
      const { depth, interval } = measured;
      const headStart = interval / 2;
      const latest = performance.now() + headStart + 2 * interval + depth;
      const name = nameMarker();
      const timer = setTimeout(settleCheck, PRESENTATION_LIMIT, name, false);
      checks.set(name, { found, latest, timer, done });
      setTimeout(insertMarker, headStart, name);
    },
  };
}
