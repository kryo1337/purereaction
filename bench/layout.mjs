import {
  history,
  playSession,
  playTrial,
  press,
  reset,
  waitForView,
  withPages,
} from "./views.mjs";

const sizes = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 960, height: 540 },
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
  { width: 3840, height: 2160 },
];

const players = [
  { name: "mouse", stored: history, sizes },
  { name: "touch", touch: true, sizes: sizes.slice(0, 3) },
];

function inspect({ view, stored }) {
  const tolerance = 1;
  const failures = [];
  const centre = innerWidth / 2;
  const { scrollingElement } = document;
  const wrap = document.getElementById("wrap");
  const isVisible = (element) => element.checkVisibility();
  const round = (value) => Math.round(value * 100) / 100;

  function textBox(element) {
    const range = document.createRange();
    range.selectNodeContents(element);
    const { left, right } = range.getBoundingClientRect();
    const spacing = parseFloat(getComputedStyle(element).letterSpacing) || 0;
    return { left, right: right - spacing };
  }

  function checkCentre(selector, box, count) {
    const found = [...document.querySelectorAll(selector)].filter(isVisible);
    if (count === undefined ? !found.length : found.length !== count) {
      failures.push(`${selector}: ${found.length} visible`);
    }
    for (const element of found) {
      const { left, right } = box(element);
      const offset = (left + right) / 2 - centre;
      if (Math.abs(offset) > tolerance) {
        failures.push(`${selector}: ${round(offset)} px off the centre`);
      }
    }
  }

  function checkInside(name, box, frame) {
    const cut = Math.max(
      frame.left - box.left,
      frame.top - box.top,
      box.right - frame.right,
      box.bottom - frame.bottom,
    );
    if (cut > 0.5) failures.push(`${name}: ${round(cut)} px cut off`);
  }

  function checkTexts() {
    const frames =
      "#stage, #panel, #stats div, #controls > *, #hint, #status, header, footer";
    const walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const { data, parentElement } = walker.currentNode;
      if (!data.trim() || !isVisible(parentElement)) continue;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      const frame = parentElement.closest(frames).getBoundingClientRect();
      const name = `"${data.trim().replace(/\s+/g, " ")}"`;
      checkInside(name, range.getBoundingClientRect(), frame);
    }
  }

  function checkScroll(name, element) {
    const { scrollWidth, clientWidth, scrollHeight, clientHeight } = element;
    const right = scrollWidth - clientWidth;
    const down = scrollHeight - clientHeight;
    if (right > 0 || down > 0) {
      failures.push(`${name}: content ${right} px wider, ${down} px higher`);
    }
    element.scrollTo(9999, 9999);
    if (element.scrollLeft || element.scrollTop) {
      failures.push(`${name}: can scroll`);
    }
    element.scrollTo(0, 0);
  }

  const box = (element) => element.getBoundingClientRect();
  const isLow = innerHeight <= 480;
  const lines = { idle: 1, wait: 0, green: 0, result: 3, early: 1, results: 3 };
  checkCentre("#brand", box, 1);
  checkCentre("#stage", box, 1);
  checkCentre("#stage > [class]", textBox, lines[view]);
  const hasBest = stored || view === "results";
  checkCentre(hasBest ? "#status i" : "#status span", box, 1);
  checkCentre("#hint > span", box, isLow ? 0 : 1);
  checkCentre("#controls", box, 1);
  checkCentre("#controls > :nth-child(2)", box, 1);
  checkCentre("footer i", box, isLow ? 0 : 1);
  if (view === "results") {
    checkCentre("#panel", box, 1);
    checkCentre("#headline", textBox, 1);
    checkCentre("#panel > .label", textBox, 1);
    checkCentre("#pb-line span", textBox, stored ? 2 : 1);
    checkCentre("#stats", box, 1);
    checkCentre("#bars .bar-track", box, 5);
    checkCentre("#bars .bar-fill", box, 5);
    checkCentre("#reset", box, 1);
    checkScroll("#panel", document.getElementById("panel"));
    checkScroll("#bars", document.getElementById("bars"));
  }

  const viewport = {
    left: 0,
    top: 0,
    right: innerWidth,
    bottom: innerHeight,
  };
  for (const element of wrap.querySelectorAll("*")) {
    if (!isVisible(element)) continue;
    const name = element.id ? `#${element.id}` : element.localName;
    checkInside(name, box(element), viewport);
  }
  checkTexts();
  checkScroll("page", scrollingElement);
  checkScroll("#wrap", wrap);

  return { failures, stage: document.getElementById("stage").dataset.view };
}

async function setView(page, view) {
  if (view === "idle") return;
  if (view === "result") await playTrial(page, 0);
  if (view === "results") {
    await reset(page);
    await playSession(page);
  }
  if (view === "wait" || view === "green" || view === "early") {
    await press(page);
    await waitForView(page, "wait");
  }
  if (view === "green") await waitForView(page, "green");
  if (view === "early") {
    await press(page);
    await waitForView(page, "early");
  }
}

const stageViews = {
  idle: "idle",
  wait: "wait",
  green: "green",
  result: "result",
  early: "early",
  results: "result",
};

async function checkSize(page, player, view, size) {
  await page.setViewportSize(size);
  const setting = { view, stored: Boolean(player.stored) };
  let found = await page.evaluate(inspect, setting);
  while (view === "wait" && found.stage !== "wait") {
    await reset(page);
    await setView(page, view);
    found = await page.evaluate(inspect, setting);
  }
  const { failures, stage } = found;
  if (stage !== stageViews[view]) failures.push(`shows ${stage}`);
  const place = `${view} ${size.width}x${size.height} ${player.name}`;
  for (const failure of failures) console.log(`${place}: ${failure}`);
  return failures.length;
}

async function checkPlayer(open, player) {
  const page = await open({ ...player.sizes[0], ...player });
  let failed = 0;
  for (const view of Object.keys(stageViews)) {
    if (view !== "early") await reset(page);
    await setView(page, view);
    for (const size of player.sizes) {
      failed += await checkSize(page, player, view, size);
    }
  }
  return failed;
}

const failed = await withPages(async (open) => {
  const counts = [];
  for (const player of players) counts.push(await checkPlayer(open, player));
  return counts.reduce((sum, count) => sum + count, 0);
});
const checked = players.reduce(
  (sum, player) => sum + player.sizes.length * Object.keys(stageViews).length,
  0,
);
console.log(`${checked} layouts checked, ${failed} failures`);
process.exitCode = failed ? 1 : 0;
