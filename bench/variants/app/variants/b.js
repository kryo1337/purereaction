import { create as createOnPage } from "./a.js";

const NOT_DRAWN = {
  onset: null,
  source: "not drawn",
  frameTime: null,
  drawTime: null,
};
const UNKNOWN = { onset: null, source: "unknown" };

function openWorker() {
  const source = self.__WORKER_SRC
    ? URL.createObjectURL(
        new Blob([self.__WORKER_SRC], { type: "text/javascript" }),
      )
    : new URL("./b-worker.js", import.meta.url);
  return new Worker(source, { type: "module" });
}

function firstMessage(worker) {
  return new Promise((resolve, reject) => {
    worker.onmessage = resolve;
    worker.onerror = (event) => {
      event.preventDefault();
      reject(new Error(event.message));
    };
  });
}

export async function create(setup) {
  const { stage, look, depth, onset } = setup;
  const canvas = document.createElement("canvas");
  const readSize = () => ({
    width: stage.clientWidth,
    height: stage.clientHeight,
  });
  let worker = null;
  try {
    const surface = canvas.transferControlToOffscreen();
    worker = openWorker();
    worker.postMessage(
      { type: "start", canvas: surface, look, ...readSize() },
      [surface],
    );
    await firstMessage(worker);
  } catch {
    worker?.terminate();
    return createOnPage({
      ...setup,
      onset(report) {
        onset({ ...report, source: `${report.source}, no worker` });
      },
    });
  }
  worker.onerror = null;
  stage.append(canvas);

  worker.onmessage = ({ data }) => {
    const { trial } = data;
    if (data.drawTime === null) {
      onset({ trial, ...NOT_DRAWN });
      return;
    }
    const frameTime = data.frameTime - performance.timeOrigin;
    const drawTime = data.drawTime - performance.timeOrigin;
    const found = data.isLost ? UNKNOWN : depth.estimate(frameTime, drawTime);
    depth.confirm(found, (confirmed) => {
      onset({ trial, frameTime, drawTime, ...confirmed });
    });
  };

  return {
    needsDepth: true,
    show(view, ms) {
      worker.postMessage({ type: "show", view, ms });
    },
    arm({ trial, deadline }) {
      const absoluteDeadline = performance.timeOrigin + deadline;
      worker.postMessage({ type: "arm", trial, deadline: absoluteDeadline });
    },
    cancel(trial) {
      worker.postMessage({ type: "cancel", trial });
    },
    resize() {
      const size = readSize();
      if (size.width && size.height) {
        worker.postMessage({ type: "resize", ...size });
      }
    },
  };
}
