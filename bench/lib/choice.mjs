const tieMs = 0.5;

const sizeOf = ({ median }) => Math.abs(median);

function whyOut({ n, wrong }) {
  if (wrong) return `${wrong} wrong ${wrong === 1 ? "result" : "results"}`;
  return n < 2 ? "too few kept trials" : null;
}

export function chooseWinner(candidates) {
  const out = candidates
    .filter(whyOut)
    .map((candidate) => ({ name: candidate.name, why: whyOut(candidate) }));
  const left = candidates
    .filter((candidate) => !whyOut(candidate))
    .sort((a, b) => sizeOf(a) - sizeOf(b));
  if (!left.length) return { winner: null, step: "all out", tied: [], out };
  const [smallest] = left;
  const tied = left.filter(
    (candidate) => sizeOf(candidate) - sizeOf(smallest) <= tieMs,
  );
  const winner = tied.reduce((best, next) => (next.sd < best.sd ? next : best));
  let step = "SD";
  if (left.length === 1) step = "only one left";
  else if (tied.length === 1) step = "median";
  return {
    winner: winner.name,
    step,
    tied: tied.map(({ name }) => name),
    out,
  };
}

function listNames(names) {
  const last = names.at(-1);
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${last}`
    : last;
}

export function describeChoice({ winner, step, tied, out }) {
  const outs = out.map(({ name, why }) => `${name} (${why})`).join(", ");
  if (!winner) {
    return `There is no winner, because every variant is out: ${outs}.`;
  }
  const left = outs ? " that is left" : "";
  const reasons = {
    "only one left": `The winner is **${winner}**: it is the only variant that is not out.`,
    median: `The winner is **${winner}**, decided by the median: no other variant${left} has an absolute median within ${tieMs} ms of it.`,
    SD: `The winner is **${winner}**, decided by the SD: the absolute medians of ${listNames(tied)} are within ${tieMs} ms of the smallest one${left}, and ${winner} has the smallest SD of them.`,
  };
  return outs ? `Out: ${outs}. ${reasons[step]}` : reasons[step];
}
