import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const wasm = await readFile(new URL("../reaction.wasm", import.meta.url));
const IDLE = 0;
const WAITING = 1;
const READY = 2;
const MEASURED = 3;
const FALSE_START = 4;

async function load(seed = 1n) {
  const { instance } = await WebAssembly.instantiate(wasm, {});
  const core = instance.exports;
  core.init(480, 270);
  core.seed_rng(seed);
  return core;
}

function press(core, now) {
  core.update(now);
  core.on_action(1);
  core.update(now);
  core.on_action(0);
}

test("starts idle and stays idle without a press", async () => {
  const core = await load();
  assert.equal(core.get_state(), IDLE);
  core.update(5000);
  core.on_action(0);
  core.update(9000);
  assert.equal(core.get_state(), IDLE);
  assert.equal(core.get_ready_deadline_ms(), 0);
  assert.equal(core.get_last_reaction_ms(), 0);
});

test("a press starts waiting, the deadline makes it ready, a press measures", async () => {
  const core = await load();
  press(core, 1000);
  assert.equal(core.get_state(), WAITING);
  const deadline = core.get_ready_deadline_ms();
  core.update(deadline - 1);
  assert.equal(core.get_state(), WAITING);
  core.update(deadline);
  assert.equal(core.get_state(), READY);
  assert.equal(core.get_ready_deadline_ms(), 0);
  core.update(deadline + 100);
  assert.equal(core.get_state(), READY);
  press(core, deadline + 234);
  assert.equal(core.get_state(), MEASURED);
  assert.equal(core.get_last_reaction_ms(), 234);
  press(core, deadline + 1000);
  assert.equal(core.get_state(), WAITING);
  assert.equal(core.get_last_reaction_ms(), 234);
});

test("a press while waiting is a false start, the next press waits again", async () => {
  const core = await load();
  press(core, 1000);
  press(core, core.get_ready_deadline_ms() - 1);
  assert.equal(core.get_state(), FALSE_START);
  assert.equal(core.get_ready_deadline_ms(), 0);
  assert.equal(core.get_last_reaction_ms(), 0);
  press(core, 9000);
  assert.equal(core.get_state(), WAITING);
  assert.ok(core.get_ready_deadline_ms() >= 10500);
});

test("rebase_ready moves the start of the reaction only when ready", async () => {
  const core = await load();
  press(core, 1000);
  const deadline = core.get_ready_deadline_ms();
  core.rebase_ready(3);
  assert.equal(core.get_ready_deadline_ms(), deadline);
  core.update(deadline);
  core.rebase_ready(deadline + 16);
  press(core, deadline + 216);
  assert.equal(core.get_last_reaction_ms(), 200);
});

test("a press older than the start of ready measures zero", async () => {
  const core = await load();
  press(core, 1000);
  const deadline = core.get_ready_deadline_ms();
  core.update(deadline + 10);
  press(core, deadline + 5);
  assert.equal(core.get_state(), MEASURED);
  assert.equal(core.get_last_reaction_ms(), 0);
});

test("reset and init return to idle from every state and drop a pending press", async () => {
  for (const clear of ["reset", "init"]) {
    for (const target of [IDLE, WAITING, READY, MEASURED, FALSE_START]) {
      const core = await load();
      if (target !== IDLE) press(core, 1000);
      if (target === FALSE_START) press(core, 1001);
      if (target === READY || target === MEASURED) {
        const deadline = core.get_ready_deadline_ms();
        core.update(deadline);
        if (target === MEASURED) press(core, deadline + 200);
      }
      assert.equal(core.get_state(), target);
      core.on_action(1);
      core[clear](480, 270);
      core.update(9000);
      assert.equal(core.get_state(), IDLE);
      assert.equal(core.get_last_reaction_ms(), 0);
      assert.equal(core.get_ready_deadline_ms(), 0);
    }
  }
});

test("waiting times stay inside 1500 to 4000 ms and vary", async () => {
  const core = await load();
  const seen = new Set();
  for (let i = 0; i < 20000; i++) {
    core.reset();
    core.seed_rng((BigInt(i) * 0x9e3779b97f4a7c15n) & 0xffffffffffffffffn);
    for (let round = 0; round < 3; round++) {
      press(core, 1000);
      const wait = core.get_ready_deadline_ms() - 1000;
      assert.ok(wait >= 1500 && wait <= 4000, `seed ${i}: ${wait}`);
      seen.add(wait);
      press(core, 1000);
    }
  }
  assert.ok(seen.size > 2000, `${seen.size} distinct waits`);
});

test("the same seed gives the same waits and seed zero is usable", async () => {
  const waits = async (seed) => {
    const core = await load(seed);
    return Array.from({ length: 50 }, () => {
      press(core, 1000);
      const wait = core.get_ready_deadline_ms() - 1000;
      press(core, 1000);
      return wait;
    });
  };
  assert.deepEqual(await waits(42n), await waits(42n));
  assert.notDeepEqual(await waits(42n), await waits(43n));
  assert.ok(new Set(await waits(0n)).size > 1);
});
