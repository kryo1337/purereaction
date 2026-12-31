pub const NS_PER_MS: i64 = 1_000_000;
pub const NS_PER_S: i64 = 1_000_000_000;

pub fn now_ns() -> i64 {
    let mut time = timespec(0);
    unsafe { libc::clock_gettime(libc::CLOCK_MONOTONIC, &mut time) };
    time.tv_sec * NS_PER_S + time.tv_nsec
}

pub fn timespec(ns: i64) -> libc::timespec {
    libc::timespec {
        tv_sec: ns / NS_PER_S,
        tv_nsec: ns % NS_PER_S,
    }
}

pub fn event_time_ns(sec_hi: u32, sec_lo: u32, nsec: u32) -> i64 {
    let seconds = (i64::from(sec_hi) << 32) | i64::from(sec_lo);
    seconds * NS_PER_S + i64::from(nsec)
}

pub fn ms_to_ns(ms: f64) -> i64 {
    (ms * 1e6) as i64
}

pub fn spin_until(deadline: i64) {
    while now_ns() < deadline {
        std::hint::spin_loop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn event_time_joins_both_halves_of_the_seconds() {
        assert_eq!(event_time_ns(0, 12, 34), 12_000_000_034);
        assert_eq!(event_time_ns(1, 0, 5), (1 << 32) * NS_PER_S + 5);
    }
}
