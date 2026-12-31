export function createFullscreen(button) {
  button.disabled = !document.fullscreenEnabled;

  function toggle() {
    if (button.disabled) return;
    button.blur();
    const change = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    change.catch(() => {});
  }
  button.addEventListener("click", toggle);

  return toggle;
}
