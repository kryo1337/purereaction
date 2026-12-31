use crate::colour::Rgb;

const ID_LIMIT: usize = 63;
const TIMEOUT_LIMIT_MS: f64 = 60_000.0;
const DELAY_LIMIT_MS: f64 = 5_000.0;
const HOLD_LIMIT_MS: f64 = 1_000.0;
const PROBE_FRAMES: usize = 2000;
const PROBE_FRAMES_LIMIT: usize = 20_000;
const LATENCY_CLICKS: usize = 50;
const LATENCY_CLICKS_LIMIT: usize = 500;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Position {
    pub x: i32,
    pub y: i32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Watch {
    Signal,
    Dup,
    Gdi,
}

impl Watch {
    fn parse(text: &str) -> Option<Self> {
        match text {
            "signal" => Some(Watch::Signal),
            "dup" => Some(Watch::Dup),
            "gdi" => Some(Watch::Gdi),
            _ => None,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Watch::Signal => "signal",
            Watch::Dup => "dup",
            Watch::Gdi => "gdi",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Trial {
    pub id: String,
    pub watch: Watch,
    pub start_click: bool,
    pub press: Position,
    pub sample: Position,
    pub wait: Rgb,
    pub go: Rgb,
    pub tolerance: f64,
    pub timeout_ms: f64,
    pub delay_ms: f64,
    pub jitter_ms: f64,
    pub hold_ms: f64,
}

#[derive(Debug, PartialEq)]
pub enum Command {
    Trial(Trial),
    Pixel(Position),
    Focus,
    Clock,
    Go,
    Abort,
    Probe {
        frames: usize,
        sample: Position,
    },
    Latency {
        clicks: usize,
    },
    Invalid {
        id: &'static str,
        message: &'static str,
    },
}

impl Command {
    pub fn parse(line: &str) -> Self {
        if let Some(rest) = line.strip_prefix("trial ") {
            return read_trial(rest).map_or(invalid("trial", "bad trial command"), Command::Trial);
        }
        if let Some(rest) = line.strip_prefix("pixel ") {
            return read_position(rest.trim())
                .map_or(invalid("pixel", "bad position"), Command::Pixel);
        }
        if line.starts_with("focus") {
            return Command::Focus;
        }
        let mut words = line.split_ascii_whitespace();
        match words.next() {
            Some("clock") => Command::Clock,
            Some("go") => Command::Go,
            Some("abort") => Command::Abort,
            Some("probe") => read_probe(words).unwrap_or(invalid("probe", "bad probe command")),
            Some("latency") => {
                read_latency(words).unwrap_or(invalid("latency", "bad latency command"))
            }
            _ => invalid("command", "unknown command"),
        }
    }
}

fn invalid(id: &'static str, message: &'static str) -> Command {
    Command::Invalid { id, message }
}

fn read_trial(arguments: &str) -> Option<Trial> {
    let mut id = String::from("0");
    let mut input = "click";
    let mut start = "none";
    let mut watch = Watch::Signal;
    let (mut press, mut sample, mut wait, mut go) = (None, None, None, None);
    let (mut tolerance, mut timeout_ms) = (8.0, 8000.0);
    let (mut delay_ms, mut jitter_ms, mut hold_ms) = (200.0, 16.7, 40.0);
    for word in arguments.split_ascii_whitespace() {
        let (key, value) = word.split_once('=')?;
        match key {
            "id" => id = shortened(value),
            "input" => input = value,
            "start" => start = value,
            "watch" => watch = Watch::parse(value)?,
            "press" => press = Some(read_position(value)?),
            "sample" => sample = Some(read_position(value)?),
            "wait" => wait = Some(Rgb::parse(value)?),
            "go" => go = Some(Rgb::parse(value)?),
            "tolerance" => tolerance = read_number(value)?,
            "timeoutMs" => timeout_ms = read_number(value)?,
            "delayMs" => delay_ms = read_number(value)?,
            "jitterMs" => jitter_ms = read_number(value)?,
            "holdMs" => hold_ms = read_number(value)?,
            "observe" if matches!(value, "0" | "1") => {}
            _ => return None,
        }
    }
    if input != "click" || !matches!(start, "none" | "click") {
        return None;
    }
    let within_limits = timeout_ms <= TIMEOUT_LIMIT_MS
        && delay_ms <= DELAY_LIMIT_MS
        && jitter_ms <= DELAY_LIMIT_MS
        && hold_ms <= HOLD_LIMIT_MS;
    if !within_limits {
        return None;
    }
    Some(Trial {
        id,
        watch,
        start_click: start == "click",
        press: press?,
        sample: sample?,
        wait: wait?,
        go: go?,
        tolerance,
        timeout_ms,
        delay_ms,
        jitter_ms,
        hold_ms,
    })
}

fn read_probe<'a>(words: impl Iterator<Item = &'a str>) -> Option<Command> {
    let mut frames = PROBE_FRAMES;
    let mut sample = Position { x: 0, y: 0 };
    for word in words {
        match word.split_once('=')? {
            ("frames", value) => frames = read_count(value, PROBE_FRAMES_LIMIT)?,
            ("sample", value) => sample = read_position(value)?,
            _ => return None,
        }
    }
    Some(Command::Probe { frames, sample })
}

fn read_latency<'a>(words: impl Iterator<Item = &'a str>) -> Option<Command> {
    let mut clicks = LATENCY_CLICKS;
    for word in words {
        match word.split_once('=')? {
            ("n", value) => clicks = read_count(value, LATENCY_CLICKS_LIMIT)?,
            _ => return None,
        }
    }
    Some(Command::Latency { clicks })
}

fn read_count(text: &str, limit: usize) -> Option<usize> {
    let count = text.parse().ok()?;
    (1..=limit).contains(&count).then_some(count)
}

fn read_number(text: &str) -> Option<f64> {
    let number: f64 = text.parse().ok()?;
    (number.is_finite() && number >= 0.0).then_some(number)
}

fn read_position(text: &str) -> Option<Position> {
    let (x, y) = text.split_once(',')?;
    Some(Position {
        x: x.parse().ok()?,
        y: y.parse().ok()?,
    })
}

fn shortened(id: &str) -> String {
    let mut end = id.len().min(ID_LIMIT);
    while !id.is_char_boundary(end) {
        end -= 1;
    }
    id[..end].to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    const REQUIRED: &str = "press=10,20 sample=30,40 wait=ce2636 go=4bdb6a";

    fn trial(extra: &str) -> Option<Trial> {
        match Command::parse(&format!("trial {REQUIRED} {extra}")) {
            Command::Trial(trial) => Some(trial),
            _ => None,
        }
    }

    #[test]
    fn trial_defaults_equal_robot_wl() {
        let expected = Trial {
            id: "0".into(),
            watch: Watch::Signal,
            start_click: false,
            press: Position { x: 10, y: 20 },
            sample: Position { x: 30, y: 40 },
            wait: Rgb(0xce2636),
            go: Rgb(0x4bdb6a),
            tolerance: 8.0,
            timeout_ms: 8000.0,
            delay_ms: 200.0,
            jitter_ms: 16.7,
            hold_ms: 40.0,
        };
        assert_eq!(trial(""), Some(expected));
    }

    #[test]
    fn trial_reads_every_key() {
        let read = trial(
            "id=a7 input=click start=click tolerance=2.5 timeoutMs=100 delayMs=150 \
             jitterMs=0 holdMs=12 observe=1",
        )
        .unwrap();
        assert_eq!(read.id, "a7");
        assert!(read.start_click);
        assert_eq!((read.tolerance, read.timeout_ms), (2.5, 100.0));
        assert_eq!(
            (read.delay_ms, read.jitter_ms, read.hold_ms),
            (150.0, 0.0, 12.0)
        );
    }

    #[test]
    fn trial_reads_each_way_to_watch() {
        for (word, watch) in [
            ("signal", Watch::Signal),
            ("dup", Watch::Dup),
            ("gdi", Watch::Gdi),
        ] {
            let read = trial(&format!("watch={word}")).unwrap();
            assert_eq!(read.watch, watch);
            assert_eq!(read.watch.name(), word);
        }
    }

    #[test]
    fn bad_trials_are_refused() {
        for extra in [
            "input=space",
            "start=space",
            "watch=",
            "watch=DUP",
            "watch=screen",
            "observe=2",
            "delayMs=-1",
            "delayMs=nan",
            "holdMs=inf",
            "delayMs=",
            "press=1",
            "press=1,2,3",
            "go=12345",
            "other=1",
            "word",
        ] {
            assert_eq!(trial(extra), None, "{extra}");
        }
        assert_eq!(
            Command::parse("trial press=1,2 sample=1,2 wait=000000"),
            invalid("trial", "bad trial command")
        );
    }

    #[test]
    fn long_ids_are_cut_as_in_robot_wl() {
        let read = trial(&format!("id={}", "x".repeat(80))).unwrap();
        assert_eq!(read.id.len(), 63);
    }

    #[test]
    fn other_commands() {
        let origin = Position { x: 0, y: 0 };
        let default_probe = Command::Probe {
            frames: 2000,
            sample: origin,
        };
        assert_eq!(Command::parse("focus"), Command::Focus);
        assert_eq!(Command::parse("clock"), Command::Clock);
        assert_eq!(Command::parse("go"), Command::Go);
        assert_eq!(Command::parse("abort"), Command::Abort);
        assert_eq!(
            Command::parse("pixel 5,6"),
            Command::Pixel(Position { x: 5, y: 6 })
        );
        assert_eq!(Command::parse("pixel 5"), invalid("pixel", "bad position"));
        assert_eq!(Command::parse("probe"), default_probe);
        assert_eq!(
            Command::parse("probe frames=20 sample=7,8"),
            Command::Probe {
                frames: 20,
                sample: Position { x: 7, y: 8 }
            }
        );
        assert_eq!(
            Command::parse("probe frames=20001"),
            invalid("probe", "bad probe command")
        );
        assert_eq!(Command::parse("latency"), Command::Latency { clicks: 50 });
        assert_eq!(
            Command::parse("latency n=500"),
            Command::Latency { clicks: 500 }
        );
        for line in ["latency n=0", "latency n=501", "latency 5"] {
            assert_eq!(
                Command::parse(line),
                invalid("latency", "bad latency command")
            );
        }
        for line in ["", "trial", "stop", "probes", "clocks", "gone"] {
            assert_eq!(Command::parse(line), invalid("command", "unknown command"));
        }
    }
}
