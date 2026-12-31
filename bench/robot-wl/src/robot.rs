use crate::clock::{NS_PER_MS, NS_PER_S, now_ns};
use crate::colour::Rgb;
use crate::command::Position;
use crate::events::{
    BTN_LEFT, CaptureInbox, CopyResult, Flip, FlipInbox, Inbox, OutputInfo, PadInbox, PanelKind,
    Size,
};
use crate::halt::Halt;
use crate::link::Link;
use crate::memory::SharedMemory;
use crate::panel::{Panel, PanelSpec};
use crate::process::StopSignals;
use crate::random::Random;
use std::ops::RangeInclusive;
use wayland_client::globals::GlobalList;
use wayland_client::protocol::{
    wl_buffer::WlBuffer, wl_compositor::WlCompositor, wl_output::WlOutput, wl_pointer::ButtonState,
    wl_pointer::WlPointer, wl_seat::WlSeat, wl_shm::WlShm,
};
use wayland_client::{Dispatch, Proxy, QueueHandle};
use wayland_protocols::wp::presentation_time::client::wp_presentation::WpPresentation;
use wayland_protocols::xdg::xdg_output::zv1::client::zxdg_output_manager_v1::ZxdgOutputManagerV1;
use wayland_protocols_wlr::layer_shell::v1::client::zwlr_layer_shell_v1::ZwlrLayerShellV1;
use wayland_protocols_wlr::layer_shell::v1::client::zwlr_layer_surface_v1::Anchor;
use wayland_protocols_wlr::screencopy::v1::client::{
    zwlr_screencopy_frame_v1::ZwlrScreencopyFrameV1,
    zwlr_screencopy_manager_v1::ZwlrScreencopyManagerV1,
};
use wayland_protocols_wlr::virtual_pointer::v1::client::{
    zwlr_virtual_pointer_manager_v1::ZwlrVirtualPointerManagerV1,
    zwlr_virtual_pointer_v1::ZwlrVirtualPointerV1,
};

const SETUP_TIMEOUT_NS: i64 = 2 * NS_PER_S;
const FAREWELL_TIMEOUT_NS: i64 = 500 * NS_PER_MS;
const FEEDBACK_SIZE: Size = Size {
    width: 2,
    height: 2,
};
const FEEDBACK_COLOURS: [u32; 2] = [0x0100_0000, 0x0200_0000];
const PAD_BLOCK: usize = 2;
const PAD_COLOUR: u32 = 0xff30_3030;

pub const PAD_SIZE: Size = Size {
    width: 24,
    height: 24,
};
pub const SCALED_MESSAGE: &str =
    "the output is scaled: region capture leaks sessions in Hyprland; set scale 1";

#[derive(Clone, Copy)]
pub struct Frame {
    pub armed_ns: i64,
    pub ready_ns: i64,
    pub arrival_ns: i64,
    pub colour: Rgb,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Once,
    Forced,
    Bare,
}

pub enum Capture {
    Frame(Frame),
    Failed,
    TimedOut,
}

#[derive(Clone, Copy)]
pub struct Sent {
    pub before: i64,
    pub after: i64,
    pub time_ms: u32,
}

pub struct Robot {
    pub link: Link,
    pub random: Random,
    handle: QueueHandle<Inbox>,
    output: WlOutput,
    output_index: usize,
    compositor: WlCompositor,
    layer_shell: ZwlrLayerShellV1,
    presentation: WpPresentation,
    screencopy: ZwlrScreencopyManagerV1,
    seat: WlSeat,
    memory: SharedMemory,
    pointer: ZwlrVirtualPointerV1,
    button_down: bool,
    feedback: Panel,
    feedback_buffers: [WlBuffer; 2],
    feedback_commits: usize,
    pad: Option<(Panel, WlPointer)>,
    pad_buffer: WlBuffer,
}

impl Robot {
    pub fn connect(output_name: &str, seed: u64, signals: StopSignals) -> Result<Self, Halt> {
        let (mut link, globals) = Link::connect(signals)?;
        let handle = link.handle();
        let compositor: WlCompositor = bind(&globals, &handle, 4..=6)?;
        let shm: WlShm = bind(&globals, &handle, 1..=1)?;
        let seat: WlSeat = bind(&globals, &handle, 1..=5)?;
        let layer_shell: ZwlrLayerShellV1 = bind(&globals, &handle, 1..=4)?;
        let presentation: WpPresentation = bind(&globals, &handle, 1..=1)?;
        let screencopy: ZwlrScreencopyManagerV1 = bind(&globals, &handle, 3..=3)?;
        let pointers: ZwlrVirtualPointerManagerV1 = bind(&globals, &handle, 2..=2)?;
        let (output_index, output) = find_output(&mut link, &globals, output_name)?;
        let memory = SharedMemory::create(&shm, &handle)?;
        let pointer =
            pointers.create_virtual_pointer_with_output(Some(&seat), Some(&output), &handle, ());
        let feedback = Panel::open(
            &compositor,
            &layer_shell,
            &output,
            &handle,
            PanelSpec {
                kind: PanelKind::Feedback,
                namespace: "purereaction-robot",
                anchor: Anchor::Top | Anchor::Left,
                size: FEEDBACK_SIZE,
            },
        );
        let feedback_buffers = [0, 1].map(|index| {
            memory.filled_buffer(index, FEEDBACK_SIZE, FEEDBACK_COLOURS[index], &handle)
        });
        let pad_buffer = memory.filled_buffer(PAD_BLOCK, PAD_SIZE, PAD_COLOUR, &handle);
        let mut robot = Robot {
            link,
            random: Random::new(seed),
            handle,
            output,
            output_index,
            compositor,
            layer_shell,
            presentation,
            screencopy,
            seat,
            memory,
            pointer,
            button_down: false,
            feedback,
            feedback_buffers,
            feedback_commits: 0,
            pad: None,
            pad_buffer,
        };
        robot.show_feedback_panel()?;
        Ok(robot)
    }

    pub fn output(&self) -> &OutputInfo {
        &self.link.inbox.outputs[self.output_index]
    }

    pub fn contains(&self, position: Position) -> bool {
        let size = self.output().logical;
        (0..size.width).contains(&position.x) && (0..size.height).contains(&position.y)
    }

    pub fn refuses_captures(&self) -> bool {
        let allowed = std::env::var_os("ROBOT_WL_ALLOW_SCALED").is_some_and(|value| value == "1");
        self.is_scaled() && !allowed
    }

    pub fn refresh_ns(&self) -> i64 {
        let reported = self.flips().iter().rev().map(|flip| flip.refresh_ns);
        let from_mode = 1_000_000_000_000 / i64::from(self.output().refresh_mhz.max(1));
        reported
            .into_iter()
            .find(|&refresh| refresh > 0)
            .unwrap_or(from_mode)
    }

    pub fn flips(&self) -> &[Flip] {
        &self.link.inbox.presentation.flips
    }

    pub fn discarded(&self) -> usize {
        self.link.inbox.presentation.discarded
    }

    pub fn begin_run(&mut self, expected_frames: usize) {
        let inbox = &mut self.link.inbox.presentation;
        let run = inbox.run + 1;
        *inbox = FlipInbox {
            run,
            flips: Vec::with_capacity(expected_frames),
            discarded: 0,
        };
    }

    pub fn next_change(&mut self, sample: Position, deadline: i64) -> Result<Capture, Halt> {
        self.capture_region(sample, deadline, Mode::Bare)
    }

    pub fn flip_chain(
        &mut self,
        count: usize,
        until_ns: i64,
        is_enough: impl Fn(&[i64]) -> bool,
    ) -> Result<Vec<i64>, Halt> {
        self.begin_run(count);
        let mut times = Vec::with_capacity(count);
        while times.len() < count && now_ns() < until_ns && !is_enough(&times) {
            let seen = self.link.inbox.presentation.flips.len();
            let lost = self.link.inbox.presentation.discarded;
            self.commit_feedback();
            self.link.flush()?;
            self.link.wait_until(until_ns, |inbox| {
                inbox.presentation.flips.len() > seen || inbox.presentation.discarded > lost
            })?;
            match self.flips().get(seen) {
                Some(flip) => times.push(flip.presented_ns),
                None => break,
            }
        }
        Ok(times)
    }

    pub fn wait_for_flip_after(&mut self, ready_ns: i64, deadline: i64) -> Result<bool, Halt> {
        self.link.wait_until(deadline, |inbox| {
            let last = inbox.presentation.flips.last();
            last.is_some_and(|flip| flip.presented_ns > ready_ns)
        })
    }

    pub fn capture_in(
        &mut self,
        mode: Mode,
        position: Position,
        deadline: i64,
    ) -> Result<Capture, Halt> {
        self.capture_region(position, deadline, mode)
    }

    pub fn capture(&mut self, position: Position, deadline: i64) -> Result<Capture, Halt> {
        self.capture_region(position, deadline, Mode::Once)
    }

    fn capture_region(
        &mut self,
        position: Position,
        deadline: i64,
        mode: Mode,
    ) -> Result<Capture, Halt> {
        let serial = self.link.inbox.capture.serial + 1;
        self.link.inbox.capture = CaptureInbox {
            serial,
            ..CaptureInbox::default()
        };
        let frame = self.screencopy.capture_output_region(
            0,
            &self.output,
            position.x,
            position.y,
            1,
            1,
            &self.handle,
            serial,
        );
        let capture = self.finish_capture(&frame, deadline, mode);
        frame.destroy();
        capture
    }

    pub fn warp(&mut self, target: Position) -> Result<(), Halt> {
        let neighbour = match target.x + 1 < self.output().logical.width {
            true => target.x + 1,
            false => target.x - 1,
        };
        self.move_pointer(neighbour, target.y);
        self.move_pointer(target.x, target.y);
        self.link.flush()
    }

    pub fn press(&mut self) -> Result<Sent, Halt> {
        self.send_button(ButtonState::Pressed, None)
    }

    pub fn press_on(&mut self, target: Position) -> Result<Sent, Halt> {
        self.send_button(ButtonState::Pressed, Some(target))
    }

    pub fn release(&mut self) -> Result<Sent, Halt> {
        self.send_button(ButtonState::Released, None)
    }

    pub fn release_at(&mut self, deadline: i64) -> Result<(), Halt> {
        self.link.rest_until(deadline)?;
        self.release().map(|_| ())
    }

    pub fn release_if_down(&mut self) -> Result<(), Halt> {
        match self.button_down {
            true => self.release().map(|_| ()),
            false => Ok(()),
        }
    }

    pub fn open_pad(&mut self) -> Result<bool, Halt> {
        self.link.inbox.pad = PadInbox::default();
        if !self.link.inbox.has_pointer {
            return Ok(false);
        }
        let pointer = self.seat.get_pointer(&self.handle, ());
        let panel = Panel::open(
            &self.compositor,
            &self.layer_shell,
            &self.output,
            &self.handle,
            PanelSpec {
                kind: PanelKind::Pad,
                namespace: "purereaction-robot-pad",
                anchor: Anchor::Top | Anchor::Left,
                size: PAD_SIZE,
            },
        );
        self.pad = Some((panel, pointer));
        let deadline = now_ns() + SETUP_TIMEOUT_NS;
        let configured = self
            .link
            .wait_until(deadline, |inbox| inbox.pad.configured)?;
        if let (true, Some((panel, _))) = (configured, &self.pad) {
            panel.show(&self.pad_buffer);
        }
        self.link.flush()?;
        Ok(configured)
    }

    pub fn close_pad(&mut self) -> Result<(), Halt> {
        self.destroy_pad();
        self.link.flush()
    }

    fn is_scaled(&self) -> bool {
        self.output().logical != self.output().mode
    }

    fn show_feedback_panel(&mut self) -> Result<(), Halt> {
        let deadline = now_ns() + SETUP_TIMEOUT_NS;
        let configured = self
            .link
            .wait_until(deadline, |inbox| inbox.feedback_configured)?;
        if !configured {
            let message = "the compositor did not configure the robot's surface";
            return Err(Halt::Failure(message.into()));
        }
        self.feedback.show(&self.feedback_buffers[1]);
        self.link.sync(deadline).map(|_| ())
    }

    fn commit_feedback(&mut self) {
        let run = self.link.inbox.presentation.run;
        self.presentation
            .feedback(&self.feedback.surface, &self.handle, run);
        self.feedback
            .show(&self.feedback_buffers[self.feedback_commits % 2]);
        self.feedback_commits += 1;
    }

    fn finish_capture(
        &mut self,
        frame: &ZwlrScreencopyFrameV1,
        deadline: i64,
        mode: Mode,
    ) -> Result<Capture, Halt> {
        let answered = self.link.wait_until(deadline, |inbox| {
            inbox.capture.offers_done || inbox.capture.result.is_some()
        })?;
        if !answered {
            return Ok(Capture::TimedOut);
        }
        if self.link.inbox.capture.result.is_some() {
            return Ok(Capture::Failed);
        }
        if !self.send_copy(frame, mode) {
            eprintln!("robot-wl: the capture buffer offered is not one 32-bit pixel");
            return Ok(Capture::Failed);
        }
        self.link.flush()?;
        let armed_ns = now_ns();
        self.link
            .wait_until(deadline, |inbox| inbox.capture.result.is_some())?;
        Ok(match self.link.inbox.capture.result {
            None => Capture::TimedOut,
            Some(CopyResult::Failed) => Capture::Failed,
            Some(CopyResult::Ready {
                ready_ns,
                arrival_ns,
            }) => Capture::Frame(Frame {
                armed_ns,
                ready_ns,
                arrival_ns,
                colour: Rgb::from_xrgb(self.memory.captured_pixel()),
            }),
        })
    }

    fn send_copy(&mut self, frame: &ZwlrScreencopyFrameV1, mode: Mode) -> bool {
        let largest = if self.is_scaled() { 3 } else { 1 };
        let offer = self.link.inbox.capture.offer;
        let Some(offer) = offer.filter(|offer| offer.width.max(offer.height) <= largest) else {
            return false;
        };
        let Some(buffer) = self.memory.capture_buffer(offer, &self.handle).cloned() else {
            return false;
        };
        match mode {
            Mode::Once => frame.copy(&buffer),
            Mode::Forced => {
                self.commit_feedback();
                frame.copy(&buffer);
            }
            Mode::Bare => frame.copy_with_damage(&buffer),
        }
        true
    }

    fn move_pointer(&self, x: i32, y: i32) {
        let size = self.output().logical;
        self.pointer.motion_absolute(
            event_ms(now_ns()),
            x.max(0) as u32,
            y.max(0) as u32,
            size.width as u32,
            size.height as u32,
        );
        self.pointer.frame();
    }

    fn send_button(&mut self, state: ButtonState, target: Option<Position>) -> Result<Sent, Halt> {
        let before = now_ns();
        let time_ms = event_ms(before);
        self.button_down = state == ButtonState::Pressed;
        if let Some(target) = target {
            self.move_pointer(target.x, target.y);
        }
        self.pointer.button(time_ms, BTN_LEFT, state);
        self.pointer.frame();
        self.link.flush()?;
        Ok(Sent {
            before,
            after: now_ns(),
            time_ms,
        })
    }

    fn destroy_pad(&mut self) {
        if let Some((panel, pointer)) = self.pad.take() {
            if pointer.version() >= 3 {
                pointer.release();
            }
            panel.close();
        }
    }
}

impl Drop for Robot {
    fn drop(&mut self) {
        let _ = self.release_if_down();
        self.destroy_pad();
        self.pointer.destroy();
        self.feedback.close();
        let _ = self.link.sync(now_ns() + FAREWELL_TIMEOUT_NS);
    }
}

fn event_ms(ns: i64) -> u32 {
    (ns / NS_PER_MS) as u32
}

fn bind<I>(
    globals: &GlobalList,
    handle: &QueueHandle<Inbox>,
    versions: RangeInclusive<u32>,
) -> Result<I, Halt>
where
    I: Proxy + 'static,
    Inbox: Dispatch<I, ()>,
{
    globals
        .bind(handle, versions, ())
        .map_err(|error| Halt::failure(I::interface().name, error))
}

fn find_output(
    link: &mut Link,
    globals: &GlobalList,
    name: &str,
) -> Result<(usize, WlOutput), Halt> {
    let handle = link.handle();
    let xdg_outputs: ZxdgOutputManagerV1 = bind(globals, &handle, 1..=3)?;
    let mut outputs: Vec<WlOutput> = Vec::new();
    for global in globals.contents().clone_list() {
        if global.interface != WlOutput::interface().name {
            continue;
        }
        let index = outputs.len();
        let version = global.version.min(4);
        let output: WlOutput = globals
            .registry()
            .bind(global.name, version, &handle, index);
        xdg_outputs.get_xdg_output(&output, &handle, index);
        link.inbox.outputs.push(OutputInfo {
            global: global.name,
            ..OutputInfo::default()
        });
        outputs.push(output);
    }
    link.sync(now_ns() + SETUP_TIMEOUT_NS)?;
    let index = link
        .inbox
        .outputs
        .iter()
        .position(|output| output.name.as_deref() == Some(name))
        .ok_or_else(|| Halt::Failure(format!("no output named {name}")))?;
    let info = &link.inbox.outputs[index];
    if info.logical.width <= 0 || info.mode.width <= 0 || info.refresh_mhz <= 0 {
        return Err(Halt::Failure(format!("the size of {name} is unknown")));
    }
    link.inbox.chosen_output = Some(info.global);
    Ok((index, outputs.swap_remove(index)))
}
