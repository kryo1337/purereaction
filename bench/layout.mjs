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
  { width: 640, height: 360 },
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

  function checkHeader() {
    const top = innerHeight <= 480 ? 4 : 10;
    const expected = {
      "#brand": [centre - 61.28, top + 6, 122.56, 24],
      '#links [aria-label="X"]': [innerWidth - 84, top, 36, 36],
      '#links [aria-label="GitHub"]': [innerWidth - 44, top, 36, 36],
    };
    for (const [selector, place] of Object.entries(expected)) {
      const { left, top, width, height } = box(document.querySelector(selector));
      const found = [left, top, width, height];
      if (found.some((value, i) => Math.abs(value - place[i]) > 0.1)) {
        failures.push(`${selector}: at ${found.map(round)}, not ${place}`);
      }
    }
  }

  function checkPanelMargin() {
    const { top, bottom } = box(document.getElementById("panel"));
    const margin = Math.min(top, innerHeight - bottom);
    if (margin < 16) failures.push(`#panel: ${round(margin)} px margin`);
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
  checkHeader();
  if (view === "results") {
    checkPanelMargin();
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

async function inspectInk({ view, stored, picture }) {
  const failures = [];
  const inkFloor = 0.15;
  const { width: pageWidth, height: pageHeight } = document
    .getElementById("wrap")
    .getBoundingClientRect();
  const isVisible = (element) => element.checkVisibility();
  const round = (value) => Math.round(value * 100) / 100;
  const box = (element) => element.getBoundingClientRect();
  const centreX = ({ left, right }) => (left + right) / 2;
  const centreY = ({ top, bottom }) => (top + bottom) / 2;
  const pixels = await readPicture();

  async function readPicture() {
    const response = await fetch(`data:image/png;base64,${picture}`);
    const image = await createImageBitmap(await response.blob());
    const canvas = new OffscreenCanvas(pageWidth, pageHeight);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    return context;
  }

  function edges(line) {
    const first = line.findIndex((share) => share > inkFloor);
    const last = line.findLastIndex((share) => share > inkFloor);
    return [first + 1 - line[first], last + line[last]];
  }

  function readInk(area) {
    const x = Math.floor(area.left);
    const y = Math.floor(area.top);
    const width = Math.ceil(area.right) - x;
    const height = Math.ceil(area.bottom) - y;
    const { data } = pixels.getImageData(x, y, width, height);
    const shades = Array.from(
      { length: width * height },
      (_, i) =>
        Math.abs(data[i * 4] - data[0]) +
        Math.abs(data[i * 4 + 1] - data[1]) +
        Math.abs(data[i * 4 + 2] - data[2]),
    );
    const strongest = Math.max(...shades);
    const columns = Array(width).fill(0);
    const rows = Array(height).fill(0);
    let sum = 0;
    let weighted = 0;
    shades.forEach((shade, i) => {
      const share = shade / strongest;
      const column = i % width;
      const row = Math.floor(i / width);
      columns[column] = Math.max(columns[column], share);
      rows[row] = Math.max(rows[row], share);
      sum += share;
      weighted += share * (column + 0.5);
    });
    const [left, right] = edges(columns);
    const [top, bottom] = edges(rows);
    return {
      left: x + left,
      right: x + right,
      top: y + top,
      bottom: y + bottom,
      middle: x + weighted / sum,
    };
  }

  function textInk(node) {
    const range = document.createRange();
    range.selectNodeContents(node);
    const { left, right, top, bottom } = range.getBoundingClientRect();
    return readInk({ left: left - 1, right: right + 1, top, bottom });
  }

  function inside(element) {
    const { left, top } = box(element);
    const x = left + element.clientLeft;
    const y = top + element.clientTop;
    return {
      left: x,
      right: x + element.clientWidth,
      top: y,
      bottom: y + element.clientHeight,
    };
  }

  function checkOffset(name, offset, tolerance) {
    if (!(Math.abs(offset) <= tolerance)) {
      failures.push(`${name}: ${round(offset)} px off`);
    }
  }

  function checkMiddle(name, part, frame) {
    checkOffset(`${name} sideways`, centreX(part) - centreX(frame), 1);
  }

  function checkHeight(name, part, frame) {
    checkOffset(`${name} up and down`, centreY(part) - centreY(frame), 1);
  }

  function checkDots() {
    const dots = [...document.querySelectorAll("#status i, footer i")];
    const gaps = dots.filter(isVisible).flatMap((dot) => {
      const ink = textInk(dot);
      const line = dot.closest("footer") ? "footer" : "status line";
      checkOffset(`dot of the ${line}`, ink.middle - pageWidth / 2, 0.5);
      return [
        ink.left - textInk(dot.previousElementSibling).right,
        textInk(dot.nextElementSibling).left - ink.right,
      ];
    });
    const expected = (stored ? 2 : 0) + (pageHeight > 480 ? 2 : 0);
    if (gaps.length !== expected) failures.push(`${gaps.length} dot gaps`);
    const isUneven = Math.max(...gaps) - Math.min(...gaps) > 1;
    const isFar = gaps.some((gap) => Math.abs(gap - 8) > 1);
    if (gaps.length && (isUneven || isFar)) {
      failures.push(`gaps next to the dots: ${gaps.map(round)} px`);
    }
  }

  function checkKeys(selector) {
    for (const key of document.querySelectorAll(selector)) {
      if (!isVisible(key)) continue;
      const name = `letter of [${key.textContent}]`;
      const ink = textInk(key);
      checkMiddle(name, ink, inside(key));
      if (key.textContent.length === 1) checkHeight(name, ink, inside(key));
    }
  }

  function checkCell(cell) {
    const word = [...cell.childNodes].find(
      ({ nodeType, data }) => nodeType === Node.TEXT_NODE && data.trim(),
    );
    const name = word.data.trim();
    const ink = textInk(word);
    const below = [...cell.children].filter(isVisible).map(box);
    checkMiddle(name, ink, box(cell));
    for (const part of below) {
      checkMiddle(`part under ${name}`, part, box(cell));
      if (part.top < ink.bottom) failures.push(`${name}: not on top`);
    }
    const { bottom } = below.at(-1) ?? ink;
    checkHeight(`content of ${name}`, { top: ink.top, bottom }, box(cell));
  }

  function checkControls() {
    const cells = [...document.querySelectorAll("#controls > *")];
    cells.forEach(checkCell);
    const widths = cells.map((cell) => box(cell).width);
    if (Math.max(...widths) - Math.min(...widths) > 0.1) {
      failures.push(`cells: ${widths.map(round)} px wide`);
    }
    const field = document.getElementById("trial-count");
    const digits = readInk(inside(field));
    checkOffset("number field", centreX(box(field)) - pageWidth / 2, 0.5);
    checkMiddle("digits", digits, box(field));
    checkHeight("digits", digits, box(field));
  }

  function checkPanel() {
    const button = document.getElementById("reset");
    const key = button.querySelector("kbd");
    const word = textInk(button.firstChild);
    const { right } = isVisible(key) ? box(key) : word;
    checkMiddle("go again", { left: word.left, right }, box(button));
    for (const text of document.querySelectorAll("#stats span")) {
      checkMiddle(text.textContent, textInk(text), box(text.parentElement));
    }
    checkKeys("#reset kbd");
  }

  if (view === "results") {
    checkPanel();
  } else {
    checkDots();
    checkControls();
    checkKeys("#bar kbd");
  }
  return failures;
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

async function inspectPage(page, setting) {
  const picture = (await page.screenshot()).toString("base64");
  const found = await page.evaluate(inspect, setting);
  found.failures.push(
    ...(await page.evaluate(inspectInk, { ...setting, picture })),
  );
  return found;
}

async function checkSize(page, player, view, size) {
  await page.setViewportSize(size);
  const setting = { view, stored: Boolean(player.stored) };
  let found = await inspectPage(page, setting);
  while (view === "wait" && found.stage !== "wait") {
    await reset(page);
    await setView(page, view);
    found = await inspectPage(page, setting);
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
