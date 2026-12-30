const STATES = ["idle", "wait", "green", "measured", "early"];

function readWasm() {
  if (!self.__WASM_B64)
    return fetch(new URL("../reaction.wasm", import.meta.url));
  return fetch("data:application/wasm;base64," + self.__WASM_B64);
}

export async function loadCore() {
  const bytes = await (await readWasm()).arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const exp = instance.exports;
  let lastPress = 0;

  function reset() {
    const [high, low] = crypto.getRandomValues(new Uint32Array(2));
    exp.reset();
    exp.seed_rng((BigInt(high) << 32n) | BigInt(low));
  }
  reset();

  return {
    reset,
    press(time) {
      const ms = Math.floor(time);
      lastPress = ms;
      exp.update(ms);
      exp.on_action(1);
      exp.update(ms);
      return STATES[exp.get_state()];
    },
    deadline: () =>
      lastPress + ((exp.get_ready_deadline_ms() - lastPress) >>> 0),
  };
}
