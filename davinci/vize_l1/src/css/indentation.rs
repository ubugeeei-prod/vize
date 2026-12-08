//! Plain CSS line ownership for embedding a formatted body.
//!
//! Line-leading spaces inside a token can change a string, an escaped
//! identifier or a URL. Comments and whitespace may still be re-indented.

use cssparser::{Parser, ParserInput, Token};

/// One authored CSS line, excluding its line terminator.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CssIndentLine<'a> {
    text: &'a str,
    token_continuation: bool,
}

impl<'a> CssIndentLine<'a> {
    /// The complete line, including its authored indentation.
    #[must_use]
    pub const fn text(self) -> &'a str {
        self.text
    }

    /// Whether this line begins inside a non-whitespace, non-comment token.
    #[must_use]
    pub const fn is_token_continuation(self) -> bool {
        self.token_continuation
    }
}

/// Streams plain CSS lines with ownership from the pinned CSS tokenizer.
///
/// This keeps a single token cache and no syntax tree or vector of spans.
pub struct CssIndentLines<'a> {
    source: &'a str,
    input: ParserInput<'a>,
    line_start: usize,
    token_start: usize,
    token_end: usize,
    token_is_data: bool,
}

impl<'a> CssIndentLines<'a> {
    /// Read line ownership from a complete plain CSS body.
    #[must_use]
    pub fn new(source: &'a str) -> Self {
        Self {
            source,
            input: ParserInput::new(source),
            line_start: 0,
            token_start: 0,
            token_end: 0,
            token_is_data: false,
        }
    }

    fn token_continues_at(&mut self, offset: usize) -> bool {
        while self.token_end <= offset {
            // ParserInput owns the tokenizer cursor. A fresh wrapper reads
            // one token without Parser's automatic nested-block skipping,
            // so strings inside functions, brackets and rules stay visible.
            let mut parser = Parser::new(&mut self.input);
            let start = parser.position().byte_index();
            let data = match parser.next_including_whitespace_and_comments() {
                Ok(Token::WhiteSpace(_) | Token::Comment(_)) => false,
                Ok(_) => true,
                Err(_) => return false,
            };
            let end = parser.position().byte_index();
            if end <= start {
                return false;
            }
            self.token_start = start;
            self.token_end = end;
            self.token_is_data = data;
        }
        self.token_is_data && self.token_start < offset
    }
}

impl<'a> Iterator for CssIndentLines<'a> {
    type Item = CssIndentLine<'a>;

    fn next(&mut self) -> Option<Self::Item> {
        if self.line_start >= self.source.len() {
            return None;
        }
        let start = self.line_start;
        let rest = self.source.get(start..)?;
        let length = memchr::memchr2(b'\r', b'\n', rest.as_bytes()).unwrap_or(rest.len());
        let end = start + length;
        let bytes = self.source.as_bytes();
        let terminator = match bytes.get(end) {
            Some(b'\r') if bytes.get(end + 1) == Some(&b'\n') => 2,
            Some(b'\r' | b'\n') => 1,
            _ => 0,
        };
        let token_continuation = self.token_continues_at(start);
        self.line_start = end + terminator;
        Some(CssIndentLine {
            text: self.source.get(start..end)?,
            token_continuation,
        })
    }
}

#[cfg(test)]
mod tests;
