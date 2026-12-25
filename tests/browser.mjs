import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright-core";

const DIST = new URL("../dist/", import.meta.url);
const TYPES = { html: "text/html", svg: "image/svg+xml", png: "image/png" };
const ISOLATED = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export const GREEN = "#00ff66";
export const REFRESH = 1000 / 60;

function probeWorker() {
  const log = (self.__log = { draws: [], onsets: [], reported: [] });
  const raf = self.requestAnimationFrame.bind(self);
  let frame = 0;
  let drawnAt = Infinity;
  self.requestAnimationFrame = (callback) =>
    raf((now) => {
      const stall = self.__stall;
      if (stall && performance.timeOrigin + now >= stall.from) {
        self.__stall = null;
        const midRefresh = () =>
          Math.abs(((performance.now() - now) % stall.refresh) - stall.refresh / 2) < 4;
        while (
          performance.timeOrigin + performance.now() < stall.until ||
          !midRefresh()
        );
      }
      frame = performance.timeOrigin + now;
      if (frame > drawnAt) {
        drawnAt = Infinity;
        log.onsets.push(frame);
      }
      callback(now);
    });
  const context = OffscreenCanvasRenderingContext2D.prototype;
  const fillRect = context.fillRect;
  context.fillRect = function (...args) {
    fillRect.apply(this, args);
    const at = performance.timeOrigin + performance.now();
    log.draws.push({ color: this.fillStyle, frame, at });
    if (this.fillStyle === "#00ff66") drawnAt = at;
  };
  const postMessage = self.postMessage.bind(self);
  self.postMessage = (message) => {
    if (message.type === "onset") log.reported.push(message.abs);
    postMessage(message);
  };
}

function probePage(workerProbe) {
  const log = (window.__log = {
    presses: [],
    arms: [],
    longTasks: [],
    draws: [],
    onsets: [],
  });
  const pressed = (e) => {
    const at = performance.now();
    if (e.type === "keydown" && e.code !== "Space") return;
    log.presses.push({ at, timeStamp: e.timeStamp });
  };
  window.addEventListener("pointerdown", pressed, { capture: true });
  window.addEventListener("keydown", pressed, { capture: true });
  new PerformanceObserver((list) => {
    for (const { startTime, duration } of list.getEntries())
      log.longTasks.push({ startTime, duration });
  }).observe({ type: "longtask" });

  const instantiate = WebAssembly.instantiate;
  WebAssembly.instantiate = async (...args) => {
    const result = await instantiate(...args);
    log.core = result.instance.exports;
    return result;
  };
  const NativeBlob = Blob;
  window.Blob = function (parts, options) {
    return new NativeBlob([workerProbe, ...parts], options);
  };
  const NativeWorker = Worker;
  window.Worker = class extends NativeWorker {
    postMessage(message, transfer) {
      if (message.type === "init")
        log.shared = new Uint32Array(message.stateBuffer);
      if (message.type === "arm")
        log.arms.push({ at: performance.now(), deadline: message.deadlineAbs });
      super.postMessage(message, transfer);
    }
  };

  if (!crossOriginIsolated) {
    const raf = window.requestAnimationFrame.bind(window);
    let color = "";
    let drawnAt = Infinity;
    const hex = (rgb) =>
      "#" +
      rgb
        .match(/\d+/g)
        .map((part) => (+part).toString(16).padStart(2, "0"))
        .join("");
    window.requestAnimationFrame = (callback) =>
      raf((now) => {
        const stall = window.__stall;
        if (stall && performance.timeOrigin + now >= stall.from) {
          window.__stall = null;
          const midRefresh = () =>
            Math.abs(((performance.now() - now) % stall.refresh) - stall.refresh / 2) < 4;
          while (
            performance.timeOrigin + performance.now() < stall.until ||
            !midRefresh()
          );
        }
        const frame = performance.timeOrigin + now;
        if (frame > drawnAt) {
          drawnAt = Infinity;
          log.onsets.push(frame);
        }
        callback(window.__runTimeFrames ? performance.now() : now);
        const shown = document.getElementById("canvas").style.backgroundColor;
        if (shown !== color) {
          color = shown;
          const at = performance.timeOrigin + performance.now();
          log.draws.push({ color: hex(shown), frame, at });
          if (hex(shown) === "#00ff66") drawnAt = at;
        }
      });
  }
}

export async function open(options) {
  const running = {};
  const close = async () => {
    await running.browser?.close();
    running.server.close();
  };
  try {
    return { ...(await start(running, options)), close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function start(running, { isolated = true, trials = 1 } = {}) {
  const server = (running.server = http.createServer(async (req, res) => {
    const path = req.url.split("?")[0].slice(1) || "index.html";
    const body = await readFile(new URL(path, DIST)).catch(() => null);
    res.writeHead(body ? 200 : 404, {
      "content-type": TYPES[path.split(".").pop()] ?? "application/octet-stream",
      ...(isolated && ISOLATED),
    });
    res.end(body);
  }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = (running.browser = await chromium.launch({
    executablePath: process.env.CHROME ?? "/usr/bin/google-chrome",
  }));
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.addInitScript(probePage, `(${probeWorker})();`);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => document.getElementById("status").textContent);
  if (isolated && !page.workers().length) await page.waitForEvent("worker");
  await page.fill("#trial-count", String(trials));
  await page.evaluate(() => document.activeElement.blur());
  const cdp = await page.context().newCDPSession(page);
  const origin = await page.evaluate(() => performance.timeOrigin);
  const box = await page.locator("#canvas").boundingBox();
  const mouse = {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
    button: "left",
    clickCount: 1,
  };
  let drags = 0;
  const space = { key: " ", code: "Space", windowsVirtualKeyCode: 32 };

  const sendMouse = (type, extra) =>
    cdp.send("Input.dispatchMouseEvent", { type, ...mouse, ...extra });
  const sendKey = (type, extra) =>
    cdp.send("Input.dispatchKeyEvent", { type, ...space, ...extra });

  const press = async (key = false, time) => {
    const timestamp = time && time / 1000;
    await Promise.all(
      key
        ? [sendKey("keyDown", { timestamp }), sendKey("keyUp")]
        : [sendMouse("mousePressed", { timestamp }), sendMouse("mouseReleased")],
    );
  };

  const drag = () =>
    sendMouse("mouseMoved", { x: mouse.x + ++drags, buttons: 1, force: 0.5 });

  const touch = (type) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchStart" ? [{ x: mouse.x, y: mouse.y }] : [],
    });

  return {
    page,
    sendMouse,
    sendKey,
    drag,
    touch,
    errors,
    origin,
    press,
    async arm(key) {
      await press(key);
      assert.equal(await this.state(), 1, "the press did not start a trial");
      return this.deadline();
    },
    async deadline() {
      return (
        origin +
        (await page.evaluate(() => window.__log.core.get_ready_deadline_ms()))
      );
    },
    async pressAt(time, key) {
      await sleep(time - Date.now());
      await press(key);
    },
    blockPage: (from, until) =>
      page.evaluate(
        ([from, until]) => {
          const now = () => performance.timeOrigin + performance.now();
          setTimeout(() => {
            while (now() < until);
          }, from - now());
        },
        [from, until],
      ),
    blockPageAfterGreen: (ms) =>
      page.evaluate((ms) => {
        const canvas = document.getElementById("canvas");
        new MutationObserver((_, observer) => {
          if (canvas.style.backgroundColor !== "rgb(0, 255, 102)") return;
          observer.disconnect();
          setTimeout(() => {
            const until = performance.now() + ms;
            while (performance.now() < until);
          });
        }).observe(canvas, { attributeFilter: ["style"] });
      }, ms),
    stallFrame: (from, until) =>
      (page.workers()[0] ?? page).evaluate(
        (stall) => {
          self.__stall = stall;
        },
        { from, until, refresh: REFRESH },
      ),
    stallAfterGreen: (ms) =>
      page.workers()[0].evaluate(
        ([green, ms]) => {
          const poll = setInterval(() => {
            if (self.__log.draws.at(-1).color !== green) return;
            clearInterval(poll);
            const until = performance.now() + ms;
            while (performance.now() < until);
          }, 1);
        },
        [GREEN, ms],
      ),
    async log() {
      const log = await page.evaluate(() => ({
        ...window.__log,
        core: null,
        shared: null,
      }));
      const worker = page.workers()[0];
      return worker
        ? { ...log, ...(await worker.evaluate(() => self.__log)) }
        : log;
    },
    state: () => page.evaluate(() => window.__log.core.get_state()),
    shownMs: () => page.evaluate(() => Atomics.load(window.__log.shared, 1)),
    status: () => page.textContent("#status"),
    sessions: () =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem("pureReaction.v1"))?.sessions ?? [],
      ),
  };
}
