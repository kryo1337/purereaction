import {
  hasElementTiming,
  PRESENTATION_LIMIT,
  readPresentation,
  stepNote,
} from "../presentation.js";

const MARKER = "green-";

const NOT_DRAWN = {
  onset: null,
  source: "not drawn",
  frameTime: null,
  drawTime: null,
};
const UNKNOWN = { onset: null, source: "unknown" };

function createLine(font, color) {
  const line = document.createElement("div");
  line.style.font = font;
  line.style.color = color;
  return line;
}

function createMarker(name, color) {
  const marker = document.createElement("div");
  marker.setAttribute("elementtiming", name);
  marker.ariaHidden = "true";
  marker.style.cssText = `position: absolute; top: 0; left: 0; color: ${color}`;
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

export async function create({ stage, look, depth, onset }) {
  const { colors, ink, words } = look;
  const surface = document.createElement("div");
  surface.style.cssText =
    "position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center";
  const message = createLine("28px " + look.font, ink.message);
  const value = createLine("700 80px " + look.font, ink.value);
  const next = createLine("20px " + look.font, ink.next);
  const number = new Text();
  const unit = document.createElement("span");
  unit.style.cssText = `font: 28px ${look.font}; color: ${ink.unit}; margin-left: 10px`;
  unit.textContent = words.unit;
  value.append(number, unit);
  next.textContent = words.next;
  stage.append(surface);

  const observer = hasElementTiming
    ? new PerformanceObserver((list) => readEntries(list.getEntries()))
    : null;
  observer?.observe({ type: "element" });

  const drawn = new Map();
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
      const onset = readPresentation(entry);
      if (onset !== null && drawn.has(identifier)) {
        settle(identifier, { onset, source: "presentation" + stepNote });
      }
    }
  }

  function isWaiting(name) {
    if (drawn.has(name)) readEntries(observer?.takeRecords() ?? []);
    return drawn.has(name);
  }

  function settleByEstimate(name) {
    const { frameTime, drawTime } = drawn.get(name);
    settle(name, depth.estimate(frameTime, drawTime));
  }

  function giveUpLater(name) {
    setTimeout(() => {
      if (isWaiting(name)) settle(name, UNKNOWN);
    }, PRESENTATION_LIMIT);
  }

  function drawAtDeadline(frameTime) {
    if (frameTime < armed.deadline) {
      request = requestAnimationFrame(drawAtDeadline);
      return;
    }
    const { trial } = armed;
    const name = MARKER + trial;
    const canBeSeen = isOnScreen(surface);
    armed = null;
    surface.style.background = colors.green;
    if (hasElementTiming) surface.append(createMarker(name, colors.green));
    drawn.set(name, { trial, frameTime, drawTime: performance.now() });
    if (!canBeSeen) settle(name, UNKNOWN);
    else if (hasElementTiming) giveUpLater(name);
    else settleByEstimate(name);
  }

  return {
    needsDepth: !hasElementTiming,
    show(view, ms) {
      surface.style.background = colors[view];
      number.data = view === "result" ? ms : "";
      message.textContent = words[view] ?? "";
      if (view === "result") surface.replaceChildren(value, next);
      else surface.replaceChildren(message);
    },
    arm({ trial, deadline }) {
      armed = { trial, deadline };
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
    resize() {},
  };
}
