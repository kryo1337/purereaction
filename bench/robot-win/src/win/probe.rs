use super::duplication::Duplication;
use super::startup::Boost;
use super::{BAD_POSITION, Robot, display, time};
use crate::clock::NS_PER_S;
use crate::colour::Rgb;
use crate::command::Position;
use crate::json::{Line, quoted};
use crate::stats::{lengths, spread};

const FRAME_TIMEOUT_NS: i64 = 3 * NS_PER_S;
const COLOUR_CAPACITY: usize = 8;

pub fn run(robot: &Robot, count: usize, sample: Position) -> Result<Line, String> {
    if !display::current()?.contains(sample) {
        return Err(BAD_POSITION.into());
    }
    let mut duplication = Duplication::open(sample)?;
    let _boost = Boost::when(robot.raised);
    let begin = time::now_ns();
    let mut frames = Vec::with_capacity(count);
    while frames.len() < count {
        match duplication.next_frame(time::now_ns() + FRAME_TIMEOUT_NS)? {
            Some(frame) => frames.push(frame),
            None => break,
        }
    }
    let elapsed = time::now_ns() - begin;
    let presented: Vec<i64> = frames.iter().map(|frame| frame.present_ns).collect();
    let lags = frames
        .iter()
        .map(|frame| frame.arrival_ns - frame.present_ns);
    let mut colours: Vec<Rgb> = Vec::with_capacity(COLOUR_CAPACITY);
    for frame in &frames {
        if colours.len() < COLOUR_CAPACITY && !colours.contains(&frame.colour) {
            colours.push(frame.colour);
        }
    }
    Ok(Line::new("probe", "ok")
        .value("frames", frames.len())
        .value("elapsedNs", elapsed)
        .numbers("presentIntervalNs", spread(lengths(&presented)))
        .numbers("arrivalLagNs", spread(lags.collect()))
        .optional(
            "accumulatedMax",
            frames.iter().map(|frame| frame.accumulated).max(),
        )
        .list(
            "colours",
            colours.iter().map(|colour| quoted(&colour.hex())),
        ))
}
