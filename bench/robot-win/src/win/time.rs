use crate::clock::{NS_PER_MS, filetime_to_unix_ns, ticks_to_ns};
use crate::json::Line;
use std::sync::OnceLock;
use std::time::Duration;
use windows::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};
use windows::Win32::System::SystemInformation::GetSystemTimePreciseAsFileTime;

const SPIN_NS: i64 = 2 * NS_PER_MS;
const CLOCK_TRIES: usize = 5;

pub fn frequency() -> i64 {
    static FREQUENCY: OnceLock<i64> = OnceLock::new();
    *FREQUENCY.get_or_init(|| {
        let mut frequency = 0;
        let _ = unsafe { QueryPerformanceFrequency(&mut frequency) };
        frequency
    })
}

pub fn now_ns() -> i64 {
    let mut ticks = 0;
    let _ = unsafe { QueryPerformanceCounter(&mut ticks) };
    qpc_to_ns(ticks)
}

pub fn qpc_to_ns(ticks: i64) -> i64 {
    ticks_to_ns(ticks, frequency())
}

pub fn until(deadline: i64) -> Duration {
    Duration::from_nanos(u64::try_from(deadline.saturating_sub(now_ns())).unwrap_or(0))
}

pub fn wait_until(deadline: i64) {
    loop {
        let rest = until(deadline.saturating_sub(SPIN_NS));
        if rest.is_zero() {
            break;
        }
        std::thread::sleep(rest);
    }
    while now_ns() < deadline {
        std::hint::spin_loop();
    }
}

pub fn compare_clocks() -> Result<Line, String> {
    let tries = (0..CLOCK_TRIES).map(|_| {
        let before = now_ns();
        let wall = unsafe { GetSystemTimePreciseAsFileTime() };
        let bracket = now_ns() - before;
        let unix = filetime_to_unix_ns(wall.dwHighDateTime, wall.dwLowDateTime);
        (bracket, before + bracket / 2, unix)
    });
    let (bracket, qpc, unix) = tries
        .min_by_key(|&(bracket, ..)| bracket)
        .ok_or("the clocks were not read")?;
    Ok(Line::new("clock", "ok")
        .value("qpcNs", qpc)
        .value("unixNs", unix)
        .value("bracketNs", bracket))
}
