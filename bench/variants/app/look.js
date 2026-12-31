async function readFont() {
  const source = self.__FONT_B64
    ? "data:font/woff2;base64," + self.__FONT_B64
    : new URL("../../../fonts/oxanium.woff2", import.meta.url);
  return new Uint8Array(await (await fetch(source)).arrayBuffer());
}

export async function registerFont(fonts, fontData) {
  const face = new FontFace("Oxanium", fontData, { weight: "400 700" });
  fonts.add(await face.load());
}

async function loadFont() {
  try {
    const fontData = await readFont();
    await registerFont(document.fonts, fontData);
    return fontData;
  } catch {
    return null;
  }
}

export async function loadLook() {
  const verb = matchMedia("(pointer: coarse)").matches ? "tap" : "click";
  return {
    font: "Oxanium, system-ui, sans-serif",
    fontData: await loadFont(),
    colors: {
      idle: "#0040c0",
      wait: "#ff1f44",
      green: "#00ff66",
      result: "#1c1f26",
      early: "#7a0f21",
    },
    ink: {
      message: "#ffffff",
      value: "#9d7cff",
      unit: "#a3a9b2",
      next: "#c3c7cd",
    },
    words: {
      idle: verb + " to begin",
      early: "too soon - " + verb + " to retry",
      unit: "ms",
      next: verb + " for next trial",
    },
  };
}
