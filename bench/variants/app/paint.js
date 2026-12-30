import { registerFont } from "./look.js";

const VALUE_RISE = 16;
const NEXT_DROP = 48;
const UNIT_GAP = 10;

export async function createPainter(look) {
  const { colors, ink, words } = look;
  const messageFont = "28px " + look.font;
  const valueFont = "700 80px " + look.font;
  const nextFont = "20px " + look.font;

  if (self.fonts && look.fontData) {
    await registerFont(self.fonts, look.fontData).catch(() => {});
  }

  function write(context, text, x, y, font, color) {
    context.font = font;
    context.fillStyle = color;
    context.fillText(text, x, y);
  }

  function measure(context, text, font) {
    context.font = font;
    return context.measureText(text);
  }

  function writeResult(context, ms, x, y) {
    const digit = measure(context, "1", valueFont);
    const digitWidth = Math.ceil(digit.width);
    const unitWidth = Math.ceil(
      measure(context, words.unit, messageFont).width,
    );
    const unitDrop = Math.round(
      digit.actualBoundingBoxDescent -
        measure(context, "m", messageFont).actualBoundingBoxDescent,
    );
    const digits = String(ms);
    const width = digits.length * digitWidth + UNIT_GAP + unitWidth;
    const valueY = y - VALUE_RISE;
    let left = x - (width >> 1);
    for (const character of digits) {
      const center = left + digitWidth / 2;
      write(context, character, center, valueY, valueFont, ink.value);
      left += digitWidth;
    }
    const unitX = left + UNIT_GAP + (unitWidth >> 1);
    write(context, words.unit, unitX, valueY + unitDrop, messageFont, ink.unit);
    write(context, words.next, x, y + NEXT_DROP, nextFont, ink.next);
  }

  return function paint(context, view, ms) {
    const { width, height } = context.canvas;
    context.fillStyle = colors[view];
    context.fillRect(0, 0, width, height);
    if (view === "wait" || view === "green") return;

    context.textAlign = "center";
    context.textBaseline = "middle";
    const x = width >> 1;
    const y = height >> 1;
    if (view === "result") writeResult(context, ms, x, y);
    else write(context, words[view], x, y, messageFont, ink.message);
  };
}
