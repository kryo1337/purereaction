import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { StopPlanError } from "../backend.mjs";

const execute = promisify(execFile);

async function hyprctl(...args) {
  if (!process.env.HYPRLAND_INSTANCE_SIGNATURE) {
    throw new StopPlanError(
      "the wayland backend needs a Hyprland session: HYPRLAND_INSTANCE_SIGNATURE is not set",
    );
  }
  try {
    const { stdout } = await execute("hyprctl", args, { timeout: 5000 });
    return stdout;
  } catch (err) {
    throw new StopPlanError(`hyprctl ${args.join(" ")}: ${err.message}`);
  }
}

export async function query(what) {
  return JSON.parse(await hyprctl("-j", what));
}

export async function dispatch(call) {
  const answer = (await hyprctl("dispatch", call)).trim();
  if (answer !== "ok") {
    throw new StopPlanError(`hyprctl dispatch ${call}: ${answer}`);
  }
}
