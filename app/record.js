export function createRecord() {
  const trials = [];
  window.__bench = { trials };
  return {
    arm({ trial, deadline }) {
      const detail = { trial, deadline };
      window.dispatchEvent(new CustomEvent("bench:arm", { detail }));
    },
    finish(round) {
      trials.push(round);
    },
  };
}
