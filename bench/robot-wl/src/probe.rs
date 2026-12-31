use crate::clock::{NS_PER_S, now_ns};
use crate::command::Position;
use crate::halt::Halt;
use crate::json::{Line, print_error, quoted};
use crate::robot::{Capture, Frame, Mode, Robot, SCALED_MESSAGE};
use crate::stats::spread;
use crate::timeline::{lengths, over_limit, pair_flips, waits};

const FRAME_TIMEOUT_NS: i64 = 2 * NS_PER_S;
const FLIP_WAIT_REFRESHES: i64 = 3;
const COLOUR_CAPACITY: usize = 16;

pub fn run(robot: &mut Robot, count: usize, sample: Position) -> Result<(), Halt> {
    if robot.refuses_captures() {
        return print_error("probe", SCALED_MESSAGE);
    }
    if !robot.contains(sample) {
        return print_error("probe", "sample or press position outside the screen");
    }
    let mode = match std::env::var("ROBOT_WL_PROBE").as_deref() {
        Ok("bare") => Mode::Bare,
        _ => Mode::Forced,
    };
    if std::env::var("ROBOT_WL_PROBE").as_deref() == Ok("flips") {
        let flips = robot.flip_chain(count, now_ns() + 5 * FRAME_TIMEOUT_NS, |_| false)?;
        return Line::new("probe", "ok")
            .value("frames", flips.len())
            .numbers("flipIntervalNs", spread(lengths(&flips)))
            .print();
    }
    robot.begin_run(count + 1);
    let mut frames = Vec::with_capacity(count);
    let begin = now_ns();
    while frames.len() < count {
        match robot.capture_in(mode, sample, now_ns() + FRAME_TIMEOUT_NS)? {
            Capture::Frame(frame) => frames.push(frame),
            Capture::Failed => return print_error("probe", "the capture failed"),
            Capture::TimedOut => return print_error("probe", "no frame within 2 s"),
        }
    }
    let elapsed = now_ns() - begin;
    if let Some(last) = frames.last() {
        let deadline = last.arrival_ns + FLIP_WAIT_REFRESHES * robot.refresh_ns();
        robot.wait_for_flip_after(last.ready_ns, deadline)?;
    }
    report(robot, &frames, elapsed)
}

fn report(robot: &Robot, frames: &[Frame], elapsed: i64) -> Result<(), Halt> {
    let refresh = robot.refresh_ns();
    let events = robot.flips();
    let presented: Vec<i64> = events.iter().map(|flip| flip.presented_ns).collect();
    let ready: Vec<i64> = frames.iter().map(|frame| frame.ready_ns).collect();
    let flips: Vec<Option<i64>> = pair_flips(&ready, &presented, refresh)
        .iter()
        .map(|pair| pair.map(|index| presented[index]))
        .collect();
    let ready_lag = frames.iter().map(|frame| frame.arrival_ns - frame.ready_ns);
    let presented_lag = events
        .iter()
        .map(|flip| flip.arrival_ns - flip.presented_ns);
    let seq = events.iter().map(|flip| flip.seq);
    let seq_range = seq.clone().min().zip(seq.max());
    let colours = distinct(frames.iter().map(|frame| frame.colour));
    let span = ready
        .last()
        .zip(ready.first())
        .map_or(0, |(last, first)| last - first);
    let per_second = ready.len().saturating_sub(1) as f64 * NS_PER_S as f64 / span.max(1) as f64;

    Line::new("probe", "ok")
        .value("frames", frames.len())
        .value("elapsedNs", elapsed)
        .value("framesPerSecond", format!("{per_second:.2}"))
        .value("refreshNs", refresh)
        .value(
            "framesWithoutFlip",
            flips.iter().filter(|flip| flip.is_none()).count(),
        )
        .value("discarded", robot.discarded())
        .value("gapsOver1_5", over_limit(&ready, refresh).len())
        .value("flipGapsOver1_5", over_limit(&presented, refresh).len())
        .numbers("readyToFlipNs", spread(waits(&ready, &flips)))
        .numbers("flipIntervalNs", spread(lengths(&presented)))
        .numbers("readyIntervalNs", spread(lengths(&ready)))
        .numbers("readyArrivalLagNs", spread(ready_lag.collect()))
        .numbers("presentedArrivalLagNs", spread(presented_lag.collect()))
        .list("flags", distinct(events.iter().map(|flip| flip.flags)))
        .optional("seq", seq_range.map(|(min, max)| format!("[{min},{max}]")))
        .list(
            "colours",
            colours
                .iter()
                .take(COLOUR_CAPACITY)
                .map(|colour| quoted(&colour.hex())),
        )
        .print()
}

fn distinct<T: PartialEq>(values: impl Iterator<Item = T>) -> Vec<T> {
    let mut seen = Vec::new();
    for value in values {
        if !seen.contains(&value) {
            seen.push(value);
        }
    }
    seen
}
