use super::{display, failed, last_failure, pointer, time};
use crate::Settings;
use crate::json::{Line, quoted};
use std::mem::size_of;
use windows::Wdk::System::SystemServices::RtlGetVersion;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Media::{TIMERR_NOERROR, timeBeginPeriod};
use windows::Win32::Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation};
use windows::Win32::System::SystemInformation::OSVERSIONINFOW;
use windows::Win32::System::Threading::{
    GetCurrentProcess, GetCurrentThread, HIGH_PRIORITY_CLASS, OpenProcessToken, SetPriorityClass,
    SetThreadAffinityMask, SetThreadPriority, THREAD_PRIORITY_NORMAL,
    THREAD_PRIORITY_TIME_CRITICAL,
};
use windows::Win32::UI::HiDpi::{
    DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetSystemMetrics, SM_REMOTESESSION, SM_SWAPBUTTON, SetProcessDPIAware,
};

pub struct Started {
    pub priority: i32,
    cpu: Option<usize>,
    dpi_aware: bool,
    notes: Vec<String>,
}

pub fn prepare(settings: Settings) -> Started {
    let mut notes = Vec::new();
    let dpi_aware = noted(&mut notes, become_dpi_aware()).is_some();
    noted(&mut notes, pointer::release_on_stop());
    let period = unsafe { timeBeginPeriod(1) };
    if period != TIMERR_NOERROR {
        notes.push(format!("timeBeginPeriod failed: {period}"));
    }
    let cpu = settings
        .cpu
        .filter(|&cpu| noted(&mut notes, pin_to_cpu(cpu)).is_some());
    let priority = match settings.priority > 0 {
        true if noted(&mut notes, raise_priority()).is_some() => settings.priority,
        _ => 0,
    };
    if unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0 {
        notes.push("the mouse buttons are swapped: a left click arrives as a right click".into());
    }
    if unsafe { GetSystemMetrics(SM_REMOTESESSION) } != 0 {
        notes.push("this is a remote desktop session".into());
    }
    Started {
        priority,
        cpu,
        dpi_aware,
        notes,
    }
}

impl Started {
    pub fn ready_line(self, seed: u64) -> Line {
        let mut notes = self.notes;
        let name = display::primary_name().unwrap_or_else(|| {
            notes.push("EnumDisplayDevicesW gave no primary display".into());
            String::new()
        });
        let display = noted(&mut notes, display::current()).unwrap_or_default();
        if display.refresh_mhz == 0 {
            notes.push("the refresh rate is unknown".into());
        }
        let elevated = noted(&mut notes, is_elevated()).unwrap_or(false);
        let build = noted(&mut notes, windows_build()).unwrap_or(0);
        Line::new("ready", "ok")
            .text("output", &name)
            .value("width", display.width)
            .value("height", display.height)
            .value("modeWidth", display.width)
            .value("modeHeight", display.height)
            .value("refreshMhz", display.refresh_mhz)
            .value("cpu", self.cpu.map_or("-1".into(), |cpu| cpu.to_string()))
            .value("priority", self.priority)
            .value("seed", seed)
            .text("clock", "QueryPerformanceCounter")
            .value("qpcFrequency", time::frequency())
            .value("elevated", elevated)
            .value("build", build)
            .value("dpiAware", self.dpi_aware)
            .list("notes", notes.iter().map(|note| quoted(note)))
    }
}

pub struct Boost(());

impl Boost {
    pub fn new() -> Result<Self, String> {
        unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL) }
            .map(|()| Boost(()))
            .map_err(|error| failed("SetThreadPriority", &error))
    }

    pub fn when(raised: bool) -> Option<Self> {
        raised.then(|| Boost::new().ok()).flatten()
    }
}

impl Drop for Boost {
    fn drop(&mut self) {
        let _ = unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_NORMAL) };
    }
}

fn noted<T>(notes: &mut Vec<String>, result: Result<T, String>) -> Option<T> {
    result.map_err(|message| notes.push(message)).ok()
}

fn become_dpi_aware() -> Result<(), String> {
    let context = DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2;
    let Err(error) = (unsafe { SetProcessDpiAwarenessContext(context) }) else {
        return Ok(());
    };
    match unsafe { SetProcessDPIAware() }.as_bool() {
        true => Ok(()),
        false => Err(failed("SetProcessDpiAwarenessContext", &error)),
    }
}

fn pin_to_cpu(cpu: usize) -> Result<(), String> {
    let mask = u32::try_from(cpu)
        .ok()
        .and_then(|cpu| 1usize.checked_shl(cpu))
        .ok_or_else(|| format!("cpu {cpu} is outside the first 64, the thread is not pinned"))?;
    match unsafe { SetThreadAffinityMask(GetCurrentThread(), mask) } {
        0 => Err(last_failure("SetThreadAffinityMask")),
        _ => Ok(()),
    }
}

fn raise_priority() -> Result<(), String> {
    unsafe { SetPriorityClass(GetCurrentProcess(), HIGH_PRIORITY_CLASS) }
        .map_err(|error| failed("SetPriorityClass", &error))?;
    Boost::new().map(drop)
}

fn is_elevated() -> Result<bool, String> {
    let mut token = HANDLE::default();
    unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) }
        .map_err(|error| failed("OpenProcessToken", &error))?;
    let mut elevation = TOKEN_ELEVATION::default();
    let mut written = 0;
    let read = unsafe {
        GetTokenInformation(
            token,
            TokenElevation,
            Some((&raw mut elevation).cast()),
            size_of::<TOKEN_ELEVATION>() as u32,
            &mut written,
        )
    };
    let _ = unsafe { CloseHandle(token) };
    read.map(|()| elevation.TokenIsElevated != 0)
        .map_err(|error| failed("GetTokenInformation", &error))
}

fn windows_build() -> Result<u32, String> {
    let mut version = OSVERSIONINFOW {
        dwOSVersionInfoSize: size_of::<OSVERSIONINFOW>() as u32,
        ..Default::default()
    };
    match unsafe { RtlGetVersion(&mut version) } {
        status if status.is_ok() => Ok(version.dwBuildNumber),
        status => Err(format!("RtlGetVersion failed: 0x{:08X}", status.0)),
    }
}
