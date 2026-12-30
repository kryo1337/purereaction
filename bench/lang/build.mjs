import { execFileSync } from "node:child_process";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { transformSync, version as esbuildVersion } from "esbuild";

const pathOf = (name) => fileURLToPath(new URL(name, import.meta.url));

const firstLine = (command, args) =>
  execFileSync(command, args, { encoding: "utf8" }).split("\n")[0].trim();

function run(command, args) {
  console.log([command, ...args].join(" "));
  execFileSync(command, args, {
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    stdio: "inherit",
  });
}

run("rustc", [
  "--edition=2021",
  "--target=wasm32-unknown-unknown",
  "--crate-type=cdylib",
  "-Copt-level=z",
  "-Clto=fat",
  "-Ccodegen-units=1",
  "-Cpanic=abort",
  "-Cstrip=symbols",
  "-o",
  "../../reaction.wasm",
  "../../src/reaction.rs",
]);
run("clang", [
  "--target=wasm32",
  "-std=c17",
  "-Wall",
  "-Wextra",
  "-Oz",
  "-mnontrapping-fptoint",
  "-ffreestanding",
  "-nostdlib",
  "-Wl,--no-entry",
  "-Wl,--strip-all",
  "-Wl,--export-memory",
  "-o",
  "c.wasm",
  "reaction.c",
]);
run("wat2wasm", ["-o", "wat.wasm", "reaction.wat"]);
run("wat2wasm", ["-o", "store.wasm", "store.wat"]);

const packageBlood = readFileSync(pathOf("blood/package.blood"), "utf8");
const [, bloodVersion] = packageBlood.match(/toolchain: "([^"]+)"/);
const minified = transformSync(readFileSync(pathOf("reaction.js"), "utf8"), {
  minify: true,
  format: "esm",
});
const sizeOf = (name) => statSync(pathOf(name)).size;
const builds = {
  blood: {
    tool: `blood ${bloodVersion}`,
    bytes: sizeOf("blood.wasm"),
  },
  rust: {
    tool: firstLine("rustc", ["--version"]),
    bytes: sizeOf("../../reaction.wasm"),
  },
  c: {
    tool: `${firstLine("clang", ["--version"])}, ${firstLine("wasm-ld", ["--version"])}`,
    bytes: sizeOf("c.wasm"),
  },
  wat: {
    tool: `wat2wasm ${firstLine("wat2wasm", ["--version"])}`,
    bytes: sizeOf("wat.wasm"),
  },
  js: {
    tool: `esbuild ${esbuildVersion}`,
    bytes: Buffer.byteLength(minified.code),
  },
};
writeFileSync(pathOf("builds.json"), `${JSON.stringify(builds, null, 2)}\n`);
console.table(builds);
