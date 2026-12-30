import { buildRevision, buildWorkingTree } from "./revision.mjs";

const pagesDir = new URL("../pages/", import.meta.url);

const recordTimeoutMs = 6000;

const points = { sample: [240, 400], press: [1040, 400] };

function watchCurrent() {
  const rounds = [];
  window.benchProbe = { rounds };
  const instantiate = WebAssembly.instantiate;
  WebAssembly.instantiate = async (source, imports) => {
    const { module, instance } = await instantiate(source, imports);
    const readDeadline = instance.exports.get_ready_deadline_ms;
    const exports = {
      ...instance.exports,
      get_ready_deadline_ms() {
        const deadline = readDeadline();
        rounds.push({
          deadlineMs: deadline >>> 0,
          onsetMs: null,
          pressMs: null,
        });
        return deadline;
      },
    };
    return { module, instance: { exports } };
  };
  window.Worker = class extends Worker {
    constructor(...settings) {
      super(...settings);
      this.addEventListener("message", ({ data }) => {
        if (data.type === "onset") {
          rounds.at(-1).onsetMs = data.abs - performance.timeOrigin;
        }
      });
    }
  };
  const rememberPress = ({ timeStamp }) => {
    const round = rounds.at(-1);
    if (round && round.pressMs === null) round.pressMs = timeStamp;
  };
  addEventListener("pointerdown", rememberPress, true);
  addEventListener("keydown", rememberPress, true);
}

function watchPad(selector) {
  const rounds = [];
  window.benchProbe = { rounds };
  const rememberPress = ({ timeStamp }) => {
    const round = rounds.at(-1);
    if (round && round.pressMs === null) round.pressMs = timeStamp;
  };
  addEventListener("pointerdown", rememberPress, true);
  addEventListener("keydown", rememberPress, true);
  document.addEventListener("DOMContentLoaded", () => {
    const pad = document.querySelector(selector);
    if (!pad) return;
    new MutationObserver(() => {
      if (pad.dataset.state !== "go") return;
      const onsetMs = Number(document.timeline.currentTime);
      rounds.push({ onsetMs, pressMs: null });
    }).observe(pad, { attributeFilter: ["data-state"] });
  });
}

async function setTrialCount(page, trials) {
  if (trials > 60) throw new Error("the page lists at most 60 trials");
  await page.evaluate((count) => {
    if (!crossOriginIsolated) throw new Error("not cross-origin isolated");
    const field = document.getElementById("trial-count");
    field.value = count;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }, trials);
}

const readResultsPanel = (page) =>
  page.evaluate(() => ({
    shown: [...document.querySelectorAll("#bars .bar-row .ms")].map((node) =>
      Number(node.textContent),
    ),
    headline: document.getElementById("headline").textContent,
    storedAverage: JSON.parse(
      localStorage.getItem("pureReaction.v1"),
    ).sessions.at(-1).avg,
  }));

const current = {
  name: "current",
  root: () => buildRevision("current", "36eb664"),
  path: "/",
  inputs: ["click", "space"],
  wait: "ff1f44",
  go: "00ff66",
  tolerance: 8,
  ...points,
  stage: "#canvas",
  probe: { script: watchCurrent },
  async prepare(page, trials) {
    await page.waitForFunction(
      () => document.getElementById("canvas").style.background === "none",
    );
    await setTrialCount(page, trials);
  },
  read: (page) =>
    page.evaluate(() => {
      const finished = document
        .getElementById("overlay")
        .classList.contains("show");
      const message = document.getElementById("status").textContent;
      const round = benchProbe.rounds.at(-1);
      const exact = round && round.pressMs - round.onsetMs;
      return {
        count: finished
          ? document.querySelectorAll("#bars .bar-row").length
          : Number(/^trial (\d+)\//.exec(message)[1]),
        finished,
        message,
        shown: null,
        exact: round?.onsetMs && round.pressMs ? exact : null,
        ...round,
      };
    }),
  readSession: readResultsPanel,
};

const recordingPage = ({ name, root, path }) => ({
  name,
  root,
  path,
  announcesDeadline: true,
  inputs: ["click", "space"],
  wait: "ff1f44",
  go: "00ff66",
  tolerance: 8,
  ...points,
  stage: "#stage",
  async prepare(page, trials) {
    await page.waitForFunction(() => window.__bench);
    await setTrialCount(page, trials);
  },
  read: (page) =>
    page.evaluate(() => {
      const finished = document
        .getElementById("overlay")
        .classList.contains("show");
      const message = document.getElementById("status").textContent;
      const { depth, trials } = window.__bench;
      const last = trials.at(-1);
      return {
        count: finished
          ? document.querySelectorAll("#bars .bar-row").length
          : Number(/^trial (\d+)\//.exec(message)[1]),
        finished,
        message,
        recorded: trials.length,
        trial: last?.trial ?? null,
        shown: null,
        exact: last?.result ?? null,
        status: last?.status ?? null,
        source: last?.source ?? null,
        onsetMs: last?.onset ?? null,
        pressMs: last?.eventTime ?? null,
        handlerMs: last?.handlerTime ?? null,
        deadlineMs: last?.deadline ?? null,
        frameMs: last?.frameTime ?? null,
        drawMs: last?.drawTime ?? null,
        depth,
      };
    }),
  waitForRecord: (page, { recorded }) =>
    page.waitForFunction(
      (count) => window.__bench.trials.length > count,
      recorded,
      { polling: 100, timeout: recordTimeoutMs },
    ),
  readSession: readResultsPanel,
});

const variant = (name, query = name) =>
  recordingPage({
    name: `variant-${name}`,
    root: () => buildRevision("variants", "5141e25"),
    path: `/?variant=${query}&bench=1`,
  });

const finishedPage = recordingPage({
  name: "page",
  root: buildWorkingTree,
  path: "/?bench=1",
});

function readReactState(selector) {
  const stage = document.querySelector(selector);
  const key = Object.keys(stage).find((name) =>
    name.startsWith("__reactFiber$"),
  );
  let top = stage[key];
  while (top.return) top = top.return;
  const waiting = [top.stateNode.current];
  while (waiting.length) {
    const fiber = waiting.pop();
    for (
      let hook = fiber.memoizedState;
      hook && typeof hook === "object" && "next" in hook;
      hook = hook.next
    ) {
      const state = hook.memoizedState;
      if (!state || !state.phase || !Array.isArray(state.trials)) continue;
      const last = state.trials.at(-1);
      const heading = stage.querySelector("h1")?.innerText.trim() ?? "";
      const onScreen = /^(\d+)\s*ms$/.exec(heading);
      const visible = state.phase === "result" && onScreen;
      return {
        count: state.trials.length,
        phase: state.phase,
        message: stage.innerText.trim().slice(0, 80),
        shown: visible ? Number(onScreen[1]) : (last?.result ?? null),
        shownFrom: visible ? "page text" : "page state",
        wallOnsetMs: last?.turnedGreenTime.getTime() ?? null,
        wallPressMs: last?.clickedTime.getTime() ?? null,
      };
    }
    if (fiber.sibling) waiting.push(fiber.sibling);
    if (fiber.child) waiting.push(fiber.child);
  }
  throw new Error("the state of the test was not found");
}

const humanbenchmark = {
  name: "humanbenchmark",
  site: "humanbenchmark.com",
  url: "https://humanbenchmark.com/tests/reactiontime",
  inputs: ["click"],
  wait: "ce2636",
  go: "4bdb6a",
  tolerance: 8,
  ...points,
  stage: '[class*="view-"]',
  async beforeTrial(page) {
    if ((await this.read(page)).phase !== "score") return;
    await page
      .locator(this.stage)
      .getByText("Try again", { exact: true })
      .click();
    await page.waitForSelector(".view-splash");
  },
  read(page) {
    return page.evaluate(readReactState, this.stage);
  },
};

const freescreentest = {
  name: "freescreentest",
  site: "freescreentest.com",
  url: "https://www.freescreentest.com/reaction-time-test/",
  inputs: ["click", "space"],
  wait: "991b1b",
  go: "16a34a",
  tolerance: 8,
  ...points,
  stage: "#rtPad",
  probe: { script: watchPad, argument: "#rtPad" },
  async prepare(page) {
    const refuse = page.locator("[data-analytics-consent-deny]");
    if (await refuse.isVisible()) await refuse.click();
    await this.place(page);
  },
  place: (page) =>
    page.evaluate(() => {
      const pad = document.getElementById("rtPad");
      scrollBy(0, pad.getBoundingClientRect().top - 100);
    }),
  async beforeTrial(page) {
    if (!(await this.read(page)).finished) return;
    await page.locator("#rtAgain:enabled").click();
    await page.waitForSelector("#rtAgain", { state: "hidden" });
    await this.place(page);
  },
  read: (page) =>
    page.evaluate(() => {
      const text = (id) => document.getElementById(id).textContent.trim();
      const rounds = document.querySelectorAll("#rtRounds li");
      const shown = /^(\d+) ms$/.exec(
        rounds.item(rounds.length - 1)?.textContent,
      );
      const { onsetMs = null, pressMs = null } = benchProbe.rounds.at(-1) ?? {};
      return {
        count: rounds.length,
        finished: !document.getElementById("rtAgain").hidden,
        message: `${text("rtBig")} | ${text("rtSmall")}`,
        shown: shown && Number(shown[1]),
        exact: pressMs && pressMs - onsetMs,
        onsetMs,
        pressMs,
      };
    }),
};

const rivalDate = {
  name: "rival-date",
  root: () => pagesDir,
  path: "/rival-date.html",
  inputs: ["click"],
  wait: "a83c32",
  go: "3c9c5a",
  tolerance: 8,
  ...points,
  stage: "#stage",
  async beforeTrial(page) {
    if ((await this.read(page)).phase !== "score") return;
    await page.click("#again");
    await page.waitForSelector('#stage[data-phase="splash"]');
  },
  read: (page) =>
    page.evaluate(() => {
      const last = state.trials.at(-1);
      const heading = document.getElementById("heading").textContent;
      const visible = state.phase === "result" && /^(\d+) ms$/.exec(heading);
      return {
        count: state.trials.length,
        phase: state.phase,
        message: heading,
        shown: visible ? Number(visible[1]) : (last?.result ?? null),
        shownFrom: visible ? "page text" : "page state",
        wallOnsetMs: last?.greenDate.getTime() ?? null,
        wallPressMs: last?.pressDate.getTime() ?? null,
        greenNowMs: last?.greenNow ?? null,
        deadlineMs: last?.deadline ?? null,
      };
    }),
};

const rivalRaf = {
  name: "rival-raf",
  root: () => pagesDir,
  path: "/rival-raf.html",
  inputs: ["click", "space"],
  wait: "8c3a2a",
  go: "2a9460",
  tolerance: 8,
  ...points,
  stage: "#pad",
  probe: { script: watchPad, argument: "#pad" },
  async beforeTrial(page) {
    if (!(await this.read(page)).finished) return;
    await page.locator("#again:enabled").click();
    await page.waitForSelector("#again", { state: "hidden" });
  },
  read: (page) =>
    page.evaluate(() => {
      const listed = document.querySelectorAll("#rounds li");
      const shown = /^(\d+) ms$/.exec(
        listed.item(listed.length - 1)?.textContent,
      );
      const probe = benchProbe.rounds.at(-1);
      return {
        count: listed.length,
        finished: !document.getElementById("again").hidden,
        message: document.getElementById("heading").textContent,
        shown: shown && Number(shown[1]),
        exact: current.press ? current.press - current.onset : null,
        onsetMs: current.onset,
        pressMs: current.press,
        deadlineMs: current.deadline,
        probeOnsetMs: probe?.onsetMs ?? null,
        probePressMs: probe?.pressMs ?? null,
      };
    }),
};

export const targets = Object.fromEntries(
  [
    current,
    variant("a"),
    variant("b"),
    variant("c"),
    variant("c-webgl", "c&ctx=webgl"),
    finishedPage,
    humanbenchmark,
    freescreentest,
    rivalDate,
    rivalRaf,
  ].map((target) => [target.name, target]),
);
