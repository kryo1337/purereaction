pub const DROP_LIMIT_NS: i64 = 200_000;

pub const GRID_LIMIT_NS: i64 = 30_000;
const GRID_STEPS: i64 = 3;

fn on_grid(earlier: i64, later: i64, refresh_ns: i64) -> bool {
    (1..=GRID_STEPS).any(|steps| (later - earlier - steps * refresh_ns).abs() <= GRID_LIMIT_NS)
}

pub fn grid_anchor(flips: &[i64], refresh_ns: i64) -> Option<i64> {
    flips.windows(3).rev().find_map(|window| {
        let steady =
            on_grid(window[0], window[1], refresh_ns) && on_grid(window[1], window[2], refresh_ns);
        steady.then_some(window[2])
    })
}

pub fn first_point_from(anchor: i64, from: i64, refresh_ns: i64) -> i64 {
    from + (anchor - from).rem_euclid(refresh_ns)
}

pub fn waits(ready: &[i64], flips: &[Option<i64>]) -> Vec<i64> {
    ready
        .iter()
        .zip(flips)
        .filter_map(|(ready, flip)| flip.map(|flip| flip - ready))
        .collect()
}

pub fn waited_for_damage(
    armed: i64,
    ready: i64,
    earlier_ready: Option<i64>,
    refresh_ns: i64,
) -> bool {
    let waited_long = ready - armed > 2 * refresh_ns;
    let armed_at_once = earlier_ready.is_some_and(|earlier| armed - earlier < refresh_ns / 2);
    waited_long || armed_at_once
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Interval {
    pub end: i64,
    pub length: i64,
}

pub fn interval_limit(refresh_ns: i64) -> i64 {
    refresh_ns * 3 / 2
}

pub fn flip_after(ready: i64, flips: &[i64], refresh_ns: i64) -> Option<usize> {
    let index = flips.partition_point(|&flip| flip <= ready);
    let flip = *flips.get(index)?;
    (flip < ready + interval_limit(refresh_ns)).then_some(index)
}

pub fn pair_flips(ready: &[i64], flips: &[i64], refresh_ns: i64) -> Vec<Option<usize>> {
    let mut pairs: Vec<Option<usize>> = ready
        .iter()
        .map(|&at| flip_after(at, flips, refresh_ns))
        .collect();
    for index in 1..pairs.len() {
        if pairs[index - 1] == pairs[index] {
            pairs[index - 1] = None;
        }
    }
    pairs
}

pub fn intervals(times: &[i64]) -> Vec<Interval> {
    times
        .windows(2)
        .map(|pair| Interval {
            end: pair[1],
            length: pair[1] - pair[0],
        })
        .collect()
}

pub fn lengths(times: &[i64]) -> Vec<i64> {
    intervals(times)
        .iter()
        .map(|interval| interval.length)
        .collect()
}

pub fn over_limit(times: &[i64], refresh_ns: i64) -> Vec<Interval> {
    let mut gaps = intervals(times);
    gaps.retain(|gap| gap.length > interval_limit(refresh_ns));
    gaps
}

#[cfg(test)]
mod tests {
    use super::*;

    const REFRESH: i64 = 1000;

    #[test]
    fn a_frame_gets_the_first_flip_after_it() {
        let ready = [100, 1100, 2100];
        let flips = [50, 900, 1900, 2900];
        let expected = vec![Some(1), Some(2), Some(3)];
        assert_eq!(pair_flips(&ready, &flips, REFRESH), expected);
    }

    #[test]
    fn a_flip_too_late_or_not_after_the_frame_does_not_count() {
        assert_eq!(flip_after(100, &[100, 1600], REFRESH), None);
        assert_eq!(flip_after(100, &[100, 1599], REFRESH), Some(1));
        assert_eq!(flip_after(100, &[], REFRESH), None);
    }

    #[test]
    fn one_flip_belongs_to_the_later_of_two_frames() {
        let pairs = pair_flips(&[100, 900], &[1400], REFRESH);
        assert_eq!(pairs, vec![None, Some(0)]);
        let missing = pair_flips(&[100, 5000, 9000], &[], REFRESH);
        assert_eq!(missing, vec![None; 3]);
    }

    #[test]
    fn three_flips_whole_refreshes_apart_anchor_the_grid() {
        const MS: i64 = 1_000_000;
        let steady = [300_000, 5 * MS, 9 * MS, 17_020_000, 21 * MS];
        assert_eq!(grid_anchor(&steady, 4 * MS), Some(21 * MS));
        let early_only = [5 * MS, 9 * MS, 13 * MS, 14 * MS];
        assert_eq!(grid_anchor(&early_only, 4 * MS), Some(13 * MS));
        let uneven = [5 * MS, 9 * MS, 13_100_000, 17 * MS];
        assert_eq!(grid_anchor(&uneven, 4 * MS), None);
        let too_far = [5 * MS, 9 * MS, 25 * MS];
        assert_eq!(grid_anchor(&too_far, 4 * MS), None);
        assert_eq!(grid_anchor(&[5 * MS, 9 * MS], 4 * MS), None);
    }

    #[test]
    fn the_first_grid_point_from_a_time() {
        assert_eq!(first_point_from(8000, 4300, REFRESH), 5000);
        assert_eq!(first_point_from(8000, 5000, REFRESH), 5000);
        assert_eq!(first_point_from(8000, 5001, REFRESH), 6000);
        assert_eq!(first_point_from(8000, 9200, REFRESH), 10000);
    }

    #[test]
    fn a_capture_that_waited_or_was_armed_at_once_missed_no_frame() {
        assert!(waited_for_damage(1000, 9000, None, REFRESH));
        assert!(waited_for_damage(1400, 1900, Some(1000), REFRESH));
        assert!(!waited_for_damage(1600, 1900, Some(1000), REFRESH));
        assert!(!waited_for_damage(1600, 3600, None, REFRESH));
    }

    #[test]
    fn gaps_over_one_and_a_half_refreshes() {
        let gaps = over_limit(&[0, 1500, 3001, 4000], REFRESH);
        let expected = Interval {
            end: 3001,
            length: 1501,
        };
        assert_eq!(gaps, vec![expected]);
        assert_eq!(lengths(&[0, 10, 30]), vec![10, 20]);
    }
}
