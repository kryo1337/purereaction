export function createInput({
  stage,
  isControl,
  press,
  reset,
  toggleFullscreen,
}) {
  let holder = null;

  function hold(source, { timeStamp }) {
    const handlerTime = performance.now();
    if (holder !== null) return;
    holder = source;
    press(timeStamp > 0 ? timeStamp : handlerTime, handlerTime);
  }

  function release(source) {
    if (holder === source) holder = null;
  }

  function pressPointer(e) {
    if (isControl(e.target)) return;
    const isOnStage = stage.contains(e.target);
    hold(e.pointerId, e);
    e.preventDefault();
    const { activeElement } = document;
    if (activeElement instanceof HTMLButtonElement) activeElement.blur();
    if (isOnStage) stage.setPointerCapture(e.pointerId);
  }

  const active = { capture: true, passive: false };
  const passive = { capture: true, passive: true };

  window.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button === 0) pressPointer(e);
    },
    active,
  );

  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.button !== 0) return;
      if (e.buttons & 1) pressPointer(e);
      else release(e.pointerId);
    },
    active,
  );

  window.addEventListener(
    "pointerup",
    (e) => {
      if (e.button === 0) e.preventDefault();
      release(e.pointerId);
    },
    active,
  );

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === "Space") {
        if (e.target instanceof HTMLButtonElement) return;
        if (!e.repeat) hold("Space", e);
        e.preventDefault();
      } else if (e.code === "KeyR" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        reset();
      } else if (
        e.code === "KeyF" &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.repeat
      ) {
        e.preventDefault();
        toggleFullscreen();
      }
    },
    active,
  );

  window.addEventListener(
    "keyup",
    (e) => {
      if (e.code === "Space") release("Space");
    },
    passive,
  );

  const releaseAll = () => {
    holder = null;
  };
  window.addEventListener("pointercancel", (e) => release(e.pointerId));
  window.addEventListener("blur", releaseAll);
  stage.addEventListener("contextmenu", (e) => e.preventDefault());

  return { releaseAll };
}
