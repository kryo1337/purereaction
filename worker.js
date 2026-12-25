let canvas = null;
let ctx = null;
let W = 0,
  H = 0;
let stateBuffer = null;
let stateView = null;
let lastState = -1;
let colors = [];
let armed = false;
let deadlineAbs = 0;
let lastFrame = 0;
const CLOCK_STEP = 1;
let trial = 0;
let green = null;

let textIdle = null;
let textMeasured = null;
let textFalseStart = null;
let textUnit = null;
let digitSheet = null;
let digitWidth = 0;
let unitWidth = 0;

const DIGIT_HEIGHT = 88;
const UNIT_GAP = 10;
let unitDrop = 0;

function createTextBitmap(text, font, color) {
  const off = new OffscreenCanvas(512, 64);
  const c = off.getContext("2d", { alpha: true, willReadFrequently: false });
  c.font = font;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = color;
  c.fillText(text, 256, 32);
  return off;
}

function createDigitSheet(font) {
  const probe = new OffscreenCanvas(1, 1).getContext("2d");
  probe.textBaseline = "middle";
  probe.font = "700 80px " + font;
  const digit = probe.measureText("1");
  digitWidth = Math.ceil(digit.width);
  probe.font = "28px " + font;
  const unit = probe.measureText("m");
  unitWidth = Math.ceil(probe.measureText("ms").width);
  unitDrop = Math.round(
    digit.actualBoundingBoxDescent - unit.actualBoundingBoxDescent,
  );

  const sheet = new OffscreenCanvas(digitWidth * 10, DIGIT_HEIGHT);
  const c = sheet.getContext("2d", { alpha: true, willReadFrequently: false });
  c.font = "700 80px " + font;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#9d7cff";
  for (let i = 0; i < 10; i++) {
    c.fillText(String(i), (i + 0.5) * digitWidth, DIGIT_HEIGHT >> 1);
  }
  return sheet;
}

async function prepare({ font, fontData, verb }) {
  if (fontData) {
    try {
      const face = new FontFace("Oxanium", fontData, { weight: "400 700" });
      self.fonts.add(await face.load());
    } catch {}
  }
  textIdle = createTextBitmap(verb + " to begin", "28px " + font, "#ffffff");
  textMeasured = createTextBitmap(
    verb + " for next trial",
    "20px " + font,
    "#c3c7cd",
  );
  textFalseStart = createTextBitmap(
    "too soon - " + verb + " to retry",
    "28px " + font,
    "#ffffff",
  );
  textUnit = createTextBitmap("ms", "28px " + font, "#a3a9b2");
  digitSheet = createDigitSheet(font);
  if (lastState <= 0) render(0, 0);
  self.postMessage({ type: "painted" });
}

function drawDigits(ms, x, y) {
  if (!digitSheet) return;

  const str = String(ms);
  const digits = str.length * digitWidth;
  let drawX = x - ((digits + UNIT_GAP + unitWidth) >> 1);

  for (let i = 0; i < str.length; i++) {
    ctx.drawImage(
      digitSheet,
      (str.charCodeAt(i) - 48) * digitWidth,
      0,
      digitWidth,
      DIGIT_HEIGHT,
      drawX,
      y - (DIGIT_HEIGHT >> 1),
      digitWidth,
      DIGIT_HEIGHT,
    );
    drawX += digitWidth;
  }
  ctx.drawImage(textUnit, drawX + UNIT_GAP + (unitWidth >> 1) - 256, y + unitDrop - 32);
}

function render(state, ms) {
  if (!ctx) return;

  ctx.fillStyle = colors[state] || colors[0] || "#0040c0";
  ctx.fillRect(0, 0, W, H);

  const cx = W >> 1;
  const cy = H >> 1;

  switch (state) {
    case 3:
      drawDigits(ms, cx, cy - 16);
      if (textMeasured) {
        ctx.drawImage(textMeasured, cx - 256, cy + 16);
      }
      break;
    case 0:
      if (textIdle) {
        ctx.drawImage(textIdle, cx - 256, cy - 32);
      }
      break;
    case 4:
      if (textFalseStart) {
        ctx.drawImage(textFalseStart, cx - 256, cy - 32);
      }
      break;
  }
}

function greenDrawn(now) {
  const drawnAt = performance.now();
  const interval = now - lastFrame;
  const frames = 1 + Math.max(0, Math.floor((drawnAt - now) / interval));
  const refresh = interval > 0 ? now + interval * frames : Infinity;
  green = { trial, drawnAt, refresh };
}

function renderLoop(now) {
  if (green && now > green.drawnAt) {
    const onTime = now <= green.refresh + CLOCK_STEP;
    self.postMessage({
      type: "onset",
      trial: green.trial,
      abs: performance.timeOrigin + (onTime ? now : green.refresh),
    });
    green = null;
  }
  if (stateView) {
    const currentState = Atomics.load(stateView, 0);
    const pageIsLate = currentState === 1 && lastState === 2;
    if (currentState !== lastState && !pageIsLate) {
      if (currentState !== 1) {
        armed = false;
      }
      const ms = Atomics.load(stateView, 1);
      render(currentState, ms);
      if (currentState === 2 && lastState !== 2) {
        greenDrawn(now);
      }
      lastState = currentState;
    } else if (
      armed &&
      lastState === 1 &&
      performance.timeOrigin + now >= deadlineAbs
    ) {
      armed = false;
      render(2, 0);
      lastState = 2;
      greenDrawn(now);
    }
  }
  lastFrame = now;
  requestAnimationFrame(renderLoop);
}

self.onmessage = (e) => {
  const msg = e.data;
  switch (msg.type) {
    case "init":
      canvas = msg.canvas;
      W = msg.size.W;
      H = msg.size.H;
      colors = msg.colors || [];
      if (msg.stateBuffer) {
        stateBuffer = msg.stateBuffer;
        stateView = new Uint32Array(stateBuffer);
      }
      ctx = canvas.getContext("2d", {
        alpha: false,
        desynchronized: true,
        willReadFrequently: false,
      });
      ctx.imageSmoothingEnabled = false;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      prepare(msg);

      if (stateView) {
        requestAnimationFrame(renderLoop);
      }
      return;
    case "arm":
      trial = msg.trial;
      deadlineAbs = msg.deadlineAbs;
      armed = true;
      if (lastState === 2) lastState = -1;
      break;
    case "resize":
      W = msg.size.W;
      H = msg.size.H;
      if (canvas) {
        canvas.width = W;
        canvas.height = H;
      }
      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        render(lastState >= 0 ? lastState : msg.state, msg.ms || 0);
      }
      break;
  }
};
