use crate::events::{Inbox, Offer, Size};
use crate::halt::Halt;
use std::os::fd::{AsFd, FromRawFd, OwnedFd};
use std::ptr::{NonNull, null_mut};
use wayland_client::QueueHandle;
use wayland_client::protocol::{wl_buffer::WlBuffer, wl_shm, wl_shm_pool::WlShmPool};

const BLOCK_BYTES: usize = 4096;
const BLOCKS: usize = 4;
const POOL_BYTES: usize = BLOCK_BYTES * BLOCKS;
const CAPTURE_BLOCK: usize = BLOCKS - 1;

pub const PANEL_BLOCKS: usize = CAPTURE_BLOCK;

pub struct SharedMemory {
    pixels: NonNull<u32>,
    pool: WlShmPool,
    capture: Option<(Offer, WlBuffer)>,
}

impl SharedMemory {
    pub fn create(shm: &wl_shm::WlShm, handle: &QueueHandle<Inbox>) -> Result<Self, Halt> {
        let raw = unsafe { libc::memfd_create(c"robot-wl".as_ptr(), libc::MFD_CLOEXEC) };
        if raw < 0 {
            return Err(Halt::system("memfd_create"));
        }
        let fd = unsafe { OwnedFd::from_raw_fd(raw) };
        if unsafe { libc::ftruncate(raw, POOL_BYTES as libc::off_t) } != 0 {
            return Err(Halt::system("ftruncate"));
        }
        let address = unsafe {
            libc::mmap(
                null_mut(),
                POOL_BYTES,
                libc::PROT_READ | libc::PROT_WRITE,
                libc::MAP_SHARED,
                raw,
                0,
            )
        };
        let pixels = match NonNull::new(address) {
            Some(pixels) if address != libc::MAP_FAILED => pixels.cast(),
            _ => return Err(Halt::system("mmap")),
        };
        Ok(SharedMemory {
            pixels,
            pool: shm.create_pool(fd.as_fd(), POOL_BYTES as i32, handle, ()),
            capture: None,
        })
    }

    pub fn filled_buffer(
        &self,
        block: usize,
        size: Size,
        argb: u32,
        handle: &QueueHandle<Inbox>,
    ) -> WlBuffer {
        let count = (size.width * size.height) as usize;
        assert!(block < PANEL_BLOCKS && count * 4 <= BLOCK_BYTES);
        for index in 0..count {
            unsafe { self.block(block).add(index).write_volatile(argb) };
        }
        self.pool.create_buffer(
            (block * BLOCK_BYTES) as i32,
            size.width,
            size.height,
            size.width * 4,
            wl_shm::Format::Argb8888,
            handle,
            (),
        )
    }

    pub fn capture_buffer(
        &mut self,
        offer: Offer,
        handle: &QueueHandle<Inbox>,
    ) -> Option<&WlBuffer> {
        let reusable = matches!(&self.capture, Some((known, _)) if *known == offer);
        if !reusable {
            if !fits(offer) {
                return None;
            }
            let buffer = self.pool.create_buffer(
                (CAPTURE_BLOCK * BLOCK_BYTES) as i32,
                offer.width,
                offer.height,
                offer.stride,
                offer.format,
                handle,
                (),
            );
            if let Some((_, old)) = self.capture.replace((offer, buffer)) {
                old.destroy();
            }
        }
        self.capture.as_ref().map(|(_, buffer)| buffer)
    }

    pub fn captured_pixel(&self) -> u32 {
        unsafe { self.block(CAPTURE_BLOCK).read_volatile() }
    }

    fn block(&self, block: usize) -> *mut u32 {
        unsafe { self.pixels.as_ptr().add(block * BLOCK_BYTES / 4) }
    }
}

fn fits(offer: Offer) -> bool {
    let known_format = matches!(
        offer.format,
        wl_shm::Format::Argb8888 | wl_shm::Format::Xrgb8888
    );
    let bytes = i64::from(offer.stride) * i64::from(offer.height);
    known_format
        && offer.width > 0
        && offer.height > 0
        && offer.stride >= offer.width * 4
        && bytes <= BLOCK_BYTES as i64
}
