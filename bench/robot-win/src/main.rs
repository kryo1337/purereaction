#![cfg_attr(not(windows), allow(dead_code))]

mod clock;
mod colour;
mod command;
mod json;
mod lines;
mod random;
mod stats;
mod watcher;
#[cfg(windows)]
mod win;

use std::process::ExitCode;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Settings {
    cpu: Option<usize>,
    priority: i32,
    seed: u64,
}

fn main() -> ExitCode {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let Some(settings) = read_settings(&arguments) else {
        eprintln!("usage: robot-win cpu priority seed");
        return ExitCode::from(2);
    };
    start(settings)
}

#[cfg(windows)]
fn start(settings: Settings) -> ExitCode {
    match win::run(settings) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            let _ = json::print_error("robot", &message);
            eprintln!("robot-win: {message}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(not(windows))]
fn start(_settings: Settings) -> ExitCode {
    eprintln!("usage: robot-win cpu priority seed, on Windows only");
    ExitCode::from(2)
}

fn read_settings(arguments: &[String]) -> Option<Settings> {
    let [cpu, priority, seed] = arguments else {
        return None;
    };
    Some(Settings {
        cpu: match cpu.as_str() {
            "-1" => None,
            index => Some(index.parse().ok()?),
        },
        priority: priority.parse().ok()?,
        seed: seed.parse().ok()?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(line: &str) -> Option<Settings> {
        let words: Vec<String> = line.split(' ').map(String::from).collect();
        read_settings(&words)
    }

    #[test]
    fn settings_take_three_numbers() {
        let settings = |cpu| Settings {
            cpu,
            priority: 1,
            seed: 42,
        };
        assert_eq!(read("3 1 42"), Some(settings(Some(3))));
        assert_eq!(read("-1 1 42"), Some(settings(None)));
        for line in ["", "3 1", "3 1 42 5", "-2 1 42", "a 1 42", "3 1 -42"] {
            assert_eq!(read(line), None, "{line}");
        }
    }
}
