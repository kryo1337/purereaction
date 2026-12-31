use super::{failed, last_failure, time};
use crate::command::Position;
use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::Graphics::Gdi::{COLOR_WINDOW, HBRUSH};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, MSG, PM_REMOVE, PeekMessageW,
    RegisterClassW, UnregisterClassW, WNDCLASSW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
    WS_POPUP, WS_VISIBLE, WindowFromPoint,
};
use windows::core::{PCWSTR, w};

const CLASS: PCWSTR = w!("robot-win-pad");
const CORNER: i32 = 40;
const SIZE: i32 = 64;

pub const CENTRE: Position = Position {
    x: CORNER + SIZE / 2,
    y: CORNER + SIZE / 2,
};

#[derive(Clone, Copy)]
pub struct Seen {
    pub arrival_ns: i64,
    pub tick_lag_ms: i64,
}

struct Class(HINSTANCE);

impl Class {
    fn register() -> Result<Self, String> {
        let instance: HINSTANCE = unsafe { GetModuleHandleW(None) }
            .map_err(|error| failed("GetModuleHandleW", &error))?
            .into();
        let class = WNDCLASSW {
            lpfnWndProc: Some(handle_message),
            hInstance: instance,
            hbrBackground: HBRUSH((COLOR_WINDOW.0 + 1) as usize as *mut _),
            lpszClassName: CLASS,
            ..Default::default()
        };
        match unsafe { RegisterClassW(&class) } {
            0 => Err(last_failure("RegisterClassW")),
            _ => Ok(Class(instance)),
        }
    }
}

impl Drop for Class {
    fn drop(&mut self) {
        let _ = unsafe { UnregisterClassW(CLASS, Some(self.0)) };
    }
}

pub struct Pad {
    window: HWND,
    _class: Class,
}

impl Pad {
    pub fn open() -> Result<Self, String> {
        let class = Class::register()?;
        let window = unsafe {
            CreateWindowExW(
                WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                CLASS,
                w!("robot-win"),
                WS_POPUP | WS_VISIBLE,
                CORNER,
                CORNER,
                SIZE,
                SIZE,
                None,
                None,
                Some(class.0),
                None,
            )
        }
        .map_err(|error| failed("CreateWindowExW", &error))?;
        Ok(Pad {
            window,
            _class: class,
        })
    }

    pub fn is_under(&self, position: Position) -> bool {
        let point = POINT {
            x: position.x,
            y: position.y,
        };
        unsafe { WindowFromPoint(point) == self.window }
    }

    pub fn pump_until(&self, deadline: i64) {
        while time::now_ns() < deadline {
            while next_message().is_some() {}
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
    }

    pub fn wait_for(&self, message: u32, deadline: i64) -> Option<Seen> {
        while time::now_ns() < deadline {
            let Some((read, seen)) = next_message() else {
                std::hint::spin_loop();
                continue;
            };
            if read.message == message && read.hwnd == self.window {
                return Some(seen);
            }
        }
        None
    }
}

impl Drop for Pad {
    fn drop(&mut self) {
        let _ = unsafe { DestroyWindow(self.window) };
    }
}

fn next_message() -> Option<(MSG, Seen)> {
    let mut message = MSG::default();
    if !unsafe { PeekMessageW(&mut message, None, 0, 0, PM_REMOVE) }.as_bool() {
        return None;
    }
    let arrival_ns = time::now_ns();
    let lag = unsafe { GetTickCount() }.wrapping_sub(message.time) as i32;
    unsafe { DispatchMessageW(&message) };
    let seen = Seen {
        arrival_ns,
        tick_lag_ms: i64::from(lag),
    };
    Some((message, seen))
}

unsafe extern "system" fn handle_message(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    unsafe { DefWindowProcW(window, message, wparam, lparam) }
}
