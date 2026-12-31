pub struct Random {
    seed: u64,
    state: u64,
}

impl Random {
    pub fn new(seed: u64) -> Self {
        Random { seed, state: seed }
    }

    pub fn seed(&self) -> u64 {
        self.seed
    }

    pub fn uniform(&mut self) -> f64 {
        self.state = self.state.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^= z >> 31;
        (z >> 11) as f64 / (1u64 << 53) as f64
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn first_four(seed: u64) -> [f64; 4] {
        let mut random = Random::new(seed);
        std::array::from_fn(|_| random.uniform())
    }

    #[test]
    fn sequence_equals_robot_wl() {
        assert_eq!(
            first_four(0),
            [
                0.8833108082136426,
                0.43152799704850997,
                0.026433771592597743,
                0.9708819781538285
            ]
        );
        assert_eq!(
            first_four(42),
            [
                0.7415648787718233,
                0.1599103928769201,
                0.27860113025513866,
                0.34419071652363753
            ]
        );
        assert_eq!(
            first_four(1234567),
            [
                0.3500795420214081,
                0.17364409667091263,
                0.5322073040624192,
                0.24900765738229136
            ]
        );
    }

    #[test]
    fn delay_equals_robot_wl() {
        let mut random = Random::new(42);
        let delay = crate::clock::ms_to_ns(200.0 + 16.7 * random.uniform());
        assert_eq!(delay, 212_384_133);
    }
}
