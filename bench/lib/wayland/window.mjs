import { StopPlanError } from "../backend.mjs";
import { waitUntil } from "../process.mjs";
import { readOutput, targetOutput } from "./display.mjs";
import { dispatch, query } from "./hyprland.mjs";

export const windowClass = "purereaction-bench";

const fullscreenBit = 2;
const watchedLevels = { 2: "top", 3: "overlay" };

export async function findWindow() {
  const clients = await query("clients");
  return clients.find((client) => client.class === windowClass);
}

async function findWindowProblem() {
  const { id, name } = await targetOutput();
  const active = await query("activewindow");
  if (active.class !== windowClass) {
    return `the active window is ${active.class || "none"}, not the bench window`;
  }
  if (active.monitor !== id) return `the bench window is not on ${name}`;
  if (!(active.fullscreen & fullscreenBit)) {
    return "the bench window is not fullscreen";
  }
  return null;
}

export async function checkWindow() {
  const problem = await findWindowProblem();
  if (problem) throw new StopPlanError(`stopped: ${problem}`);
}

export async function placeWindow({ id, name }) {
  const client = await waitUntil(
    findWindow,
    15000,
    `a window of class ${windowClass}`,
  ).catch(({ message }) => {
    throw new StopPlanError(message);
  });
  const window = `window = "class:${windowClass}"`;
  if (client.monitor !== id) {
    await dispatch(`hl.dsp.window.move({ monitor = "${name}", ${window} })`);
  }
  await dispatch(`hl.dsp.focus({ ${window} })`);
  await dispatch(
    `hl.dsp.window.fullscreen({ mode = "fullscreen", action = "set", ${window} })`,
  );
  await waitUntil(
    async () => !(await findWindowProblem()),
    5000,
    "the bench window",
  ).catch(checkWindow);
}

export async function findBlockingLayers(points) {
  const { name, x, y } = await targetOutput();
  const layers = (await query("layers"))[name];
  if (!layers) throw new StopPlanError(`stopped: ${name} has no layers`);
  const { levels } = layers;
  const covers = (layer, point) => {
    const left = point[0] + x - layer.x;
    const top = point[1] + y - layer.y;
    return left >= 0 && left < layer.w && top >= 0 && top < layer.h;
  };
  return Object.entries(watchedLevels).flatMap(([level, levelName]) =>
    (levels[level] ?? []).flatMap((layer) =>
      Object.keys(points)
        .filter((point) => covers(layer, points[point]))
        .map((point) => ({
          namespace: layer.namespace,
          level: levelName,
          point,
        })),
    ),
  );
}

async function checkOutput() {
  const known = await targetOutput();
  const now = await readOutput();
  const changed = Object.keys(known).filter((key) => known[key] !== now[key]);
  if (changed.length) {
    throw new StopPlanError(`stopped: ${known.name} changed its ${changed}`);
  }
}

async function checkLock() {
  const { locked } = await query("locked");
  if (locked) throw new StopPlanError("stopped: the session is locked");
}

async function checkOtherWindows(points) {
  const { id, x, y } = await targetOutput();
  const { activeWorkspace } = (await query("monitors")).find(
    (monitor) => monitor.id === id,
  );
  const covers = ({ at, size }, [left, top]) =>
    left + x >= at[0] &&
    left + x < at[0] + size[0] &&
    top + y >= at[1] &&
    top + y < at[1] + size[1];
  const above = (await query("clients")).find(
    (client) =>
      client.class !== windowClass &&
      client.mapped &&
      !client.hidden &&
      (client.pinned ||
        (client.floating && client.workspace.id === activeWorkspace.id)) &&
      Object.values(points).some((point) => covers(client, point)),
  );
  if (above) {
    throw new StopPlanError(
      `stopped: the window ${above.class} is over a point`,
    );
  }
}

export async function guard({ sample, press }) {
  await checkOutput();
  const [layers] = await Promise.all([
    findBlockingLayers({ sample, press }),
    checkWindow(),
    checkLock(),
    checkOtherWindows({ sample, press }),
  ]);
  if (!layers.length) return;
  const covers = layers.map(
    ({ namespace, level, point }) =>
      `the layer ${namespace} (${level}) covers the ${point} point`,
  );
  throw new StopPlanError(`stopped: ${covers.join(", ")}`);
}
