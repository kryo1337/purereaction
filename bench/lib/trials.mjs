export const dropLimitMs = 0.2;
export const wrongLimitMs = 8.33;

export const labelOf = ({ target, load }) =>
  load ? `${target}, ${load} ms load` : target;

export const isKept = ({ reason, dropped }) => !reason && !dropped;

export const isWrong = (trial) =>
  isKept(trial) && Math.abs(trial.values.result) > wrongLimitMs;

export const gridFlips = 3;

const wrap = (value, period) => ((value % period) + period) % period;

function refreshWait({ chainFlipNs, refreshNs, greenNs }) {
  const flips = (chainFlipNs ?? []).slice(1);
  if (flips.length < gridFlips) return null;
  const [first] = flips;
  const half = refreshNs / 2;
  const earliest = Math.min(
    ...flips.map((flip) => wrap(flip - first + half, refreshNs) - half),
  );
  return wrap(first + earliest - greenNs, refreshNs) / 1e6;
}

function derive(record, shownLater) {
  const { key, attempt, trial, input, run, robot, page } = record;
  const place = { label: labelOf(record), input, run };
  const later = shownLater.get(`${key} ${attempt} ${trial}`);
  const shown = page?.shown ?? later?.shown;
  const shownFromExact = Boolean(later?.fromExact);
  const reason =
    record.reason ?? (shown == null ? "session not finished" : null);
  if (reason) return { ...place, reason, refused: Boolean(record.refused) };
  const green = robot.greenNs / 1e6;
  const onMonotonic = (pageTime) => pageTime + record.navigationStartMs;
  const elapsed = (robot.sendBeforeNs - robot.greenNs) / 1e6;
  const values = { result: shown - elapsed };
  if (page.exact != null) values.exact = page.exact - elapsed;
  if (page.onsetMs != null) values.onset = onMonotonic(page.onsetMs) - green;
  else if (page.wallOnsetMs != null) {
    values.onset = page.wallOnsetMs + record.wallOffsetMs - green;
  }
  if (page.deadlineMs != null) {
    values.draw = green - onMonotonic(page.deadlineMs);
  }
  const wait = refreshWait(robot);
  if (wait != null) {
    values.refresh = wait;
    values.atRefresh = values.result + wait;
  }
  const gaps = [robot.transitionGapNs, robot.overshootNs];
  return {
    ...place,
    values,
    dropped: Math.max(...gaps) / 1e6 > dropLimitMs,
    dropStrict: robot.dropStrict,
    shownInState: page.shownFrom === "page state",
    shownFromExact,
    onsetFromDate: page.onsetMs == null && page.wallOnsetMs != null,
    source: page.source,
    roundsToShown:
      page.exact == null || shownFromExact
        ? null
        : Math.round(page.exact) === shown,
  };
}

export function groupTrials(records) {
  const shownLater = new Map(
    records
      .filter(({ kind }) => kind === "shown")
      .map((record) => [
        `${record.key} ${record.attempt} ${record.trial}`,
        record,
      ]),
  );
  const groups = new Map();
  for (const planned of records[0].runs) {
    const label = labelOf(planned);
    for (const input of [...new Set(planned.inputs)].sort()) {
      const name = `${label} | ${input === "space" ? "Space" : input}`;
      if (!groups.has(name)) groups.set(name, { label, input, trials: [] });
    }
  }
  const trials = records
    .filter(({ kind }) => kind === "trial")
    .map((record) => derive(record, shownLater));
  for (const group of groups.values()) {
    group.trials = trials.filter(
      ({ label, input }) => label === group.label && input === group.input,
    );
  }
  return new Map([...groups].sort(([a], [b]) => a.localeCompare(b)));
}
