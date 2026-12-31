use crate::halt::Halt;
use std::fmt::{Display, Write as _};
use std::io::Write as _;

pub struct Line {
    text: String,
}

impl Line {
    pub fn new(id: &str, status: &str) -> Self {
        Line {
            text: format!("{{\"id\":{}", quoted(id)),
        }
        .text("status", status)
    }

    pub fn text(self, key: &str, value: &str) -> Self {
        self.value(key, quoted(value))
    }

    pub fn value(mut self, key: &str, value: impl Display) -> Self {
        let _ = write!(self.text, ",\"{key}\":{value}");
        self
    }

    pub fn optional(self, key: &str, value: Option<impl Display>) -> Self {
        match value {
            Some(value) => self.value(key, value),
            None => self.value(key, "null"),
        }
    }

    pub fn list<T: Display>(self, key: &str, items: impl IntoIterator<Item = T>) -> Self {
        self.value(key, array(items))
    }

    pub fn numbers<const N: usize>(self, key: &str, numbers: Option<[i64; N]>) -> Self {
        self.optional(key, numbers.map(array))
    }

    pub fn print(mut self) -> Result<(), Halt> {
        self.text.push_str("}\n");
        let mut output = std::io::stdout().lock();
        output
            .write_all(self.text.as_bytes())
            .and_then(|()| output.flush())
            .map_err(|error| Halt::failure("stdout", error))
    }
}

pub fn print_error(id: &str, message: &str) -> Result<(), Halt> {
    Line::new(id, "error").text("message", message).print()
}

pub fn array<T: Display>(items: impl IntoIterator<Item = T>) -> String {
    let items: Vec<String> = items.into_iter().map(|item| item.to_string()).collect();
    format!("[{}]", items.join(","))
}

pub fn quoted(text: &str) -> String {
    let mut result = String::with_capacity(text.len() + 2);
    result.push('"');
    for character in text.chars() {
        match character {
            '"' | '\\' => result.extend(['\\', character]),
            control if control < ' ' => {
                let _ = write!(result, "\\u{:04x}", u32::from(control));
            }
            other => result.push(other),
        }
    }
    result.push('"');
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_one_object() {
        let line = Line::new("a\"b", "ok")
            .value("n", 3)
            .optional("missing", None::<i64>)
            .numbers("three", Some([1, 2, 3]))
            .numbers::<3>("none", None)
            .list("names", ["x", "y"].map(quoted));
        assert_eq!(
            line.text,
            r#"{"id":"a\"b","status":"ok","n":3,"missing":null,"three":[1,2,3],"none":null,"names":["x","y"]"#
        );
    }

    #[test]
    fn escapes_control_characters() {
        assert_eq!(quoted("a\tb\\"), r#""a\u0009b\\""#);
    }
}
