import { StopPlanError } from "../backend.mjs";
import { query } from "./hyprland.mjs";

let output;

export async function readOutput() {
  const monitors = await query("monitors");
  const wanted = process.env.BENCH_OUTPUT;
  const monitor = monitors.find(({ name, focused }) =>
    wanted ? name === wanted : focused,
  );
  if (!monitor) {
    const names = monitors.map(({ name }) => name).join(", ");
    throw new StopPlanError(
      `${wanted ? `no output is named ${wanted}` : "no output is focused"}, the outputs are: ${names}`,
    );
  }
  const { id, name, scale, x, y } = monitor;
  return {
    id,
    name,
    width: Math.round(monitor.width / scale),
    height: Math.round(monitor.height / scale),
    scale,
    refresh: monitor.refreshRate,
    x,
    y,
  };
}

export function targetOutput() {
  output ??= readOutput();
  return output;
}
