mod clock;
mod colour;
mod command;
mod events;
mod halt;
mod input;
mod json;
mod latency;
mod link;
mod memory;
mod panel;
mod probe;
mod process;
mod random;
mod robot;
mod stats;
mod timeline;
mod trial;
mod watcher;

use clock::{NS_PER_S, now_ns};
use command::{Command, Position};
use halt::Halt;
use input::Input;
use json::{Line, print_error};
use process::StopSignals;
use robot::{Capture, Robot};
use std::process::ExitCode;

const PIXEL_TIMEOUT_NS: i64 = NS_PER_S;

struct Settings {
    output: String,
    cpu: usize,
    priority: i32,
    seed: u64,
}

fn main() -> ExitCode {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let Some(settings) = read_settings(&arguments) else {
        eprintln!("usage: robot-wl output-name cpu priority seed");
        return ExitCode::from(2);
    };
    match run(&settings) {
        Ok(()) | Err(Halt::Signal) => ExitCode::SUCCESS,
        Err(Halt::Failure(message)) => {
            eprintln!("robot-wl: {message}");
            ExitCode::FAILURE
        }
    }
}

fn read_settings(arguments: &[String]) -> Option<Settings> {
    let [output, cpu, priority, seed] = arguments else {
        return None;
    };
    Some(Settings {
        output: output.clone(),
        cpu: cpu.parse().ok()?,
        priority: priority.parse().ok()?,
        seed: seed.parse().ok()?,
    })
}

fn run(settings: &Settings) -> Result<(), Halt> {
    let signals = StopSignals::catch()?;
    process::pin_to_cpu(settings.cpu)?;
    let mut robot = Robot::connect(&settings.output, settings.seed, signals)?;
    let priority = process::raise_priority(settings.priority);
    print_ready(&robot, settings, priority)?;
    let mut input = Input::default();
    while let Some(line) = input.next_line(&mut robot.link)? {
        execute(&mut robot, Command::parse(&line))?;
    }
    Ok(())
}

fn execute(robot: &mut Robot, command: Command) -> Result<(), Halt> {
    match command {
        Command::Trial(trial) => trial::run(robot, &trial),
        Command::Pixel(position) => print_pixel(robot, position),
        Command::Focus => Line::new("focus", "ok").print(),
        Command::Probe { frames, sample } => probe::run(robot, frames, sample),
        Command::Latency { clicks } => latency::run(robot, clicks),
        Command::Invalid { id, message } => print_error(id, message),
    }
}

fn print_ready(robot: &Robot, settings: &Settings, priority: i32) -> Result<(), Halt> {
    let output = robot.output();
    Line::new("ready", "ok")
        .text("output", &settings.output)
        .value("width", output.logical.width)
        .value("height", output.logical.height)
        .value("modeWidth", output.mode.width)
        .value("modeHeight", output.mode.height)
        .value("refreshMhz", output.refresh_mhz)
        .value("cpu", settings.cpu)
        .value("priority", priority)
        .value("seed", settings.seed)
        .text("clock", "CLOCK_MONOTONIC")
        .print()
}

fn print_pixel(robot: &mut Robot, position: Position) -> Result<(), Halt> {
    if !robot.contains(position) {
        return print_error("pixel", "bad position");
    }
    match robot.capture(position, now_ns() + PIXEL_TIMEOUT_NS)? {
        Capture::Frame(frame) => Line::new("pixel", "ok")
            .text("colour", &frame.colour.hex())
            .print(),
        Capture::Failed => print_error("pixel", "the capture failed"),
        Capture::TimedOut => print_error("pixel", "no frame within 1 s"),
    }
}
