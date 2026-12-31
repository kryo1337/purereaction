use crate::clock::{NS_PER_MS, ms_to_ns, now_ns, spin_until};
use crate::colour::Rgb;
use crate::command::Trial;
use crate::halt::Halt;
use crate::json::{Line, print_error};
use crate::robot::{Capture, Frame, Robot, SCALED_MESSAGE, Sent};
use crate::timeline::{DROP_LIMIT_NS, first_point_from, grid_anchor, waited_for_damage};
use crate::watcher::{Verdict, Watcher};

const COLOUR_CAPACITY: usize = 16;
const FRAME_RESERVE: usize = 4096;
const SPIN_NS: i64 = NS_PER_MS;
const FLIP_WAIT_REFRESHES: i64 = 4;
const FLIP_WAIT_SLACK_NS: i64 = 5 * NS_PER_MS;
const CHAIN_FRAMES: usize = 12;
const CHAIN_MARGIN_NS: i64 = 70 * NS_PER_MS;
const SETTLE_NS: i64 = 2 * NS_PER_MS;

struct Watch {
    status: &'static str,
    frames: Vec<Frame>,
    wait_index: Option<usize>,
    green: Option<Green>,
}

struct Green {
    index: usize,
    chain: Vec<i64>,
    colour_after: Option<Rgb>,
    grid_ns: Option<i64>,
    flip_ns: i64,
}

struct Outcome {
    delay: i64,
    start: Option<Sent>,
    watch: Watch,
    sent: Option<Sent>,
}

pub fn run(robot: &mut Robot, trial: &Trial) -> Result<(), Halt> {
    if robot.refuses_captures() {
        return print_error(&trial.id, SCALED_MESSAGE);
    }
    if !robot.contains(trial.sample) || !robot.contains(trial.press) {
        return print_error(&trial.id, "sample or press position outside the screen");
    }
    let delay = ms_to_ns(trial.delay_ms + trial.jitter_ms * robot.random.uniform());
    let hold = ms_to_ns(trial.hold_ms);
    robot.warp(trial.press)?;
    let mut start = None;
    if trial.start_click {
        let sent = robot.press()?;
        robot.release_at(sent.after.saturating_add(hold))?;
        start = Some(sent);
    }
    let watch = watch_for_green(robot, trial, delay)?;
    let mut sent = None;
    if let Some(green_ns) = watch.green.as_ref().map(|green| green.flip_ns) {
        let press = press_at(robot, trial, green_ns.saturating_add(delay))?;
        robot.release_at(press.after.saturating_add(hold))?;
        sent = Some(press);
    }
    report(
        robot,
        trial,
        Outcome {
            delay,
            start,
            watch,
            sent,
        },
    )
}

fn press_at(robot: &mut Robot, trial: &Trial, target: i64) -> Result<Sent, Halt> {
    robot.link.rest_until(target.saturating_sub(SPIN_NS))?;
    spin_until(target);
    robot.press_on(trial.press)
}

fn watch_for_green(robot: &mut Robot, trial: &Trial, press_delay: i64) -> Result<Watch, Halt> {
    robot.begin_run(CHAIN_FRAMES);
    let mut watcher = Watcher::new(trial, now_ns());
    let mut watch = Watch {
        status: "ok",
        frames: Vec::with_capacity(FRAME_RESERVE),
        wait_index: None,
        green: None,
    };
    loop {
        let captured = match watch.frames.is_empty() {
            true => robot.capture(trial.sample, watcher.deadline())?,
            false => robot.next_change(trial.sample, watcher.deadline())?,
        };
        let frame = match captured {
            Capture::Frame(frame) => frame,
            Capture::Failed => {
                watch.status = "capture_failed";
                return Ok(watch);
            }
            Capture::TimedOut => {
                watch.status = watcher.timeout_status();
                return Ok(watch);
            }
        };
        let index = watch.frames.len();
        watch.frames.push(frame);
        match watcher.observe(frame.colour, frame.arrival_ns) {
            Verdict::Watching => {}
            Verdict::WaitSeen => watch.wait_index = Some(index),
            Verdict::Ended(status) => {
                watch.status = status;
                return Ok(watch);
            }
            Verdict::Green => {
                let refresh = robot.refresh_ns();
                robot
                    .link
                    .rest_until(frame.ready_ns + refresh + SETTLE_NS)?;
                let patience = FLIP_WAIT_REFRESHES * refresh + FLIP_WAIT_SLACK_NS;
                let chain_end = frame.ready_ns + press_delay - CHAIN_MARGIN_NS;
                let chain = robot.flip_chain(CHAIN_FRAMES, chain_end, |flips| {
                    grid_anchor(flips, refresh).is_some()
                })?;
                let grid_ns = grid_anchor(&chain, refresh);
                let flip_ns = frame.ready_ns;
                let colour_after = match robot.capture(trial.sample, now_ns() + patience)? {
                    Capture::Frame(after) => Some(after.colour),
                    Capture::Failed | Capture::TimedOut => None,
                };
                watch.green = Some(Green {
                    index,
                    chain,
                    colour_after,
                    grid_ns,
                    flip_ns,
                });
                return Ok(watch);
            }
        }
    }
}

fn report(robot: &Robot, trial: &Trial, outcome: Outcome) -> Result<(), Halt> {
    let Outcome {
        delay,
        start,
        watch,
        sent,
    } = outcome;
    let refresh = robot.refresh_ns();
    let frames = &watch.frames;
    let green = watch.green.as_ref();
    let green_ns = green.map(|green| green.flip_ns);
    let grid_ns = green.and_then(|green| green.grid_ns);
    let green_frame = green.map(|green| frames[green.index]);
    let earlier = green
        .and_then(|green| green.index.checked_sub(1))
        .map(|index| frames[index]);
    let after_wait = watch.wait_index.unwrap_or(frames.len());
    let reads = frames.len().saturating_sub(after_wait + 1);

    let mut line = Line::new(&trial.id, watch.status)
        .text("input", "click")
        .text("start", if trial.start_click { "click" } else { "none" })
        .value("seed", robot.random.seed())
        .value("delayNs", delay)
        .list("press", [trial.press.x, trial.press.y])
        .list("sample", [trial.sample.x, trial.sample.y])
        .optional("startBeforeNs", start.map(|sent| sent.before))
        .optional("startAfterNs", start.map(|sent| sent.after))
        .optional(
            "waitSeenNs",
            watch.wait_index.map(|index| frames[index].ready_ns),
        )
        .optional("greenNs", green_ns)
        .optional("sendBeforeNs", sent.map(|sent| sent.before))
        .optional("sendAfterNs", sent.map(|sent| sent.after));
    if let (Some(green_ns), Some(frame), Some(sent)) = (green_ns, green_frame, sent) {
        let waited = waited_for_damage(
            frame.armed_ns,
            frame.ready_ns,
            earlier.map(|earlier| earlier.ready_ns),
            refresh,
        );
        let still_green = green.is_some_and(|green| green.colour_after == Some(frame.colour));
        let transition = match waited && still_green {
            true => 0,
            false => refresh,
        };
        let overshoot = sent.after - (green_ns + delay);
        let drop_near = transition > DROP_LIMIT_NS || overshoot > DROP_LIMIT_NS;
        line = line
            .value("longestGapNs", 0)
            .value("nearGapNs", 0)
            .value("transitionGapNs", transition)
            .value("overshootNs", overshoot)
            .value("dropStrict", drop_near)
            .value("dropNear", drop_near)
            .value("waitedForDamage", waited)
            .value("stillGreen", still_green);
    }
    line.value("observed", false)
        .optional("deliveredNs", None::<i64>)
        .value("reads", reads)
        .list("gapsOverLimit", std::iter::empty::<String>())
        .value("gapListFull", false)
        .list("colours", first_colours(frames))
        .value("refreshNs", refresh)
        .optional("greenArmedNs", green_frame.map(|frame| frame.armed_ns))
        .optional("greenReadyNs", green_frame.map(|frame| frame.ready_ns))
        .optional(
            "greenReadyArrivalNs",
            green_frame.map(|frame| frame.arrival_ns),
        )
        .optional("prevReadyNs", earlier.map(|earlier| earlier.ready_ns))
        .optional("gridNs", grid_ns)
        .optional(
            "refreshWaitNs",
            grid_ns.zip(green_frame).map(|(anchor, frame)| {
                first_point_from(anchor, frame.ready_ns, refresh) - frame.ready_ns
            }),
        )
        .list(
            "chainFlipNs",
            green.iter().flat_map(|green| green.chain.iter().copied()),
        )
        .value("frames", frames.len())
        .optional("sendFlushNs", sent.map(|sent| sent.after - sent.before))
        .print()
}

fn first_colours(frames: &[Frame]) -> Vec<String> {
    let mut seen = Vec::with_capacity(COLOUR_CAPACITY);
    let mut items = Vec::with_capacity(COLOUR_CAPACITY);
    for frame in frames {
        if seen.len() < COLOUR_CAPACITY && !seen.contains(&frame.colour) {
            seen.push(frame.colour);
            items.push(format!("[\"{}\",{}]", frame.colour.hex(), frame.ready_ns));
        }
    }
    items
}
