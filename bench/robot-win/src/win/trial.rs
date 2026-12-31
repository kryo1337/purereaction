use super::display::{self, Screen};
use super::duplication::{Duplication, Frame};
use super::pointer::{self, Sent};
use super::startup::Boost;
use super::{BAD_POSITION, Robot, time};
use crate::clock::{NS_PER_MS, ms_to_ns};
use crate::colour::Rgb;
use crate::command::{Command, Trial, Watch};
use crate::json::{Line, quoted};
use crate::lines::Wait;
use crate::watcher::{Verdict, Watcher};
use std::collections::VecDeque;

const WATCHED_CAPACITY: usize = 16;
const CHECK_AFTER_NS: i64 = 120 * NS_PER_MS;
const CHECK_ROOM_NS: i64 = 30 * NS_PER_MS;

#[derive(Default)]
struct Report {
    message: Option<String>,
    colour_error: Option<String>,
    colour_before: Option<Rgb>,
    colour_after: Option<Rgb>,
    delay: Option<i64>,
    refresh: Option<i64>,
    start: Option<Sent>,
    green: Option<Green>,
    planned: Option<i64>,
    sent: Option<Sent>,
    released: Option<i64>,
    frames: usize,
    watched: VecDeque<Frame>,
}

#[derive(Clone, Copy)]
struct Green {
    at: i64,
    detected: i64,
}

enum Outcome {
    Green(Green),
    Ended(&'static str),
}

pub fn run(robot: &mut Robot, trial: &Trial) -> Line {
    let mut report = Report::default();
    let status = conduct(robot, trial, &mut report).unwrap_or_else(|message| {
        report.message = Some(message);
        "error"
    });
    report.line(trial, status)
}

fn conduct(robot: &mut Robot, trial: &Trial, report: &mut Report) -> Result<&'static str, String> {
    let begin = time::now_ns();
    let display = display::current()?;
    if !display.contains(trial.sample) || !display.contains(trial.press) {
        return Err(BAD_POSITION.into());
    }
    report.refresh = display.refresh_ns();
    let delay = ms_to_ns(trial.delay_ms + trial.jitter_ms * robot.random.uniform());
    report.delay = Some(delay);
    let hold = ms_to_ns(trial.hold_ms);
    report.colour_before = report.read_colour(trial);
    pointer::move_to(trial.press)?;
    let mut duplication = match trial.watch {
        Watch::Dup => Some(Duplication::open(trial.sample)?),
        Watch::Signal | Watch::Gdi => None,
    };
    if trial.start_click {
        let held = pointer::press()?;
        let sent = held.sent;
        report.start = Some(sent);
        held.release_at(sent.after.saturating_add(hold))?;
    }
    let outcome = match (trial.watch, duplication.as_mut()) {
        (Watch::Dup, Some(duplication)) => {
            let _boost = Boost::when(robot.raised);
            watch_frames(duplication, trial, report)?
        }
        (Watch::Gdi, _) => watch_pixel(trial, report)?,
        _ => {
            let _boost = Boost::when(robot.raised);
            await_signal(robot, begin.saturating_add(ms_to_ns(trial.timeout_ms)))?
        }
    };
    let green = match outcome {
        Outcome::Green(green) => green,
        Outcome::Ended(status) => return Ok(status),
    };
    report.green = Some(green);
    let planned = green.at.saturating_add(delay);
    report.planned = Some(planned);
    let check_at = green.detected.saturating_add(CHECK_AFTER_NS);
    let check_first = check_at.saturating_add(CHECK_ROOM_NS) <= planned;
    if check_first {
        time::wait_until(check_at);
        report.colour_after = report.read_colour(trial);
    }
    press_at(robot, planned, hold, report)?;
    if !check_first {
        time::wait_until(check_at);
        report.colour_after = report.read_colour(trial);
    }
    Ok("ok")
}

fn press_at(robot: &Robot, planned: i64, hold: i64, report: &mut Report) -> Result<(), String> {
    let _boost = Boost::when(robot.raised);
    time::wait_until(planned);
    let held = pointer::press()?;
    let sent = held.sent;
    report.sent = Some(sent);
    report.released = Some(held.release_at(sent.after.saturating_add(hold))?);
    Ok(())
}

fn await_signal(robot: &Robot, deadline: i64) -> Result<Outcome, String> {
    let arrival = match robot.lines.next_within(time::until(deadline))? {
        Wait::Line(arrival) => arrival,
        Wait::TimedOut => return Ok(Outcome::Ended("no_go_colour")),
        Wait::Closed => return Err("stdin closed during the trial".into()),
    };
    match Command::parse(&arrival.text) {
        Command::Go => Ok(Outcome::Green(Green {
            at: arrival.at,
            detected: arrival.at,
        })),
        Command::Abort => Ok(Outcome::Ended("aborted")),
        _ => Err(format!(
            "expected go or abort during the trial, got: {}",
            arrival.text
        )),
    }
}

fn watch_frames(
    duplication: &mut Duplication,
    trial: &Trial,
    report: &mut Report,
) -> Result<Outcome, String> {
    let begin = time::now_ns();
    let mut watcher = Watcher::new(trial, begin);
    if let Some(colour) = report.colour_before.filter(|_| !trial.start_click) {
        watcher.observe(colour, begin);
    }
    while let Some(frame) = duplication.next_frame(watcher.deadline())? {
        report.frames += 1;
        if report.watched.len() == WATCHED_CAPACITY {
            report.watched.pop_front();
        }
        report.watched.push_back(frame);
        match watcher.observe(frame.colour, frame.arrival_ns) {
            Verdict::Watching | Verdict::WaitSeen => {}
            Verdict::Ended(status) => return Ok(Outcome::Ended(status)),
            Verdict::Green => {
                return Ok(Outcome::Green(Green {
                    at: frame.present_ns,
                    detected: frame.arrival_ns,
                }));
            }
        }
    }
    Ok(Outcome::Ended(watcher.timeout_status()))
}

fn watch_pixel(trial: &Trial, report: &mut Report) -> Result<Outcome, String> {
    let screen = Screen::open()?;
    let mut watcher = Watcher::new(trial, time::now_ns());
    loop {
        let before = time::now_ns();
        let colour = screen.pixel(trial.sample)?;
        let after = time::now_ns();
        report.frames += 1;
        match watcher.observe(colour, after) {
            Verdict::Watching | Verdict::WaitSeen => std::thread::yield_now(),
            Verdict::Ended(status) => return Ok(Outcome::Ended(status)),
            Verdict::Green => {
                return Ok(Outcome::Green(Green {
                    at: before,
                    detected: after,
                }));
            }
        }
    }
}

impl Report {
    fn read_colour(&mut self, trial: &Trial) -> Option<Rgb> {
        display::pixel(trial.sample)
            .map_err(|message| self.colour_error = Some(message))
            .ok()
    }

    fn line(self, trial: &Trial, status: &str) -> Line {
        let colour = |colour: Option<Rgb>| colour.map(|colour| quoted(&colour.hex()));
        let still_green = self
            .colour_after
            .map(|colour| colour.matches(trial.go, trial.tolerance));
        let overshoot = self
            .sent
            .zip(self.planned)
            .map(|(sent, planned)| sent.before - planned);
        let mut line = Line::new(&trial.id, status)
            .present("message", self.message.as_deref().map(quoted))
            .text("watch", trial.watch.name())
            .present("colourBefore", colour(self.colour_before))
            .present("colourAfter", colour(self.colour_after))
            .present("colourError", self.colour_error.as_deref().map(quoted))
            .present("stillGreen", still_green)
            .present("greenNs", self.green.map(|green| green.at))
            .present("detectNs", self.green.map(|green| green.detected))
            .present("plannedSendNs", self.planned)
            .present("sendBeforeNs", self.sent.map(|sent| sent.before))
            .present("sendAfterNs", self.sent.map(|sent| sent.after))
            .present("releaseNs", self.released)
            .present("overshootNs", overshoot);
        if self.sent.is_some() {
            line = line.value("transitionGapNs", 0).value("dropStrict", false);
        }
        line.present("delayNs", self.delay)
            .value("frames", self.frames)
            .present("refreshNs", self.refresh)
            .present("startBeforeNs", self.start.map(|sent| sent.before))
            .present("startAfterNs", self.start.map(|sent| sent.after))
            .list("sample", [trial.sample.x, trial.sample.y])
            .list("press", [trial.press.x, trial.press.y])
            .list("watched", self.watched.iter().map(watched_item))
    }
}

fn watched_item(frame: &Frame) -> String {
    format!(
        "{{\"presentNs\":{},\"arrivalNs\":{},\"colour\":\"{}\",\"accumulated\":{}}}",
        frame.present_ns,
        frame.arrival_ns,
        frame.colour.hex(),
        frame.accumulated
    )
}
