import { StopPlanError } from "../backend.mjs";
import { targetOutput } from "./display.mjs";

export async function viewportOnOutput(page) {
  const { name, width, height, scale } = await targetOutput();
  const seen = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    ratio: devicePixelRatio,
  }));
  const fits =
    Math.abs(seen.width - width) <= 1 &&
    Math.abs(seen.height - height) <= 1 &&
    Math.abs(seen.ratio - scale) <= 0.01;
  if (!fits) {
    throw new StopPlanError(
      `the page is ${seen.width}x${seen.height} at ratio ${seen.ratio}, but ${name} is ${width}x${height} at scale ${scale}`,
    );
  }
  return { x: 0, y: 0, width: seen.width, height: seen.height };
}

const sampleShare = 0.25;
const pressOffset = 8;

export async function findPoints(page, stage) {
  const { left, right, top, bottom } = await page.evaluate((selector) => {
    const box = document.querySelector(selector).getBoundingClientRect();
    const clip = (value, limit) => Math.min(Math.max(value, 0), limit);
    return {
      left: clip(box.left, innerWidth),
      right: clip(box.right, innerWidth),
      top: clip(box.top, innerHeight),
      bottom: clip(box.bottom, innerHeight),
    };
  }, stage);
  const sample = [
    Math.round(left + (right - left) * sampleShare),
    Math.round((top + bottom) / 2),
  ];
  return { sample, press: [sample[0] + pressOffset, sample[1]] };
}
