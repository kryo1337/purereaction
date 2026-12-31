export function keepBusy(load) {
  const loads = [];
  window.benchLoads = loads;
  addEventListener("bench:arm", ({ detail: { trial, deadline } }) => {
    const entry = { trial, loadBeginMs: null, loadEndMs: null };
    loads.push(entry);
    const work = () => {
      entry.loadBeginMs = performance.now() - deadline;
      while (performance.now() < deadline + load / 2);
      entry.loadEndMs = performance.now() - deadline;
    };
    setTimeout(work, deadline - load / 2 - performance.now());
  });
}

export async function readLoad(page, trial) {
  const entry = await page
    .evaluate(
      (wanted) => window.benchLoads.find(({ trial }) => trial === wanted),
      trial,
    )
    .catch(() => null);
  return {
    loadBeginMs: entry?.loadBeginMs ?? null,
    loadEndMs: entry?.loadEndMs ?? null,
  };
}
