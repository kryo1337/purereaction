#![no_std]

use core::cell::UnsafeCell;
use core::panic::PanicInfo;

#[derive(Clone, Copy, PartialEq)]
enum Phase {
    Idle,
    Waiting,
    Ready,
    Measured,
    FalseStart,
}

struct Game {
    rng: u64,
    start_ms: u32,
    delay_ms: u32,
    reaction_ms: u32,
    phase: Phase,
    clicked: bool,
}

struct Shared(UnsafeCell<Game>);

unsafe impl Sync for Shared {}

static GAME: Shared = Shared(UnsafeCell::new(Game {
    rng: 0,
    start_ms: 0,
    delay_ms: 0,
    reaction_ms: 0,
    phase: Phase::Idle,
    clicked: false,
}));

#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

fn game() -> &'static mut Game {
    unsafe { &mut *GAME.0.get() }
}

fn ln(value: f64) -> f64 {
    let bits = value.to_bits();
    let offset = bits.wrapping_sub(0x3fe6a09e00000000);
    let k = ((offset as i64) >> 52) as i32 as f64;
    let f = f64::from_bits(bits.wrapping_sub(offset & 0xfff0000000000000)) - 1.0;
    let hfsq = 0.5 * f * f;
    let s = f / (2.0 + f);
    let z = s * s;
    let w = z * z;
    let even = w
        * (3.999999999940941908e-01
            + w * (2.222219843214978396e-01 + w * 1.531383769920937332e-01));
    let odd = z
        * (6.666666666666735130e-01
            + w * (2.857142874366239149e-01
                + w * (1.818357216161805012e-01 + w * 1.479819860511658591e-01)));
    s * (hfsq + (odd + even)) + k * 1.90821492927058770002e-10 - hfsq
        + f
        + k * 6.93147180369123816490e-01
}

fn random_uniform(rng: &mut u64) -> f64 {
    if *rng == 0 {
        *rng = 0x9e3779b97f4a7c15;
    }
    *rng ^= *rng >> 12;
    *rng ^= *rng << 25;
    *rng ^= *rng >> 27;
    (rng.wrapping_mul(0x2545f4914f6cdd1d) >> 11) as f64 * 1.1102230246251565e-16
        + 5.551115123125783e-17
}

fn random_delay_ms(rng: &mut u64) -> u32 {
    loop {
        let logs = ln(random_uniform(rng)) + ln(random_uniform(rng));
        let delay = 1500.0 - 800.0 * logs;
        if delay <= 4000.0 {
            break delay as u32;
        }
    }
}

#[no_mangle]
pub extern "C" fn reset() {
    let g = game();
    g.start_ms = 0;
    g.reaction_ms = 0;
    g.phase = Phase::Idle;
    g.clicked = false;
}

#[no_mangle]
pub extern "C" fn init(_width: u32, _height: u32) {
    reset();
}

#[no_mangle]
pub extern "C" fn seed_rng(seed: u64) {
    game().rng = seed;
}

#[no_mangle]
pub extern "C" fn update(now_ms: u32) {
    let g = game();
    let elapsed = if g.start_ms > 0 && now_ms >= g.start_ms {
        now_ms - g.start_ms
    } else {
        0
    };
    g.phase = match g.phase {
        Phase::Waiting if g.clicked => Phase::FalseStart,
        Phase::Waiting if elapsed >= g.delay_ms => Phase::Ready,
        Phase::Waiting => return,
        _ if !g.clicked => return,
        Phase::Ready => {
            g.reaction_ms = elapsed;
            Phase::Measured
        }
        _ => {
            g.delay_ms = random_delay_ms(&mut g.rng);
            Phase::Waiting
        }
    };
    g.clicked = false;
    g.start_ms = now_ms;
}

#[no_mangle]
pub extern "C" fn on_action(down: u32) {
    if down != 0 {
        game().clicked = true;
    }
}

#[no_mangle]
pub extern "C" fn rebase_ready(now_ms: u32) {
    let g = game();
    if g.phase == Phase::Ready {
        g.start_ms = now_ms;
    }
}

#[no_mangle]
pub extern "C" fn get_state() -> u32 {
    game().phase as u32
}

#[no_mangle]
pub extern "C" fn get_last_reaction_ms() -> u32 {
    game().reaction_ms
}

#[no_mangle]
pub extern "C" fn get_ready_deadline_ms() -> u32 {
    let g = game();
    if g.phase == Phase::Waiting {
        g.start_ms.wrapping_add(g.delay_ms)
    } else {
        0
    }
}
