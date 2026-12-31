use std::io::{self, BufRead};
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::thread::Builder;
use std::time::Duration;

#[derive(Debug, PartialEq)]
pub struct Arrival {
    pub text: String,
    pub at: i64,
}

#[derive(Debug, PartialEq)]
pub enum Wait {
    Line(Arrival),
    TimedOut,
    Closed,
}

pub struct Lines {
    receiver: Receiver<Result<Arrival, String>>,
}

impl Lines {
    pub fn read(
        mut source: impl BufRead + Send + 'static,
        prepare: impl FnOnce() + Send + 'static,
        now: fn() -> i64,
    ) -> io::Result<Self> {
        let (sender, receiver) = channel();
        Builder::new().name("stdin".into()).spawn(move || {
            prepare();
            loop {
                let mut bytes = Vec::new();
                let read = source.read_until(b'\n', &mut bytes);
                let at = now();
                let message = match read {
                    Ok(0) => return,
                    Ok(_) => Ok(Arrival {
                        text: String::from_utf8_lossy(&bytes).trim_end().to_string(),
                        at,
                    }),
                    Err(error) => Err(format!("stdin: {error}")),
                };
                let failed = message.is_err();
                if sender.send(message).is_err() || failed {
                    return;
                }
            }
        })?;
        Ok(Lines { receiver })
    }

    pub fn next(&self) -> Result<Option<Arrival>, String> {
        self.receiver.recv().ok().transpose()
    }

    pub fn next_within(&self, timeout: Duration) -> Result<Wait, String> {
        match self.receiver.recv_timeout(timeout) {
            Ok(arrival) => arrival.map(Wait::Line),
            Err(RecvTimeoutError::Timeout) => Ok(Wait::TimedOut),
            Err(RecvTimeoutError::Disconnected) => Ok(Wait::Closed),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn lines(text: &'static str) -> Lines {
        Lines::read(Cursor::new(text), || {}, || 7).unwrap()
    }

    fn arrival(text: &str) -> Arrival {
        Arrival {
            text: text.into(),
            at: 7,
        }
    }

    #[test]
    fn splits_lines_and_keeps_the_unfinished_last_one() {
        let lines = lines("focus\r\npixel 1,2\ngo");
        assert_eq!(lines.next(), Ok(Some(arrival("focus"))));
        assert_eq!(lines.next(), Ok(Some(arrival("pixel 1,2"))));
        assert_eq!(lines.next(), Ok(Some(arrival("go"))));
        assert_eq!(lines.next(), Ok(None));
    }

    #[test]
    fn a_wait_tells_a_line_from_a_closed_input() {
        let lines = lines("go\n");
        let patience = Duration::from_secs(5);
        assert_eq!(lines.next_within(patience), Ok(Wait::Line(arrival("go"))));
        assert_eq!(lines.next_within(patience), Ok(Wait::Closed));
    }

    #[test]
    fn a_wait_ends_without_a_line() {
        let (sender, receiver) = channel();
        let lines = Lines { receiver };
        assert_eq!(
            lines.next_within(Duration::from_millis(1)),
            Ok(Wait::TimedOut)
        );
        drop(sender);
    }
}
