const steps = Int32Array.of(
  20,
  20,
  17,
  17,
  17,
  17,
  17,
  17,
  17,
  17,
  17,
  4000,
  17,
  200,
  1000,
  300,
);

export const mixes = {
  presses: Int32Array.of(1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0),
  quiet: new Int32Array(16),
};

export function run({ update, on_action }, downs, rounds) {
  let now = 0;
  for (let i = 0; i < rounds; i++) {
    now += steps[i & 15];
    update(now);
    on_action(downs[i & 15]);
  }
  return now;
}

export function count({ update, on_action, get_state }, downs, rounds) {
  const states = [0, 0, 0, 0, 0];
  let presses = 0;
  let delays = 0;
  let before = 0;
  let now = 0;
  for (let i = 0; i < rounds; i++) {
    now += steps[i & 15];
    update(now);
    on_action(downs[i & 15]);
    presses += downs[i & 15];
    const state = get_state();
    states[state]++;
    if (state === 1 && before !== 1) delays++;
    before = state;
  }
  return { states, presses, delays };
}
