use crate::halt::Halt;
use std::mem::{size_of, zeroed};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
use std::ptr::null;

pub fn pin_to_cpu(cpu: usize) -> Result<(), Halt> {
    if cpu >= libc::CPU_SETSIZE as usize {
        return Err(Halt::Failure(format!("no cpu {cpu}")));
    }
    let result = unsafe {
        let mut cpus: libc::cpu_set_t = zeroed();
        libc::CPU_SET(cpu, &mut cpus);
        libc::sched_setaffinity(0, size_of::<libc::cpu_set_t>(), &cpus)
    };
    match result {
        0 => Ok(()),
        _ => Err(Halt::system("sched_setaffinity")),
    }
}

pub fn raise_priority(wanted: i32) -> i32 {
    if wanted <= 0 {
        return 0;
    }
    let parameters = libc::sched_param {
        sched_priority: wanted,
    };
    if unsafe { libc::sched_setscheduler(0, libc::SCHED_FIFO, &parameters) } == 0 {
        return wanted;
    }
    let error = std::io::Error::last_os_error();
    eprintln!("robot-wl: SCHED_FIFO refused, normal scheduling stays: {error}");
    0
}

pub struct StopSignals(OwnedFd);

impl StopSignals {
    pub fn catch() -> Result<Self, Halt> {
        let fd = unsafe {
            let mut signals: libc::sigset_t = zeroed();
            libc::sigemptyset(&mut signals);
            libc::sigaddset(&mut signals, libc::SIGTERM);
            libc::sigaddset(&mut signals, libc::SIGINT);
            if libc::sigprocmask(libc::SIG_BLOCK, &signals, std::ptr::null_mut()) != 0 {
                return Err(Halt::system("sigprocmask"));
            }
            libc::signalfd(-1, &signals, libc::SFD_CLOEXEC | libc::SFD_NONBLOCK)
        };
        if fd < 0 {
            return Err(Halt::system("signalfd"));
        }
        Ok(StopSignals(unsafe { OwnedFd::from_raw_fd(fd) }))
    }

    pub fn fd(&self) -> RawFd {
        self.0.as_raw_fd()
    }

    pub fn consume(&self) {
        let mut info = [0u8; size_of::<libc::signalfd_siginfo>()];
        unsafe { libc::read(self.fd(), info.as_mut_ptr().cast(), info.len()) };
    }
}

pub fn poll_readable<const N: usize>(fds: [RawFd; N], timeout_ns: i64) -> Result<[bool; N], Halt> {
    let mut entries = fds.map(|fd| libc::pollfd {
        fd,
        events: libc::POLLIN,
        revents: 0,
    });
    let timeout = crate::clock::timespec(timeout_ns.max(0));
    let count = unsafe { libc::ppoll(entries.as_mut_ptr(), N as libc::nfds_t, &timeout, null()) };
    if count >= 0 {
        return Ok(entries.map(|entry| entry.revents != 0));
    }
    match std::io::Error::last_os_error() {
        error if error.kind() == std::io::ErrorKind::Interrupted => Ok([false; N]),
        error => Err(Halt::failure("poll", error)),
    }
}
