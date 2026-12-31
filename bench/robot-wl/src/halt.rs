use std::fmt::Display;

#[derive(Debug)]
pub enum Halt {
    Signal,
    Failure(String),
}

impl Halt {
    pub fn failure(what: &str, error: impl Display) -> Self {
        Halt::Failure(format!("{what}: {error}"))
    }

    pub fn system(what: &str) -> Self {
        Halt::failure(what, std::io::Error::last_os_error())
    }
}
