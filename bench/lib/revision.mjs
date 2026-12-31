import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repository = fileURLToPath(new URL("../../", import.meta.url));
const buildDir = fileURLToPath(new URL("../build/", import.meta.url));

function execute(command, args, options) {
  const result = spawnSync(command, args, {
    maxBuffer: 1 << 28,
    stdio: ["pipe", "pipe", "inherit"],
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed`);
  }
  return result.stdout;
}

export function buildRevision(name, revision) {
  const directory = `${buildDir}${name}`;
  const stamp = `${directory}/.revision`;
  const commit = execute("git", ["-C", repository, "rev-parse", revision])
    .toString()
    .trim();
  const built = existsSync(stamp) && readFileSync(stamp, "utf8") === commit;
  if (!built) {
    rmSync(directory, { recursive: true, force: true });
    mkdirSync(directory, { recursive: true });
    const archive = execute("git", ["-C", repository, "archive", commit]);
    execute("tar", ["-x", "-C", directory], { input: archive });
    execute("npm", ["ci"], { cwd: directory });
    execute("npm", ["run", "build"], { cwd: directory });
    writeFileSync(stamp, commit);
  }
  return new URL(`../build/${name}/dist/`, import.meta.url);
}

let workingTree = null;

export function buildWorkingTree() {
  const built = process.env.BENCH_PAGE_ROOT;
  if (built) return pathToFileURL(`${resolve(built)}${sep}`);
  if (!workingTree) {
    execute("npm", ["run", "build"], { cwd: repository });
    workingTree = new URL("../../dist/", import.meta.url);
  }
  return workingTree;
}
