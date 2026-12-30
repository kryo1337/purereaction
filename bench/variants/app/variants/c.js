import { createPainter } from "../paint.js";

const FIRST_FRAME_TIME = 200;
const UNKNOWN = { onset: null, source: "unknown" };
const NOT_DRAWN = {
  onset: null,
  source: "not drawn",
  frameTime: null,
  drawTime: null,
};

function openFlat(paint) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", {
    alpha: false,
    desynchronized: true,
  });
  return {
    canvas,
    draw: (view, ms) => paint(context, view, ms),
    isLost: () => context.isContextLost?.() ?? false,
  };
}

function openWebgl(paint, colors) {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    desynchronized: true,
    antialias: false,
  });
  if (!gl) return null;

  const sheet = document
    .createElement("canvas")
    .getContext("2d", { alpha: false });
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(
    gl.READ_FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0,
  );

  function clear(color) {
    const channels = [1, 3, 5].map(
      (at) => parseInt(color.slice(at, at + 2), 16) / 255,
    );
    gl.clearColor(...channels, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  function drawSheet(view, ms) {
    const { width, height } = canvas;
    Object.assign(sheet.canvas, { width, height });
    paint(sheet, view, ms);
    const { TEXTURE_2D, RGBA, UNSIGNED_BYTE, COLOR_BUFFER_BIT, NEAREST } = gl;
    gl.texImage2D(TEXTURE_2D, 0, RGBA, RGBA, UNSIGNED_BYTE, sheet.canvas);
    const source = [0, 0, width, height];
    const upsideDown = [0, height, width, 0];
    gl.blitFramebuffer(...source, ...upsideDown, COLOR_BUFFER_BIT, NEAREST);
  }

  return {
    canvas,
    clear,
    draw(view, ms) {
      if (view === "wait" || view === "green") clear(colors[view]);
      else drawSheet(view, ms);
    },
    isLost: () => gl.isContextLost(),
  };
}

export async function create({ stage, look, depth, options, onset }) {
  const paint = await createPainter(look);
  const wantsWebgl = options.ctx === "webgl";
  const webgl = wantsWebgl ? openWebgl(paint, look.colors) : null;
  let surface = webgl;
  let shown = { view: "idle", ms: null };
  let armed = null;
  let timer = 0;

  function fit() {
    const { clientWidth: width, clientHeight: height } = stage;
    if (width && height) Object.assign(surface.canvas, { width, height });
  }

  function redraw() {
    surface.draw(shown.view, shown.ms);
  }

  function show(view, ms) {
    shown = { view, ms };
    redraw();
    if (!surface.canvas.isConnected) stage.replaceChildren(surface.canvas);
  }

  function useFlat() {
    surface = openFlat(paint);
    surface.canvas.addEventListener("contextrestored", redraw);
    fit();
  }

  function estimate(drawTime) {
    if (surface.isLost()) return UNKNOWN;
    const found = depth.estimateFromDraw(drawTime);
    const isFallback = wantsWebgl && surface !== webgl;
    if (isFallback) found.source += ", no webgl";
    return found;
  }

  function wait() {
    const left = Math.ceil(armed.deadline - performance.now());
    timer = setTimeout(drawAtDeadline, left);
  }

  function drawAtDeadline() {
    if (performance.now() < armed.deadline) {
      wait();
      return;
    }
    const { trial } = armed;
    armed = null;
    show("green", null);
    const drawTime = performance.now();
    depth.confirm(estimate(drawTime), (confirmed) => {
      onset({ trial, frameTime: null, drawTime, ...confirmed });
    });
  }

  if (webgl) {
    webgl.canvas.addEventListener("webglcontextlost", () => {
      useFlat();
      show(shown.view, shown.ms);
    });
    fit();
    webgl.draw("idle", null);
    webgl.clear(look.colors.idle);
    stage.replaceChildren(webgl.canvas);
    await new Promise((resolve) => setTimeout(resolve, FIRST_FRAME_TIME));
  } else {
    useFlat();
  }

  return {
    needsDepth: true,
    show,
    arm({ trial, deadline }) {
      armed = { trial, deadline };
      wait();
    },
    cancel(trial) {
      if (armed?.trial !== trial) return;
      clearTimeout(timer);
      armed = null;
      onset({ trial, ...NOT_DRAWN });
    },
    resize() {
      fit();
      redraw();
    },
  };
}
