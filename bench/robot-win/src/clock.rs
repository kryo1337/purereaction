pub const NS_PER_MS: i64 = 1_000_000;
pub const NS_PER_S: i64 = 1_000_000_000;

const FILETIME_STEP_NS: i64 = 100;
const FILETIME_STEPS_TO_1970: i64 = 116_444_736_000_000_000;

pub fn ms_to_ns(ms: f64) -> i64 {
    (ms * 1e6) as i64
}

pub fn ticks_to_ns(ticks: i64, frequency: i64) -> i64 {
    let ns = i128::from(ticks) * i128::from(NS_PER_S) / i128::from(frequency.max(1));
    i64::try_from(ns).unwrap_or(i64::MAX)
}

pub fn filetime_to_unix_ns(high: u32, low: u32) -> i64 {
    let steps = (i64::from(high) << 32) | i64::from(low);
    steps
        .saturating_sub(FILETIME_STEPS_TO_1970)
        .saturating_mul(FILETIME_STEP_NS)
}

pub fn refresh_ns(refresh_mhz: u32) -> Option<i64> {
    (refresh_mhz > 0).then(|| NS_PER_S * 1000 / i64::from(refresh_mhz))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ticks_become_ns_without_overflow() {
        assert_eq!(ticks_to_ns(1 << 50, 10_000_000), (1 << 50) * 100);
        assert_eq!(
            ticks_to_ns((1 << 50) + 1, 10_000_000),
            (1 << 50) * 100 + 100
        );
        assert_eq!(ticks_to_ns(24_000_001, 24_000_000), 1_000_000_041);
        assert_eq!(ticks_to_ns(i64::MAX, 1), i64::MAX);
    }

    #[test]
    fn a_zero_frequency_does_not_divide_by_zero() {
        assert_eq!(ticks_to_ns(3, 0), 3 * NS_PER_S);
    }

    #[test]
    fn filetime_counts_from_1970() {
        let steps = FILETIME_STEPS_TO_1970 + 12_345;
        let (high, low) = ((steps >> 32) as u32, steps as u32);
        assert_eq!(filetime_to_unix_ns(high, low), 1_234_500);
    }

    #[test]
    fn refresh_of_an_unknown_rate_is_missing() {
        assert_eq!(refresh_ns(60_000), Some(16_666_666));
        assert_eq!(refresh_ns(240_000), Some(4_166_666));
        assert_eq!(refresh_ns(0), None);
    }
}
