import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import { build, transform } from "esbuild";

const html = await readFile("index.html", "utf8");
const wasm = await readFile("reaction.wasm");
const font = await readFile("fonts/oxanium.woff2");

async function bundle(entry) {
  const { outputFiles } = await build({
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    target: "esnext",
    minify: true,
    write: false,
  });
  return outputFiles[0].text;
}

const pageMin = await bundle("app/main.js");
const workerMin = await bundle("app/variants/b-worker.js");

let out = html.replace(/\n?\s*<link\s+rel="preload"[\s\S]*?\/>/, "");

const cssMatch = out.match(/<style>([\s\S]*?)<\/style>/);
const cssMin = (await transform(cssMatch[1], { loader: "css", minify: true }))
  .code;
out = out.replace(cssMatch[0], () => "<style>" + cssMin + "</style>");

const scriptTag = '<script type="module" src="app/main.js"></script>';
if (!out.includes(scriptTag)) throw new Error("index.html lost " + scriptTag);
const inject =
  "self.__WASM_B64=" +
  JSON.stringify(wasm.toString("base64")) +
  ";self.__FONT_B64=" +
  JSON.stringify(font.toString("base64")) +
  ";self.__WORKER_SRC=" +
  JSON.stringify(workerMin) +
  ";";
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
