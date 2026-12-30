export function createStore() {
  let last = 0;
  return {
    update(now) {
      last = now;
    },
    on_action(down) {
      last = down;
    },
    get_last: () => last,
  };
}
