fn percentile(sorted: &[i64], percent: usize) -> i64 {
    let rank = (sorted.len() * percent).div_ceil(100).max(1);
    sorted[rank - 1]
}

fn summary<const N: usize>(mut values: Vec<i64>, percents: [usize; N]) -> Option<[i64; N]> {
    if values.is_empty() {
        return None;
    }
    values.sort_unstable();
    Some(percents.map(|percent| percentile(&values, percent)))
}

pub fn spread(values: Vec<i64>) -> Option<[i64; 5]> {
    summary(values, [0, 50, 95, 99, 100])
}

pub fn lengths(times: &[i64]) -> Vec<i64> {
    times
        .iter()
        .zip(times.iter().skip(1))
        .map(|(earlier, later)| later - earlier)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percentiles_use_the_nearest_rank() {
        assert_eq!(
            spread((1..=200).rev().collect()),
            Some([1, 100, 190, 198, 200])
        );
        assert_eq!(spread(vec![30, 10, 20]), Some([10, 20, 30, 30, 30]));
    }

    #[test]
    fn lengths_are_between_neighbours() {
        assert_eq!(lengths(&[10, 15, 35]), [5, 20]);
        assert_eq!(lengths(&[10]), []);
        assert_eq!(lengths(&[]), []);
    }

    #[test]
    fn one_value_and_no_values() {
        assert_eq!(spread(vec![7]), Some([7; 5]));
        assert_eq!(spread(vec![]), None);
    }
}
