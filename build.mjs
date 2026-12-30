import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import { build, transform } from "esbuild";

const html = await readFile("index.html", "utf8");
const wasm = await readFile("reaction.wasm");

const { outputFiles } = await build({
  entryPoints: ["app/main.js"],
  bundle: true,
  format: "esm",
  target: "esnext",
  minify: true,
  write: false,
});
const pageMin = outputFiles[0].text;

let out = html.replace(/\n?\s*<link\s+rel="preload"[\s\S]*?\/>/, "");

const cssMatch = out.match(/<style>([\s\S]*?)<\/style>/);
const fontFile = "fonts/oxanium.woff2";
if (!cssMatch[1].includes(fontFile)) {
  throw new Error("index.html lost " + fontFile);
}
const css = cssMatch[1].replace(
  fontFile,
  "data:font/woff2;base64," + (await readFile(fontFile, "base64")),
);
const cssMin = (await transform(css, { loader: "css", minify: true })).code;
out = out.replace(cssMatch[0], () => "<style>" + cssMin + "</style>");

const scriptTag = '<script type="module" src="app/main.js"></script>';
if (!out.includes(scriptTag)) throw new Error("index.html lost " + scriptTag);
const inject =
  "self.__WASM_B64=" + JSON.stringify(wasm.toString("base64")) + ";";
out = out.replace(
  scriptTag,
  () =>
    "<script>" +
    inject.replaceAll("</script", "<\\/script") +
    '</script><script type="module">' +
    pageMin.replaceAll("</script", "<\\/script") +
    "</script>",
);

await mkdir("dist", { recursive: true });
await cp("public", "dist", { recursive: true }).catch((err) => {
  if (err.code !== "ENOENT") throw err;
});
await writeFile("dist/index.html", out);
console.log("dist/index.html", out.length, "bytes");
