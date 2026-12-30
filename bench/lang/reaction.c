#include <stdint.h>

#define EXPORT(name) __attribute__((export_name(name)))

enum phase { IDLE, WAITING, READY, MEASURED, FALSE_START };

static struct {
  uint64_t rng;
  uint32_t start_ms;
  uint32_t delay_ms;
  uint32_t reaction_ms;
  uint8_t phase;
  uint8_t clicked;
} game;

static double ln(double value) {
  union {
    double number;
    uint64_t bits;
  } x = {value};
  uint64_t offset = x.bits - 0x3fe6a09e00000000;
  double k = (int32_t)((int64_t)offset >> 52);
  x.bits -= offset & 0xfff0000000000000;
  double f = x.number - 1.0;
  double hfsq = 0.5 * f * f;
  double s = f / (2.0 + f);
  double z = s * s;
  double w = z * z;
  double even = w * (3.999999999940941908e-01 +
                     w * (2.222219843214978396e-01 +
                          w * 1.531383769920937332e-01));
  double odd = z * (6.666666666666735130e-01 +
                    w * (2.857142874366239149e-01 +
                         w * (1.818357216161805012e-01 +
                              w * 1.479819860511658591e-01)));
  return s * (hfsq + (odd + even)) + k * 1.90821492927058770002e-10 - hfsq + f +
         k * 6.93147180369123816490e-01;
}

static double random_uniform(void) {
  uint64_t rng = game.rng ? game.rng : 0x9e3779b97f4a7c15;
  rng ^= rng >> 12;
  rng ^= rng << 25;
  rng ^= rng >> 27;
  game.rng = rng;
  return (double)(rng * 0x2545f4914f6cdd1d >> 11) * 0x1p-53 + 0x1p-54;
}

static uint32_t random_delay_ms(void) {
  double delay;
  do {
    double first = ln(random_uniform());
    delay = 1500.0 - 800.0 * (first + ln(random_uniform()));
  } while (delay > 4000.0);
  return (uint32_t)delay;
}

EXPORT("reset") void reset(void) {
  game.start_ms = 0;
  game.reaction_ms = 0;
  game.phase = IDLE;
  game.clicked = 0;
}

EXPORT("init") void init(uint32_t width, uint32_t height) {
  (void)width;
  (void)height;
  reset();
}

EXPORT("seed_rng") void seed_rng(uint64_t seed) { game.rng = seed; }

EXPORT("update") void update(uint32_t now_ms) {
  uint32_t start_ms = game.start_ms;
  uint32_t elapsed = start_ms && now_ms >= start_ms ? now_ms - start_ms : 0;
  if (game.phase == WAITING) {
    if (!game.clicked && elapsed < game.delay_ms) return;
    game.phase = game.clicked ? FALSE_START : READY;
  } else if (!game.clicked) {
    return;
  } else if (game.phase == READY) {
    game.reaction_ms = elapsed;
    game.phase = MEASURED;
  } else {
    game.delay_ms = random_delay_ms();
    game.phase = WAITING;
  }
  game.clicked = 0;
  game.start_ms = now_ms;
}

EXPORT("on_action") void on_action(uint32_t down) {
  if (down) game.clicked = 1;
}

EXPORT("rebase_ready") void rebase_ready(uint32_t now_ms) {
  if (game.phase == READY) game.start_ms = now_ms;
}

EXPORT("get_state") uint32_t get_state(void) { return game.phase; }

EXPORT("get_last_reaction_ms") uint32_t get_last_reaction_ms(void) {
  return game.reaction_ms;
}

EXPORT("get_ready_deadline_ms") uint32_t get_ready_deadline_ms(void) {
  return game.phase == WAITING ? game.start_ms + game.delay_ms : 0;
}
