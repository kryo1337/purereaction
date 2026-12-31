use crate::colour::Rgb;
use crate::command::Trial;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verdict {
    Watching,
    WaitSeen,
    Green,
    Ended(&'static str),
}

pub struct Watcher {
    wait: Rgb,
    go: Rgb,
    tolerance: f64,
    timeout_ns: i64,
    deadline: i64,
    last: Option<Rgb>,
    wait_seen: bool,
}

impl Watcher {
    pub fn new(trial: &Trial, begin: i64) -> Self {
        let timeout_ns = crate::clock::ms_to_ns(trial.timeout_ms);
        Watcher {
            wait: trial.wait,
            go: trial.go,
            tolerance: trial.tolerance,
            timeout_ns,
            deadline: begin.saturating_add(timeout_ns),
            last: None,
            wait_seen: false,
        }
    }

    pub fn deadline(&self) -> i64 {
        self.deadline
    }

    pub fn timeout_status(&self) -> &'static str {
        match self.wait_seen {
            true => "no_go_colour",
            false => "no_wait_colour",
        }
    }

    pub fn observe(&mut self, colour: Rgb, at: i64) -> Verdict {
        let changed = self.last.replace(colour) != Some(colour);
        if changed && self.wait_seen {
            if colour.matches(self.go, self.tolerance) {
                return Verdict::Green;
            }
            if !colour.matches(self.wait, self.tolerance) {
                return Verdict::Ended("unexpected_colour");
            }
        }
        if changed && !self.wait_seen && colour.matches(self.wait, self.tolerance) {
            self.wait_seen = true;
            self.deadline = at.saturating_add(self.timeout_ns);
            return Verdict::WaitSeen;
        }
        if at > self.deadline {
            return Verdict::Ended(self.timeout_status());
        }
        Verdict::Watching
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::command::Command;

    const RED: Rgb = Rgb(0xce2636);
    const GREEN: Rgb = Rgb(0x4bdb6a);
    const WHITE: Rgb = Rgb(0xffffff);

    fn watcher() -> Watcher {
        let line = "trial press=0,0 sample=0,0 wait=ce2636 go=4bdb6a timeoutMs=0.001";
        match Command::parse(line) {
            Command::Trial(trial) => Watcher::new(&trial, 0),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn green_counts_only_after_the_wait_colour() {
        let mut watcher = watcher();
        assert_eq!(watcher.observe(GREEN, 10), Verdict::Watching);
        assert_eq!(watcher.observe(RED, 20), Verdict::WaitSeen);
        assert_eq!(watcher.observe(RED, 30), Verdict::Watching);
        assert_eq!(watcher.observe(GREEN, 40), Verdict::Green);
    }

    #[test]
    fn another_colour_after_wait_ends_the_trial() {
        let mut watcher = watcher();
        assert_eq!(watcher.observe(WHITE, 10), Verdict::Watching);
        assert_eq!(watcher.observe(RED, 20), Verdict::WaitSeen);
        assert_eq!(
            watcher.observe(WHITE, 30),
            Verdict::Ended("unexpected_colour")
        );
    }

    #[test]
    fn the_second_timeout_counts_from_the_wait_colour() {
        let mut early = watcher();
        assert_eq!(early.observe(WHITE, 1001), Verdict::Ended("no_wait_colour"));
        let mut late = watcher();
        assert_eq!(late.observe(RED, 900), Verdict::WaitSeen);
        assert_eq!(late.observe(RED, 1900), Verdict::Watching);
        assert_eq!(late.observe(RED, 1901), Verdict::Ended("no_go_colour"));
    }
}
