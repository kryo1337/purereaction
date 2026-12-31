import { loadCore } from "./core.js";
import { createFullscreen } from "./fullscreen.js";
import { createInput } from "./input.js";
import { createRecord } from "./record.js";
import { createSession } from "./session.js";
import { createShell } from "./shell.js";
import { createStage } from "./stage.js";

const element = document.getElementById("stage");
const isBench = new URLSearchParams(location.search).get("bench") === "1";
const shell = createShell();
const core = await loadCore();

const stage = createStage(element, (report) => session.onset(report));
stage.show("idle");
const record = isBench ? createRecord() : null;

const session = createSession({
  core,
  begin: shell.begin,
  arm(round) {
    stage.arm(round);
    record?.arm(round);
  },
  cancel: stage.cancel,
  show: stage.show,
  finish(round, count) {
    record?.finish(round);
    shell.showProgress(count);
  },
  end: shell.end,
});

const input = createInput({
  stage: element,
  isControl: shell.isControl,
  press: session.press,
  reset,
  toggleFullscreen: createFullscreen(document.getElementById("fullscreen")),
});

function reset() {
  input.releaseAll();
  shell.reset();
  session.reset();
}
shell.onReset(reset);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") return;
  input.releaseAll();
  session.suspend();
});
