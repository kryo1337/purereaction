import { createPainter } from "../paint.js";

let context = null;
let paint = null;
let shown = { view: "idle", ms: null };
let armed = null;
let request = 0;

function show(view, ms) {
  shown = { view, ms };
  paint(context, view, ms);
}

function drawAtDeadline(frameTime) {
  if (performance.timeOrigin + frameTime < armed.deadline) {
    request = requestAnimationFrame(drawAtDeadline);
    return;
  }
  const { trial, isLost } = armed;
  armed = null;
  show("green", null);
  self.postMessage({
    trial,
    frameTime: performance.timeOrigin + frameTime,
    drawTime: performance.timeOrigin + performance.now(),
    isLost: isLost || (context.isContextLost?.() ?? false),
  });
}

function skipStaleFrame() {
  request = requestAnimationFrame(drawAtDeadline);
}

const actions = {
  start({ canvas, look, width, height }) {
    Object.assign(canvas, { width, height });
    context = canvas.getContext("2d", { alpha: false });
    if (!context || !self.requestAnimationFrame) {
      throw new Error("this browser cannot draw frames in a worker");
    }
    createPainter(look).then((painter) => {
      paint = painter;
      canvas.addEventListener("contextlost", () => {
        if (armed) armed.isLost = true;
      });
      canvas.addEventListener("contextrestored", () => {
        show(shown.view, shown.ms);
      });
      self.postMessage("ready");
    });
  },
  show({ view, ms }) {
    show(view, ms);
  },
  arm({ trial, deadline }) {
    armed = { trial, deadline, isLost: false };
    request = requestAnimationFrame(skipStaleFrame);
  },
  cancel({ trial }) {
    if (armed?.trial !== trial) return;
    cancelAnimationFrame(request);
    armed = null;
    self.postMessage({ trial, frameTime: null, drawTime: null });
  },
  resize({ width, height }) {
    Object.assign(context.canvas, { width, height });
    show(shown.view, shown.ms);
  },
};

self.onmessage = ({ data }) => actions[data.type](data);
