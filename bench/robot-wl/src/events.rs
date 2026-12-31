use crate::clock::{event_time_ns, now_ns};
use wayland_client::globals::GlobalListContents;
use wayland_client::protocol::{
    wl_buffer, wl_callback, wl_compositor, wl_output, wl_pointer, wl_region, wl_registry, wl_seat,
    wl_shm, wl_shm_pool, wl_surface,
};
use wayland_client::{Connection, Dispatch, QueueHandle, WEnum, delegate_noop};
use wayland_protocols::wp::presentation_time::client::{wp_presentation, wp_presentation_feedback};
use wayland_protocols::xdg::xdg_output::zv1::client::{zxdg_output_manager_v1, zxdg_output_v1};
use wayland_protocols_wlr::layer_shell::v1::client::{zwlr_layer_shell_v1, zwlr_layer_surface_v1};
use wayland_protocols_wlr::screencopy::v1::client::{
    zwlr_screencopy_frame_v1, zwlr_screencopy_manager_v1,
};
use wayland_protocols_wlr::virtual_pointer::v1::client::{
    zwlr_virtual_pointer_manager_v1, zwlr_virtual_pointer_v1,
};

pub const BTN_LEFT: u32 = 0x110;

#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub struct Size {
    pub width: i32,
    pub height: i32,
}

#[derive(Clone, Default)]
pub struct OutputInfo {
    pub global: u32,
    pub name: Option<String>,
    pub logical: Size,
    pub mode: Size,
    pub refresh_mhz: i32,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Offer {
    pub format: wl_shm::Format,
    pub width: i32,
    pub height: i32,
    pub stride: i32,
}

#[derive(Clone, Copy)]
pub enum CopyResult {
    Ready { ready_ns: i64, arrival_ns: i64 },
    Failed,
}

#[derive(Default)]
pub struct CaptureInbox {
    pub serial: u64,
    pub offer: Option<Offer>,
    pub offers_done: bool,
    pub result: Option<CopyResult>,
}

#[derive(Clone, Copy)]
pub struct Flip {
    pub presented_ns: i64,
    pub arrival_ns: i64,
    pub refresh_ns: i64,
    pub seq: u64,
    pub flags: u32,
}

#[derive(Default)]
pub struct FlipInbox {
    pub run: u64,
    pub flips: Vec<Flip>,
    pub discarded: usize,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum PanelKind {
    Feedback,
    Pad,
}

#[derive(Clone, Copy)]
pub struct ButtonEvent {
    pub arrival_ns: i64,
    pub time_ms: u32,
}

#[derive(Default)]
pub struct PadInbox {
    pub configured: bool,
    pub entered: bool,
    pub pressed: Option<ButtonEvent>,
    pub released: Option<ButtonEvent>,
}

#[derive(Default)]
pub struct Inbox {
    pub outputs: Vec<OutputInfo>,
    pub chosen_output: Option<u32>,
    pub has_pointer: bool,
    pub feedback_configured: bool,
    pub capture: CaptureInbox,
    pub presentation: FlipInbox,
    pub pad: PadInbox,
    pub synced: bool,
    pub failure: Option<&'static str>,
}

impl Dispatch<wl_registry::WlRegistry, GlobalListContents> for Inbox {
    fn event(
        inbox: &mut Self,
        _: &wl_registry::WlRegistry,
        event: wl_registry::Event,
        _: &GlobalListContents,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let wl_registry::Event::GlobalRemove { name } = event
            && inbox.chosen_output == Some(name)
        {
            inbox.failure = Some("the output is gone");
        }
    }
}

impl Dispatch<wl_output::WlOutput, usize> for Inbox {
    fn event(
        inbox: &mut Self,
        _: &wl_output::WlOutput,
        event: wl_output::Event,
        &index: &usize,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let output = &mut inbox.outputs[index];
        match event {
            wl_output::Event::Name { name } => output.name = Some(name),
            wl_output::Event::Mode {
                flags: WEnum::Value(flags),
                width,
                height,
                refresh,
            } if flags.contains(wl_output::Mode::Current) => {
                output.mode = Size { width, height };
                output.refresh_mhz = refresh;
            }
            _ => {}
        }
    }
}

impl Dispatch<zxdg_output_v1::ZxdgOutputV1, usize> for Inbox {
    fn event(
        inbox: &mut Self,
        _: &zxdg_output_v1::ZxdgOutputV1,
        event: zxdg_output_v1::Event,
        &index: &usize,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let output = &mut inbox.outputs[index];
        match event {
            zxdg_output_v1::Event::LogicalSize { width, height } => {
                output.logical = Size { width, height };
            }
            zxdg_output_v1::Event::Name { name } => {
                output.name.get_or_insert(name);
            }
            _ => {}
        }
    }
}

impl Dispatch<wl_seat::WlSeat, ()> for Inbox {
    fn event(
        inbox: &mut Self,
        _: &wl_seat::WlSeat,
        event: wl_seat::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let wl_seat::Event::Capabilities {
            capabilities: WEnum::Value(capabilities),
        } = event
        {
            inbox.has_pointer = capabilities.contains(wl_seat::Capability::Pointer);
        }
    }
}

impl Dispatch<wl_pointer::WlPointer, ()> for Inbox {
    fn event(
        inbox: &mut Self,
        _: &wl_pointer::WlPointer,
        event: wl_pointer::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        match event {
            wl_pointer::Event::Enter { .. } => inbox.pad.entered = true,
            wl_pointer::Event::Leave { .. } => inbox.pad.entered = false,
            wl_pointer::Event::Button {
                time,
                button: BTN_LEFT,
                state: WEnum::Value(state),
                ..
            } => {
                let seen = Some(ButtonEvent {
                    arrival_ns: now_ns(),
                    time_ms: time,
                });
                match state {
                    wl_pointer::ButtonState::Pressed => inbox.pad.pressed = seen,
                    _ => inbox.pad.released = seen,
                }
            }
            _ => {}
        }
    }
}

impl Dispatch<zwlr_layer_surface_v1::ZwlrLayerSurfaceV1, PanelKind> for Inbox {
    fn event(
        inbox: &mut Self,
        layer: &zwlr_layer_surface_v1::ZwlrLayerSurfaceV1,
        event: zwlr_layer_surface_v1::Event,
        kind: &PanelKind,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        match (event, kind) {
            (zwlr_layer_surface_v1::Event::Configure { serial, .. }, _) => {
                layer.ack_configure(serial);
                match kind {
                    PanelKind::Feedback => inbox.feedback_configured = true,
                    PanelKind::Pad => inbox.pad.configured = true,
                }
            }
            (zwlr_layer_surface_v1::Event::Closed, PanelKind::Feedback) => {
                inbox.failure = Some("the compositor closed the robot's surface");
            }
            (zwlr_layer_surface_v1::Event::Closed, PanelKind::Pad) => inbox.pad.entered = false,
            _ => {}
        }
    }
}

impl Dispatch<zwlr_screencopy_frame_v1::ZwlrScreencopyFrameV1, u64> for Inbox {
    fn event(
        inbox: &mut Self,
        _: &zwlr_screencopy_frame_v1::ZwlrScreencopyFrameV1,
        event: zwlr_screencopy_frame_v1::Event,
        &serial: &u64,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let capture = &mut inbox.capture;
        if serial != capture.serial {
            return;
        }
        match event {
            zwlr_screencopy_frame_v1::Event::Buffer {
                format: WEnum::Value(format),
                width,
                height,
                stride,
            } => {
                capture.offer = Some(Offer {
                    format,
                    width: width as i32,
                    height: height as i32,
                    stride: stride as i32,
                });
            }
            zwlr_screencopy_frame_v1::Event::BufferDone => capture.offers_done = true,
            zwlr_screencopy_frame_v1::Event::Ready {
                tv_sec_hi,
                tv_sec_lo,
                tv_nsec,
            } => {
                capture.result = Some(CopyResult::Ready {
                    ready_ns: event_time_ns(tv_sec_hi, tv_sec_lo, tv_nsec),
                    arrival_ns: now_ns(),
                });
            }
            zwlr_screencopy_frame_v1::Event::Failed => {
                capture.result = Some(CopyResult::Failed);
            }
            _ => {}
        }
    }
}

impl Dispatch<wp_presentation::WpPresentation, ()> for Inbox {
    fn event(
        inbox: &mut Self,
        _: &wp_presentation::WpPresentation,
        event: wp_presentation::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let wp_presentation::Event::ClockId { clk_id } = event
            && clk_id != libc::CLOCK_MONOTONIC as u32
        {
            inbox.failure = Some("presentation times are not in CLOCK_MONOTONIC");
        }
    }
}

impl Dispatch<wp_presentation_feedback::WpPresentationFeedback, u64> for Inbox {
    fn event(
        inbox: &mut Self,
        _: &wp_presentation_feedback::WpPresentationFeedback,
        event: wp_presentation_feedback::Event,
        &run: &u64,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let presentation = &mut inbox.presentation;
        if run != presentation.run {
            return;
        }
        match event {
            wp_presentation_feedback::Event::Presented {
                tv_sec_hi,
                tv_sec_lo,
                tv_nsec,
                refresh,
                seq_hi,
                seq_lo,
                flags,
            } => presentation.flips.push(Flip {
                presented_ns: event_time_ns(tv_sec_hi, tv_sec_lo, tv_nsec),
                arrival_ns: now_ns(),
                refresh_ns: i64::from(refresh),
                seq: (u64::from(seq_hi) << 32) | u64::from(seq_lo),
                flags: flags.into(),
            }),
            wp_presentation_feedback::Event::Discarded => presentation.discarded += 1,
            _ => {}
        }
    }
}

impl Dispatch<wl_callback::WlCallback, ()> for Inbox {
    fn event(
        inbox: &mut Self,
        _: &wl_callback::WlCallback,
        _: wl_callback::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        inbox.synced = true;
    }
}

delegate_noop!(Inbox: ignore wl_compositor::WlCompositor);
delegate_noop!(Inbox: ignore wl_region::WlRegion);
delegate_noop!(Inbox: ignore wl_surface::WlSurface);
delegate_noop!(Inbox: ignore wl_shm::WlShm);
delegate_noop!(Inbox: ignore wl_shm_pool::WlShmPool);
delegate_noop!(Inbox: ignore wl_buffer::WlBuffer);
delegate_noop!(Inbox: ignore zxdg_output_manager_v1::ZxdgOutputManagerV1);
delegate_noop!(Inbox: ignore zwlr_layer_shell_v1::ZwlrLayerShellV1);
delegate_noop!(Inbox: ignore zwlr_screencopy_manager_v1::ZwlrScreencopyManagerV1);
delegate_noop!(Inbox: ignore zwlr_virtual_pointer_manager_v1::ZwlrVirtualPointerManagerV1);
delegate_noop!(Inbox: ignore zwlr_virtual_pointer_v1::ZwlrVirtualPointerV1);
