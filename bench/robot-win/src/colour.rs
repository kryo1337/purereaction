#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rgb(pub u32);

impl Rgb {
    pub fn from_xrgb(raw: u32) -> Self {
        Rgb(raw & 0x00ff_ffff)
    }

    pub fn from_colorref(raw: u32) -> Self {
        let [_, blue, green, red] = raw.to_be_bytes();
        Rgb(u32::from_be_bytes([0, red, green, blue]))
    }

    pub fn parse(text: &str) -> Option<Self> {
        let valid = text.len() == 6 && text.bytes().all(|byte| byte.is_ascii_hexdigit());
        valid
            .then(|| u32::from_str_radix(text, 16).ok())
            .flatten()
            .map(Rgb)
    }

    pub fn matches(self, wanted: Rgb, tolerance: f64) -> bool {
        self.0
            .to_be_bytes()
            .iter()
            .zip(wanted.0.to_be_bytes())
            .all(|(have, want)| f64::from(have.abs_diff(want)) <= tolerance)
    }

    pub fn hex(self) -> String {
        format!("{:06x}", self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tolerance_applies_to_each_channel() {
        let wanted = Rgb(0x10_80_f0);
        assert!(Rgb(0x18_78_f8).matches(wanted, 8.0));
        assert!(!Rgb(0x19_80_f0).matches(wanted, 8.0));
        assert!(!Rgb(0x10_77_f0).matches(wanted, 8.0));
        assert!(!Rgb(0x10_80_f9).matches(wanted, 8.0));
        assert!(Rgb(0x11_80_f0).matches(wanted, 1.5));
        assert!(!Rgb(0x12_80_f0).matches(wanted, 1.5));
    }

    #[test]
    fn parses_six_hex_digits_only() {
        assert_eq!(Rgb::parse("00fF7a"), Some(Rgb(0x00ff7a)));
        for text in ["", "fff", "0011223", "+12345", "00112g"] {
            assert_eq!(Rgb::parse(text), None);
        }
    }

    #[test]
    fn colorref_keeps_red_in_the_low_byte() {
        assert_eq!(Rgb::from_colorref(0x0036_26ce), Rgb(0xce2636));
    }

    #[test]
    fn drops_the_alpha_byte() {
        assert_eq!(Rgb::from_xrgb(0xff12_3456).hex(), "123456");
        assert_eq!(Rgb::from_xrgb(0xff00_0001).hex(), "000001");
    }
}
