//! Preserve complete literals and comments without treating their punctuation as type syntax.
use std::{iter::Peekable, str::Chars};
use vize_carton::String;
use vize_shared_lib::SmallVec;

#[derive(Clone, Copy)]
enum Mode {
    Quoted(char),
    Interpolation(usize),
}

pub(super) fn append_literal(chars: &mut Peekable<Chars<'_>>, out: &mut String, quote: char) {
    out.push(quote);
    // Ordinary string literal types need no mode stack.
    if quote != '`' {
        while let Some(ch) = chars.next() {
            out.push(ch);
            if ch == '\\' {
                if let Some(escaped) = chars.next() {
                    out.push(escaped);
                }
            } else if ch == quote {
                break;
            }
        }
        return;
    }

    // An interpolation can itself contain template literals. Keep the stack
    // iterative so deeply nested authored types cannot overflow the Rust stack.
    let mut modes: SmallVec<[Mode; 4]> = SmallVec::new();
    modes.push(Mode::Quoted('`'));
    while let Some(ch) = chars.next() {
        out.push(ch);
        match modes.last_mut() {
            Some(Mode::Quoted(quote)) => {
                let quote = *quote;
                if ch == '\\' {
                    if let Some(escaped) = chars.next() {
                        out.push(escaped);
                    }
                } else if ch == quote {
                    modes.pop();
                } else if quote == '`' && ch == '$' && chars.peek() == Some(&'{') {
                    chars.next();
                    out.push('{');
                    modes.push(Mode::Interpolation(0));
                }
            }
            Some(Mode::Interpolation(depth)) => match ch {
                '{' => *depth += 1,
                '}' if *depth == 0 => {
                    modes.pop();
                }
                '}' => *depth -= 1,
                '\'' | '"' | '`' => modes.push(Mode::Quoted(ch)),
                '/' if matches!(chars.peek(), Some('/' | '*')) => append_comment_tail(chars, out),
                _ => {}
            },
            None => break,
        }
        if modes.is_empty() {
            break;
        }
    }
}

/// The caller already appended `/` and checked the following comment marker.
pub(super) fn append_comment_tail(chars: &mut Peekable<Chars<'_>>, out: &mut String) {
    let block = chars.next() == Some('*');
    out.push(if block { '*' } else { '/' });
    while let Some(ch) = chars.next() {
        out.push(ch);
        if block && ch == '*' && chars.peek() == Some(&'/') {
            out.push('/');
            chars.next();
            break;
        }
        if !block && matches!(ch, '\n' | '\r' | '\u{2028}' | '\u{2029}') {
            break;
        }
    }
}

/// Vue checks the leading comments of each individual heritage element.
/// A marker inside a type argument or after the base has no effect.
pub(super) fn ignored_interface_base(mut base: &str) -> bool {
    loop {
        let (comment, rest) = if let Some(block) = base.strip_prefix("/*") {
            let Some(parts) = block.split_once("*/") else {
                return false;
            };
            parts
        } else if let Some(line) = base.strip_prefix("//") {
            line.split_once(['\r', '\n', '\u{2028}', '\u{2029}'])
                .unwrap_or((line, ""))
        } else {
            return false;
        };
        if comment.contains("@vue-ignore") {
            return true;
        }
        base = rest.trim_start();
    }
}
