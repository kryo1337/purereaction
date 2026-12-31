const backends = ["xvfb", "wayland", "windows"];

export class StopPlanError extends Error {}

export function currentBackend() {
  const name = process.env.BENCH_BACKEND || "xvfb";
  if (!backends.includes(name)) {
    throw new Error(`unknown backend ${name}: use ${backends.join(" or ")}`);
  }
  return name;
}

export const isWayland = () => currentBackend() === "wayland";

export const isWindows = () => currentBackend() === "windows";

export const isRealScreen = () => currentBackend() !== "xvfb";
