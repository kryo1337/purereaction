use super::pad::{CENTRE, Pad, Seen};
use super::pointer::{self, Sent};
use super::startup::Boost;
use super::{Robot, time};
use crate::clock::NS_PER_MS;
use crate::command::Position;
use crate::json::Line;
use crate::stats::spread;
use windows::Win32::UI::WindowsAndMessaging::{WM_LBUTTONDOWN, WM_LBUTTONUP};

const SETTLE_NS: i64 = 100 * NS_PER_MS;
const BUTTON_TIMEOUT_NS: i64 = 500 * NS_PER_MS;
const PAUSE_NS: i64 = 20 * NS_PER_MS;

struct Click {
    sent: Sent,
    seen: Option<Seen>,
}

struct CursorHome(Position);

impl Drop for CursorHome {
    fn drop(&mut self) {
        let _ = pointer::move_to(self.0);
    }
}

pub fn run(robot: &Robot, count: usize) -> Result<Line, String> {
    let _home = CursorHome(pointer::cursor()?);
    let pad = Pad::open()?;
    pointer::move_to(CENTRE)?;
    pad.pump_until(time::now_ns() + SETTLE_NS);
    let _boost = Boost::when(robot.raised);
    let mut clicks = Vec::with_capacity(count);
    for _ in 0..count {
        clicks.push(click(&pad)?);
        pad.pump_until(time::now_ns() + PAUSE_NS);
    }
    Ok(report(&clicks))
}

fn click(pad: &Pad) -> Result<Click, String> {
    if !pad.is_under(pointer::cursor()?) {
        return Err(
            "the cursor is not over the robot's window, or another window covers it".into(),
        );
    }
    let held = pointer::press()?;
    let sent = held.sent;
    let seen = pad.wait_for(WM_LBUTTONDOWN, time::now_ns() + BUTTON_TIMEOUT_NS);
    held.release()?;
    pad.wait_for(WM_LBUTTONUP, time::now_ns() + BUTTON_TIMEOUT_NS);
    Ok(Click { sent, seen })
}

fn report(clicks: &[Click]) -> Line {
    let received = || {
        clicks
            .iter()
            .filter_map(|click| click.seen.map(|seen| (click.sent, seen)))
    };
    let to_button = received().map(|(sent, seen)| seen.arrival_ns - sent.before);
    let tick_lag = received().map(|(_, seen)| seen.tick_lag_ms);
    let calls = clicks
        .iter()
        .map(|click| click.sent.after - click.sent.before);
    Line::new("latency", "ok")
        .value("n", clicks.len())
        .value("received", received().count())
        .numbers("sendToButtonNs", spread(to_button.collect()))
        .numbers("sendCallNs", spread(calls.collect()))
        .numbers("messageTickLagMs", spread(tick_lag.collect()))
}
