use crate::halt::Halt;
use crate::link::Link;

const CHUNK_BYTES: usize = 4096;

#[derive(Default)]
pub struct Input {
    pending: Vec<u8>,
    ended: bool,
}

impl Input {
    pub fn next_line(&mut self, link: &mut Link) -> Result<Option<String>, Halt> {
        loop {
            if let Some(line) = self.take_line() {
                return Ok(Some(line));
            }
            if self.ended {
                return Ok(None);
            }
            if link.pump_with_input(i64::MAX, libc::STDIN_FILENO)? {
                self.read_chunk()?;
            }
        }
    }

    fn read_chunk(&mut self) -> Result<(), Halt> {
        let mut chunk = [0u8; CHUNK_BYTES];
        let count =
            unsafe { libc::read(libc::STDIN_FILENO, chunk.as_mut_ptr().cast(), CHUNK_BYTES) };
        if count < 0 {
            return Err(Halt::system("stdin"));
        }
        self.pending.extend_from_slice(&chunk[..count as usize]);
        self.ended = count == 0;
        Ok(())
    }

    fn take_line(&mut self) -> Option<String> {
        let length = match self.pending.iter().position(|&byte| byte == b'\n') {
            Some(index) => index + 1,
            None if self.ended && !self.pending.is_empty() => self.pending.len(),
            None => return None,
        };
        let line: Vec<u8> = self.pending.drain(..length).collect();
        Some(String::from_utf8_lossy(&line).trim_end().to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_lines_and_keeps_the_unfinished_one() {
        let mut input = Input {
            pending: b"focus\r\npixel 1,2\ntri".to_vec(),
            ended: false,
        };
        assert_eq!(input.take_line().as_deref(), Some("focus"));
        assert_eq!(input.take_line().as_deref(), Some("pixel 1,2"));
        assert_eq!(input.take_line(), None);
        input.ended = true;
        assert_eq!(input.take_line().as_deref(), Some("tri"));
        assert_eq!(input.take_line(), None);
    }
}
