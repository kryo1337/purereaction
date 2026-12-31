mod display;
mod duplication;
mod latency;
mod pad;
mod pointer;
mod probe;
mod startup;
mod time;
mod trial;

use crate::Settings;
use crate::command::{Command, Position};
use crate::json::{Line, print_error, quoted};
use crate::lines::Lines;
use crate::random::Random;
use std::io::{self, BufReader};

const BAD_POSITION: &str = "bad position";

pub struct Robot {
    lines: Lines,
    random: Random,
    raised: bool,
}

pub fn run(settings: Settings) -> Result<(), String> {
    let started = startup::prepare(settings);
    let raised = started.priority > 0;
    let lines = Lines::read(
        BufReader::new(io::stdin()),
        move || {
            if raised {
                std::mem::forget(startup::Boost::new());
            }
        },
        time::now_ns,
    )
    .map_err(|error| format!("the stdin thread did not start: {error}"))?;
    let mut robot = Robot {
        lines,
        random: Random::new(settings.seed),
        raised,
    };
    started
        .ready_line(robot.random.seed())
        .print()
        .map_err(stdout_failure)?;
    while let Some(arrival) = robot.lines.next()? {
        execute(&mut robot, Command::parse(&arrival.text)).map_err(stdout_failure)?;
    }
    Ok(())
}

fn stdout_failure(error: io::Error) -> String {
    format!("stdout: {error}")
}

fn execute(robot: &mut Robot, command: Command) -> io::Result<()> {
    match command {
        Command::Trial(trial) => trial::run(robot, &trial).print(),
        Command::Pixel(position) => answer("pixel", read_pixel(position)),
        Command::Focus => Line::new("focus", "ok").print(),
        Command::Clock => answer("clock", time::compare_clocks()),
        Command::Probe { frames, sample } => answer("probe", probe::run(robot, frames, sample)),
        Command::Latency { clicks } => answer("latency", latency::run(robot, clicks)),
        Command::Go | Command::Abort => Ok(()),
        Command::Invalid { id, message } => print_error(id, message),
    }
}

fn answer(id: &str, result: Result<Line, String>) -> io::Result<()> {
    match result {
        Ok(line) => line.print(),
        Err(message) => print_error(id, &message),
    }
}

fn read_pixel(position: Position) -> Result<Line, String> {
    if !display::current()?.contains(position) {
        return Err(BAD_POSITION.into());
    }
    let colour = display::pixel(position)?;
    Ok(Line::new("pixel", "ok").value("colour", quoted(&colour.hex())))
}

fn failed(call: &str, error: &windows::core::Error) -> String {
    let code = error.code().0;
    format!("{call} failed: 0x{code:08X} {}", error.message().trim())
}

fn last_failure(call: &str) -> String {
    failed(call, &windows::core::Error::from_thread())
}

fn utf16_text(units: &[u16]) -> String {
    let end = units
        .iter()
        .position(|&unit| unit == 0)
        .unwrap_or(units.len());
    String::from_utf16_lossy(&units[..end])
}
