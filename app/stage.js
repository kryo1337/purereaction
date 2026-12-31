import {
  estimatePresentation,
  hasElementTiming,
  PRESENTATION_LIMIT,
  readPresentation,
  UNKNOWN,
} from "./presentation.js";

const MARKER = "green-";
const NOT_DRAWN = {
  onset: null,
  source: "not drawn",
  frameTime: null,
  drawTime: null,
};

function createMarker(name) {
  const marker = document.createElement("div");
  marker.setAttribute("elementtiming", name);
  marker.ariaHidden = "true";
  marker.textContent = "0";
  return marker;
}

function isOnScreen(element) {
  const { top, right, bottom, left } = element.getBoundingClientRect();
  return (
    Math.min(bottom, innerHeight) > Math.max(top, 0) &&
    Math.min(right, innerWidth) > Math.max(left, 0)
  );
}

export function createStage(stage, onset) {
  const number = stage.querySelector(".num");
  const observer = hasElementTiming
    ? new PerformanceObserver((list) => readEntries(list.getEntries()))
    : null;
  observer?.observe({ type: "element" });

  const drawn = new Map();
  let marker = null;
  let armed = null;
  let request = 0;

  function settle(name, found) {
    const round = drawn.get(name);
    drawn.delete(name);
    onset({ ...round, ...found });
  }

  function readEntries(entries) {
    for (const entry of entries) {
      const { identifier } = entry;
      const found = readPresentation(entry);
      if (found !== null && drawn.has(identifier)) settle(identifier, found);
    }
  }

  function isWaiting(name) {
    if (drawn.has(name)) readEntries(observer?.takeRecords() ?? []);
    return drawn.has(name);
  }

  function giveUpLater(name) {
    setTimeout(() => {
      if (isWaiting(name)) settle(name, UNKNOWN);
    }, PRESENTATION_LIMIT);
  }

  function drawAtDeadline(frameTime) {
    armed.frameTimes.push(frameTime);
    if (frameTime < armed.deadline) {
      request = requestAnimationFrame(drawAtDeadline);
      return;
    }
    const { trial, frameTimes } = armed;
    const name = MARKER + trial;
    const canBeSeen = isOnScreen(stage);
    armed = null;
    stage.dataset.view = "green";
    if (hasElementTiming) {
      marker = createMarker(name);
      stage.append(marker);
    }
    const drawTime = performance.now();
    drawn.set(name, { trial, frameTime, drawTime });
    if (!canBeSeen) settle(name, UNKNOWN);
    else if (hasElementTiming) giveUpLater(name);
    else settle(name, estimatePresentation(frameTimes, drawTime));
  }

  return {
    show(view, result) {
      marker?.remove();
      if (view === "result") number.textContent = Math.round(result);
      stage.dataset.view = view;
    },
    arm({ trial, deadline }) {
      armed = { trial, deadline, frameTimes: [] };
      request = requestAnimationFrame(drawAtDeadline);
    },
    cancel(trial) {
      if (armed?.trial === trial) {
        cancelAnimationFrame(request);
        armed = null;
        onset({ trial, ...NOT_DRAWN });
        return;
      }
      const name = MARKER + trial;
      if (isWaiting(name) && document.hidden) settle(name, UNKNOWN);
    },
  };
}
