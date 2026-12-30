import { loadCore } from "./core.js";
import { createDepth } from "./depth.js";
import { createInput } from "./input.js";
import { loadLook } from "./look.js";
import { createRecord } from "./record.js";
import { createSession } from "./session.js";
import { createShell } from "./shell.js";
import * as a from "./variants/a.js";
import * as b from "./variants/b.js";
import * as c from "./variants/c.js";

const RESIZE_DELAY = 50;
const DEFAULT_VARIANT = "a";
const variants = new Map([
  ["a", a],
  ["b", b],
  ["c", c],
]);

const options = Object.fromEntries(new URLSearchParams(location.search));
const variantName = variants.has(options.variant)
  ? options.variant
  : DEFAULT_VARIANT;

const stage = document.getElementById("stage");
const shell = createShell();
const depth = createDepth(stage);
const [core, look] = await Promise.all([loadCore(), loadLook()]);

const variant = await variants.get(variantName).create({
  stage,
  look,
  depth,
  options,
  onset: (report) => session.onset(report),
});

let resizeTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => variant.resize(), RESIZE_DELAY);
});

variant.resize();
variant.show("idle", null);
depth.measure();
const record = options.bench === "1" ? createRecord(variantName, depth) : null;

const session = createSession({
  core,
  begin: shell.begin,
  arm(round) {
    depth.pause();
    const { trial, deadline } = round;
    variant.arm({ trial, deadline });
    record?.arm(round);
  },
  cancel: variant.cancel,
  show(view, result) {
    variant.show(view, view === "result" ? Math.round(result) : null);
    if (view !== "wait") depth.measure();
  },
  finish(round, count) {
    record?.finish(round);
    shell.showProgress(count);
  },
  end: shell.end,
});

let startsWhenMeasured = false;

function press(eventTime, handlerTime) {
  if (depth.isMeasured || !variant.needsDepth) {
    session.press(eventTime, handlerTime);
  } else {
    startsWhenMeasured = true;
  }
}

depth.ready.then(() => {
  const now = performance.now();
  if (startsWhenMeasured) session.press(now, now);
});

const input = createInput({
  stage,
  isControl: shell.isControl,
  press,
  reset,
});

function reset() {
  startsWhenMeasured = false;
  input.releaseAll();
  shell.reset();
  session.reset();
}
shell.onReset(reset);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    startsWhenMeasured = false;
    input.releaseAll();
    session.suspend();
  } else if (session.isResting()) {
    depth.remeasure();
  }
});
