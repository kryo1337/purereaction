use super::{failed, last_failure, time};
use crate::clock::NS_PER_MS;
use crate::command::Position;
use std::mem::size_of;
use std::sync::atomic::{AtomicBool, Ordering};
use windows::Win32::Foundation::POINT;
use windows::Win32::System::Console::SetConsoleCtrlHandler;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_MOUSE, MOUSE_EVENT_FLAGS, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP,
    MOUSEINPUT, SendInput,
};
use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, SetCursorPos};
use windows::core::BOOL;

const RELEASE_TRIES: usize = 3;
const RELEASE_PAUSE_NS: i64 = 5 * NS_PER_MS;

static HELD: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Copy)]
pub struct Sent {
    pub before: i64,
    pub after: i64,
}

pub struct Held {
    pub sent: Sent,
}

impl Held {
    pub fn release(self) -> Result<i64, String> {
        release_button()?;
        Ok(time::now_ns())
    }

    pub fn release_at(self, deadline: i64) -> Result<i64, String> {
        time::wait_until(deadline);
        self.release()
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        let _ = release_button();
    }
}

pub fn press() -> Result<Held, String> {
    HELD.store(true, Ordering::SeqCst);
    let before = time::now_ns();
    let sent = send(MOUSEEVENTF_LEFTDOWN);
    let after = time::now_ns();
    if let Err(message) = sent {
        HELD.store(false, Ordering::SeqCst);
        return Err(message);
    }
    Ok(Held {
        sent: Sent { before, after },
    })
}

fn release_button() -> Result<(), String> {
    if !HELD.load(Ordering::SeqCst) {
        return Ok(());
    }
    let mut result = send(MOUSEEVENTF_LEFTUP);
    for _ in 1..RELEASE_TRIES {
        if result.is_ok() {
            break;
        }
        time::wait_until(time::now_ns() + RELEASE_PAUSE_NS);
        result = send(MOUSEEVENTF_LEFTUP);
    }
    if result.is_ok() {
        HELD.store(false, Ordering::SeqCst);
    }
    result
}

fn send(flags: MOUSE_EVENT_FLAGS) -> Result<(), String> {
    let input = INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dwFlags: flags,
                ..Default::default()
            },
        },
    };
    match unsafe { SendInput(&[input], size_of::<INPUT>() as i32) } {
        1 => Ok(()),
        _ => Err(last_failure("SendInput")),
    }
}

pub fn release_on_stop() -> Result<(), String> {
    unsafe { SetConsoleCtrlHandler(Some(stop), true) }
        .map_err(|error| failed("SetConsoleCtrlHandler", &error))
}

unsafe extern "system" fn stop(_event: u32) -> BOOL {
    let _ = release_button();
    false.into()
}

pub fn cursor() -> Result<Position, String> {
    let mut point = POINT::default();
    unsafe { GetCursorPos(&mut point) }.map_err(|error| failed("GetCursorPos", &error))?;
    Ok(Position {
        x: point.x,
        y: point.y,
    })
}

pub fn move_to(position: Position) -> Result<(), String> {
    unsafe { SetCursorPos(position.x, position.y) }
        .map_err(|error| failed("SetCursorPos", &error))?;
    let reached = cursor()?;
    match reached == position {
        true => Ok(()),
        false => Err(format!(
            "the cursor is at {},{} and not at {},{}",
            reached.x, reached.y, position.x, position.y
        )),
    }
}
