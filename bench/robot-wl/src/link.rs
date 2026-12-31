use crate::clock::now_ns;
use crate::events::Inbox;
use crate::halt::Halt;
use crate::process::{StopSignals, poll_readable};
use std::io::ErrorKind;
use std::os::fd::{AsFd, AsRawFd, RawFd};
use wayland_client::backend::WaylandError;
use wayland_client::globals::{GlobalList, registry_queue_init};
use wayland_client::{Connection, EventQueue, QueueHandle};

const NO_FD: RawFd = -1;

pub struct Link {
    connection: Connection,
    queue: EventQueue<Inbox>,
    signals: StopSignals,
    pub inbox: Inbox,
}

impl Link {
    pub fn connect(signals: StopSignals) -> Result<(Self, GlobalList), Halt> {
        let connection = Connection::connect_to_env()
            .map_err(|error| Halt::failure("connection to Wayland", error))?;
        let (globals, queue) = registry_queue_init(&connection)
            .map_err(|error| Halt::failure("list of Wayland globals", error))?;
        let link = Link {
            connection,
            queue,
            signals,
            inbox: Inbox::default(),
        };
        Ok((link, globals))
    }

    pub fn handle(&self) -> QueueHandle<Inbox> {
        self.queue.handle()
    }

    pub fn flush(&self) -> Result<(), Halt> {
        self.queue
            .flush()
            .map_err(|error| Halt::failure("Wayland connection", error))
    }

    pub fn pump(&mut self, deadline: i64) -> Result<(), Halt> {
        self.pump_with_input(deadline, NO_FD).map(|_| ())
    }

    pub fn pump_with_input(&mut self, deadline: i64, input: RawFd) -> Result<bool, Halt> {
        if self.dispatch()? > 0 {
            return Ok(false);
        }
        self.flush()?;
        let Some(guard) = self.queue.prepare_read() else {
            return Ok(false);
        };
        let wayland = self.connection.as_fd().as_raw_fd();
        let fds = [wayland, self.signals.fd(), input];
        let [has_events, has_signal, has_input] = poll_readable(fds, deadline - now_ns())?;
        if has_events {
            match guard.read() {
                Err(WaylandError::Io(error)) if error.kind() == ErrorKind::WouldBlock => {}
                Err(error) => return Err(Halt::failure("Wayland connection", error)),
                Ok(_) => {}
            }
        }
        self.dispatch()?;
        if has_signal {
            self.signals.consume();
            return Err(Halt::Signal);
        }
        Ok(has_input)
    }

    pub fn wait_until(
        &mut self,
        deadline: i64,
        condition: impl Fn(&Inbox) -> bool,
    ) -> Result<bool, Halt> {
        while !condition(&self.inbox) {
            if now_ns() >= deadline {
                return Ok(false);
            }
            self.pump(deadline)?;
        }
        Ok(true)
    }

    pub fn rest_until(&mut self, deadline: i64) -> Result<(), Halt> {
        self.wait_until(deadline, |_| false).map(|_| ())
    }

    pub fn sync(&mut self, deadline: i64) -> Result<bool, Halt> {
        self.inbox.synced = false;
        self.connection.display().sync(&self.handle(), ());
        self.wait_until(deadline, |inbox| inbox.synced)
    }

    fn dispatch(&mut self) -> Result<usize, Halt> {
        let count = self
            .queue
            .dispatch_pending(&mut self.inbox)
            .map_err(|error| Halt::failure("Wayland events", error))?;
        match self.inbox.failure.take() {
            Some(failure) => Err(Halt::Failure(failure.into())),
            None => Ok(count),
        }
    }
}
