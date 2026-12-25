import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

async function load(path) {
  const { instance } = await WebAssembly.instantiate(
    await readFile(new URL(path, import.meta.url)),
    {},
  );
  return instance.exports;
}

const mask = 0xffffffffffffffffn;

function same(zig, blood, trail) {
  assert.equal(blood.get_state(), zig.get_state(), trail());
  assert.equal(blood.get_last_reaction_ms(), zig.get_last_reaction_ms(), trail());
  const wait = blood.get_ready_deadline_ms() - zig.get_ready_deadline_ms();
  assert.ok(Math.abs(wait | 0) <= 1, trail());
  return wait;
}

test("both cores wait equally long for the same seeds", async () => {
  const zig = await load("./reaction-zig.wasm");
  const blood = await load("../reaction.wasm");
  let different = 0;
  for (let i = 0; i < 200000; i++) {
    const seed = (BigInt(i) * 0x9e3779b97f4a7c15n) & mask;
    for (const core of [zig, blood]) {
      core.reset();
      core.seed_rng(seed);
    }
    for (let round = 0; round < 5; round++) {
      for (const core of [zig, blood]) {
        core.on_action(1);
        core.update(1000);
      }
      if (same(zig, blood, () => `seed ${seed}, round ${round}`)) different++;
      for (const core of [zig, blood]) {
        core.on_action(1);
        core.update(1000);
      }
    }
  }
  console.log(`${different} of 1000000 waits differ by 1 ms`);
});

test("both cores answer the same after every call of random games", async () => {
  let x = 0x12345678;
  const random = (n) => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) % n;
  };
  const reached = new Set();
  for (let game = 0; game < 2000; game++) {
    const zig = await load("./reaction-zig.wasm");
    const blood = await load("../reaction.wasm");
    const calls = [];
    const call = (name, ...args) => {
      calls.push(`${name}(${args})`);
      assert.equal(blood[name](...args), zig[name](...args));
      reached.add(zig.get_state());
      return same(zig, blood, () => calls.join(" "));
    };
    same(zig, blood, () => "fresh");
    if (game % 10) call("seed_rng", (BigInt(game) * 0x9e3779b97f4a7c15n) & mask);
    let now = [0, 1000, 0x7ffff000, 0xf0000000][random(4)];
    for (let i = 0; i < 200; i++) {
      const pick = random(100);
      if (pick < 60) {
        now = now + random(400);
        if (now === Math.min(...[zig, blood].map((core) => core.get_ready_deadline_ms() >>> 0)))
          now++;
        call("update", now | 0);
      } else if (pick < 80) {
        call("on_action", random(3));
        call("update", now | 0);
      } else if (pick < 85) call("on_action", random(3));
      else if (pick < 90) call("rebase_ready", (now + random(20)) | 0);
      else if (pick < 95) call("update", Math.max(0, now - random(3000)) | 0);
      else if (pick < 97) call("reset");
      else if (pick < 98) call("init", random(2000), random(2000));
      else call("seed_rng", BigInt(random(5)));
    }
  }
  assert.deepEqual([...reached].sort(), [0, 1, 2, 3, 4]);
});
