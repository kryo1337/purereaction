const idle = 0;
const waiting = 1;
const ready = 2;
const measured = 3;
const falseStart = 4;

export function createReaction() {
  let rngHigh = 0;
  let rngLow = 0;
  let startMs = 0;
  let delayMs = 0;
  let reactionMs = 0;
  let phase = idle;
  let clicked = false;

  function randomUniform() {
    let high = rngHigh;
    let low = rngLow;
    if ((high | low) === 0) {
      high = 0x9e3779b9;
      low = 0x7f4a7c15;
    }
    low ^= (low >>> 12) | (high << 20);
    high ^= high >>> 12;
    high ^= (high << 25) | (low >>> 7);
    low ^= low << 25;
    low ^= (low >>> 27) | (high << 5);
    high ^= high >>> 27;
    rngHigh = high;
    rngLow = low;
    const lower = low & 0xffff;
    const upper = low >>> 16;
    const middle = upper * 0xdd1d + ((lower * 0xdd1d) >>> 16);
    const carry = lower * 0x4f6c + (middle & 0xffff);
    const top =
      upper * 0x4f6c +
      (middle >>> 16) +
      (carry >>> 16) +
      Math.imul(high, 0x4f6cdd1d) +
      Math.imul(low, 0x2545f491);
    const bottom = Math.imul(low, 0x4f6cdd1d);
    return (
      ((top >>> 0) * 0x200000 + (bottom >>> 11)) * 1.1102230246251565e-16 +
      5.551115123125783e-17
    );
  }

  function randomDelayMs() {
    let delay;
    do {
      const first = Math.log(randomUniform());
      delay = 1500 - 800 * (first + Math.log(randomUniform()));
    } while (delay > 4000);
    return Math.trunc(delay);
  }

  function reset() {
    startMs = 0;
    reactionMs = 0;
    phase = idle;
    clicked = false;
  }

  return {
    reset,
    init(_width, _height) {
      reset();
    },
    seed_rng(seed) {
      rngHigh = Number(BigInt.asUintN(32, seed >> 32n)) | 0;
      rngLow = Number(BigInt.asUintN(32, seed)) | 0;
    },
    update(now) {
      const nowMs = now >>> 0;
      const elapsed = startMs > 0 && nowMs >= startMs ? nowMs - startMs : 0;
      if (phase === waiting) {
        if (!clicked && elapsed < delayMs) return;
        phase = clicked ? falseStart : ready;
      } else if (!clicked) {
        return;
      } else if (phase === ready) {
        reactionMs = elapsed;
        phase = measured;
      } else {
        delayMs = randomDelayMs();
        phase = waiting;
      }
      clicked = false;
      startMs = nowMs;
    },
    on_action(down) {
      if (down | 0) clicked = true;
    },
    rebase_ready(now) {
      if (phase === ready) startMs = now >>> 0;
    },
    get_state: () => phase,
    get_last_reaction_ms: () => reactionMs,
    get_ready_deadline_ms: () =>
      phase === waiting ? (startMs + delayMs) >>> 0 : 0,
  };
}
