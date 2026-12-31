use crate::clock::{NS_PER_MS, NS_PER_S, ms_to_ns, now_ns};
use crate::command::Position;
use crate::events::{ButtonEvent, Inbox};
use crate::halt::Halt;
use crate::json::{Line, print_error};
use crate::robot::{PAD_SIZE, Robot, SCALED_MESSAGE, Sent};
use crate::stats::spread;

const ENTER_TIMEOUT_NS: i64 = NS_PER_S;
const WARP_AGAIN_NS: i64 = 100 * NS_PER_MS;
const BUTTON_TIMEOUT_NS: i64 = NS_PER_S;
const PAUSE_MIN_MS: f64 = 5.0;
const PAUSE_RANGE_MS: f64 = 20.0;
const CENTRE: Position = Position {
    x: PAD_SIZE.width / 2,
    y: PAD_SIZE.height / 2,
};
const NOT_ENTERED: &str = "the pointer did not enter the robot's pad";
const POINTER_LEFT: &str = "the pointer left the robot's pad";
const NO_BUTTON: &str = "no button event arrived on the robot's pad";

struct Click {
    sent: Sent,
    seen: ButtonEvent,
}

type Measured<T> = Result<Result<T, &'static str>, Halt>;

pub fn run(robot: &mut Robot, count: usize) -> Result<(), Halt> {
    if robot.refuses_captures() {
        return print_error("latency", SCALED_MESSAGE);
    }
    let measured = match robot.open_pad()? {
        true => measure(robot, count)?,
        false => Err("the robot's pad did not open"),
    };
    robot.release_if_down()?;
    robot.close_pad()?;
    match measured {
        Ok(clicks) => report(&clicks),
        Err(message) => print_error("latency", message),
    }
}

fn measure(robot: &mut Robot, count: usize) -> Measured<Vec<Click>> {
    if !enter_pad(robot)? {
        return Ok(Err(NOT_ENTERED));
    }
    let mut clicks = Vec::with_capacity(count);
    for _ in 0..count {
        let pause = ms_to_ns(PAUSE_MIN_MS + PAUSE_RANGE_MS * robot.random.uniform());
        robot.link.rest_until(now_ns() + pause)?;
        if !robot.link.inbox.pad.entered {
            return Ok(Err(POINTER_LEFT));
        }
        match click(robot)? {
            Ok(click) => clicks.push(click),
            Err(message) => return Ok(Err(message)),
        }
    }
    Ok(Ok(clicks))
}

fn enter_pad(robot: &mut Robot) -> Result<bool, Halt> {
    let deadline = now_ns() + ENTER_TIMEOUT_NS;
    while now_ns() < deadline {
        robot.warp(CENTRE)?;
        let attempt = deadline.min(now_ns() + WARP_AGAIN_NS);
        if robot.link.wait_until(attempt, |inbox| inbox.pad.entered)? {
            return Ok(true);
        }
    }
    Ok(false)
}

fn click(robot: &mut Robot) -> Measured<Click> {
    robot.link.inbox.pad.pressed = None;
    robot.link.inbox.pad.released = None;
    let sent = robot.press()?;
    let Some(seen) = spin_for(robot, |inbox| inbox.pad.pressed)? else {
        return Ok(Err(NO_BUTTON));
    };
    robot.release()?;
    match spin_for(robot, |inbox| inbox.pad.released)? {
        Some(_) => Ok(Ok(Click { sent, seen })),
        None => Ok(Err(NO_BUTTON)),
    }
}

fn spin_for(
    robot: &mut Robot,
    event: impl Fn(&Inbox) -> Option<ButtonEvent>,
) -> Result<Option<ButtonEvent>, Halt> {
    let deadline = now_ns() + BUTTON_TIMEOUT_NS;
    while now_ns() < deadline {
        if let Some(seen) = event(&robot.link.inbox) {
            return Ok(Some(seen));
        }
        robot.link.pump(0)?;
    }
    Ok(None)
}

fn report(clicks: &[Click]) -> Result<(), Halt> {
    let to_button = clicks
        .iter()
        .map(|click| click.seen.arrival_ns - click.sent.before);
    let flush = clicks
        .iter()
        .map(|click| click.sent.after - click.sent.before);
    let same_time = clicks
        .iter()
        .filter(|click| click.seen.time_ms == click.sent.time_ms);
    Line::new("latency", "ok")
        .value("n", clicks.len())
        .numbers("sendToButtonNs", spread(to_button.collect()))
        .value("eventTimeMatches", same_time.count())
        .numbers("flushNs", spread(flush.collect()))
        .print()
}
