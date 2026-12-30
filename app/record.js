export function createRecord(variant, depth) {
  const trials = [];
  window.__bench = {
    variant,
    get depth() {
      const { depth: ms, interval, samples, source } = depth;
      return { ms, interval, samples, source };
    },
    trials,
  };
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
