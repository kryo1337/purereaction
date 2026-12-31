import { load, machines, stores } from "./versions.js";

const seed = 20261230n;

const readBytes = async (url) => (await fetch(url)).arrayBuffer();
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

async function prepare(entry) {
  const loop = await import(`./loop.js?version=${entry.name}`);
  return {
    name: entry.name,
    machine: await load(entry, readBytes),
    ...loop,
  };
}

function restart({ reset, seed_rng }) {
  if (!reset) return;
  reset();
  seed_rng(seed);
}

function checksum(machine, now) {
  if (machine.get_last) return [now, machine.get_last()];
  const values = [
    now,
    machine.get_state(),
    machine.get_last_reaction_ms() >>> 0,
  ];
  machine.reset();
  machine.on_action(1);
  machine.update(1);
  return [...values, machine.get_ready_deadline_ms() >>> 0];
}

function timeOnce({ machine, run }, downs, rounds) {
  restart(machine);
  const start = performance.now();
  const now = run(machine, downs, rounds);
  const ms = performance.now() - start;
  return { ms, sum: checksum(machine, now).join(" ") };
}

function shuffled(items) {
  const order = [...items];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

window.timeVersions = async ({ rounds, warmups, repeats }) => {
  if (!crossOriginIsolated) throw new Error("not cross-origin isolated");
  const jobs = [];
  for (const entry of [...machines, ...stores]) {
    const version = await prepare(entry);
    for (const [mix, downs] of Object.entries(version.mixes)) {
      jobs.push({ mix, downs, version, times: [], checksums: [] });
    }
  }
  for (const job of jobs) {
    const { machine, count } = job.version;
    if (!machine.get_state) continue;
    restart(machine);
    job.counts = count(machine, job.downs, rounds);
  }
  for (let i = -warmups; i < repeats; i++) {
    for (const { version, downs, times, checksums } of shuffled(jobs)) {
      await pause();
      const { ms, sum } = timeOnce(version, downs, rounds);
      if (i >= 0) times.push(ms);
      if (!checksums.includes(sum)) checksums.push(sum);
    }
  }
  return jobs.map(({ mix, version, counts, times, checksums }) => ({
    name: version.name,
    mix,
    counts,
    times,
    checksums,
  }));
};

window.timeFirstTrial = async (name) => {
  if (!crossOriginIsolated) throw new Error("not cross-origin isolated");
  const entry = machines.find((machine) => machine.name === name);
  const machine = await load(entry, readBytes);
  restart(machine);
  const press = (now) => {
    const start = performance.now();
    machine.update(now);
    machine.on_action(1);
    machine.update(now);
    return performance.now() - start;
  };
  performance.now();
  await pause();
  const startMs = press(1000);
  const green = machine.get_ready_deadline_ms() >>> 0;
  await pause();
  const endMs = press(green + 200);
  if (machine.get_state() !== 3) throw new Error(`${name} did not measure`);
  return { startMs, endMs };
};
