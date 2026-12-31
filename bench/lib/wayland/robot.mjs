import { spawn, spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { StopPlanError } from "../backend.mjs";
import { connectRobot } from "../robot.mjs";

const crate = fileURLToPath(new URL("../../robot-wl/", import.meta.url));
const manifest = `${crate}Cargo.toml`;
const sourceDir = `${crate}src`;
const binary = `${crate}target/release/robot-wl`;

const robotPriority = 0;

function buildWhenStale() {
  const built = statSync(binary, { throwIfNoEntry: false });
  const sources = readdirSync(sourceDir, { recursive: true }).map((name) =>
    join(sourceDir, name),
  );
  const isOlder = (file) => built.mtimeMs < statSync(file).mtimeMs;
  if (built && ![manifest, ...sources].some(isOlder)) return;
  const { status, error } = spawnSync(
    "cargo",
    ["build", "--release", "--manifest-path", manifest],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  if (status !== 0) {
    const why = error ? `: ${error.message}` : "";
    throw new StopPlanError(`robot-wl did not compile${why}`);
  }
}

export async function startRobot(display, seed, own) {
  buildWhenStale();
  const cpu = availableParallelism() - 1;
  const child = spawn(
    binary,
    [display.name, String(cpu), String(robotPriority), String(seed)],
    { detached: true, stdio: ["pipe", "pipe", "inherit"] },
  );
  const stopPlan = ({ message }) => {
    throw new StopPlanError(message);
  };
  const robot = await connectRobot(child, own).catch(stopPlan);
  return {
    ...robot,
    pixel: (x, y) => robot.pixel(x, y).catch(stopPlan),
    async trial(trial) {
      if ("observe" in trial) {
        throw new StopPlanError("the wayland robot has no observe setting");
      }
      return robot.trial(trial).catch(stopPlan);
    },
  };
}
