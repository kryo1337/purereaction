use super::{last_failure, utf16_text};
use crate::clock;
use crate::colour::Rgb;
use crate::command::Position;
use std::mem::size_of;
use windows::Win32::Graphics::Gdi::{
    CLR_INVALID, DEVMODEW, DISPLAY_DEVICE_PRIMARY_DEVICE, DISPLAY_DEVICEW, ENUM_CURRENT_SETTINGS,
    EnumDisplayDevicesW, EnumDisplaySettingsW, GetDC, GetPixel, HDC, ReleaseDC,
};
use windows::core::PCWSTR;

#[derive(Clone, Copy, Default)]
pub struct Display {
    pub width: u32,
    pub height: u32,
    pub refresh_mhz: u32,
}

impl Display {
    pub fn contains(self, position: Position) -> bool {
        let inside =
            |value: i32, size: u32| u32::try_from(value).is_ok_and(|distance| distance < size);
        inside(position.x, self.width) && inside(position.y, self.height)
    }

    pub fn refresh_ns(self) -> Option<i64> {
        clock::refresh_ns(self.refresh_mhz)
    }
}

pub fn current() -> Result<Display, String> {
    let mut mode = DEVMODEW {
        dmSize: size_of::<DEVMODEW>() as u16,
        ..Default::default()
    };
    if !unsafe { EnumDisplaySettingsW(PCWSTR::null(), ENUM_CURRENT_SETTINGS, &mut mode) }.as_bool()
    {
        return Err("EnumDisplaySettingsW gave no mode of the primary display".into());
    }
    let hertz = match mode.dmDisplayFrequency {
        0 | 1 => 0,
        hertz => hertz,
    };
    Ok(Display {
        width: mode.dmPelsWidth,
        height: mode.dmPelsHeight,
        refresh_mhz: hertz.saturating_mul(1000),
    })
}

pub fn primary_name() -> Option<String> {
    for index in 0.. {
        let mut device = DISPLAY_DEVICEW {
            cb: size_of::<DISPLAY_DEVICEW>() as u32,
            ..Default::default()
        };
        if !unsafe { EnumDisplayDevicesW(PCWSTR::null(), index, &mut device, 0) }.as_bool() {
            return None;
        }
        if device.StateFlags.contains(DISPLAY_DEVICE_PRIMARY_DEVICE) {
            return Some(utf16_text(&device.DeviceName));
        }
    }
    None
}

pub struct Screen(HDC);

impl Screen {
    pub fn open() -> Result<Self, String> {
        let context = unsafe { GetDC(None) };
        match context.is_invalid() {
            true => Err("GetDC gave no screen context".into()),
            false => Ok(Screen(context)),
        }
    }

    pub fn pixel(&self, position: Position) -> Result<Rgb, String> {
        match unsafe { GetPixel(self.0, position.x, position.y) }.0 {
            CLR_INVALID => Err(last_failure("GetPixel")),
            raw => Ok(Rgb::from_colorref(raw)),
        }
    }
}

impl Drop for Screen {
    fn drop(&mut self) {
        unsafe { ReleaseDC(None, self.0) };
    }
}

pub fn pixel(position: Position) -> Result<Rgb, String> {
    Screen::open()?.pixel(position)
}
