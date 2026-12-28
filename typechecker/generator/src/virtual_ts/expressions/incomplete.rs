//! Keep an unfinished template expression from making the virtual module unparseable.

mod delimiters;
mod handler;
mod retained;
use delimiters::delimiter_imbalance;
pub(crate) use handler::isolate_incomplete_handler;
pub(crate) use retained::align_retained_values;

use oxc_allocator::Allocator;
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::{String, cstr};

pub(crate) enum IsolatedExpression<'a> {
    Borrowed(&'a str),
    Owned {
        text: String,
        mapped_start: usize,
        mapped_len: usize,
    },
}

impl<'a> IsolatedExpression<'a> {
    pub(crate) fn as_str(&self) -> &str {
        match self {
            Self::Borrowed(text) => text,
            Self::Owned { text, .. } => text.as_str(),
        }
    }

    pub(crate) fn mapped_str(&self) -> &str {
        match self {
            Self::Borrowed(text) => text,
            Self::Owned {
                text,
                mapped_start,
                mapped_len,
            } => {
                let end = mapped_start.saturating_add(*mapped_len);
                text.as_str()
                    .get(*mapped_start..end)
                    .unwrap_or(text.as_str())
            }
        }
    }

    pub(crate) fn mapped_bounds(&self) -> (usize, usize) {
        match self {
            Self::Borrowed(text) => (0, text.len()),
            Self::Owned {
                mapped_start,
                mapped_len,
                ..
            } => (*mapped_start, *mapped_len),
        }
    }

    pub(crate) fn is_owned(&self) -> bool {
        matches!(self, Self::Owned { .. })
    }

    /// Whether TypeScript receives an authored syntax error verbatim.
    ///
    /// Callers that add synthetic closing tokens can use this to map recovery
    /// diagnostics without perturbing the mapping table for valid expressions
    /// or editor-only repairs.
    pub(crate) fn has_unrepaired_syntax_error(&self) -> bool {
        match self {
            Self::Borrowed(text) => {
                let trimmed = text.trim();
                !trimmed.is_empty() && !expression_parses(trimmed)
            }
            Self::Owned { .. } => false,
        }
    }
}

pub(crate) fn isolate_incomplete_expression(source: &str) -> IsolatedExpression<'_> {
    let trimmed = source.trim();
    if !needs_expression_repair(trimmed) {
        return IsolatedExpression::Borrowed(source);
    }
    repaired_expression(source)
}

/// True only for the editor expression shapes the standalone emitter repairs.
pub(crate) fn needs_expression_repair(source: &str) -> bool {
    let trimmed = source.trim();
    !trimmed.is_empty() && looks_incomplete(trimmed) && !expression_parses(trimmed)
}

/// [`isolate_incomplete_expression`] for a value written as a statement,
/// where the repair has no expected type to mismatch.
pub(crate) fn isolate_incomplete_statement(source: &str) -> IsolatedExpression<'_> {
    let trimmed = source.trim();
    if trimmed.is_empty() || !looks_incomplete(trimmed) || expression_parses(trimmed) {
        return IsolatedExpression::Borrowed(source);
    }
    repaired_statement(source)
}

/// The repair is typed `any`, so it adds no type error of its own: `run(` read
/// as `run` is not a function in a condition or a string attribute. The
/// compiler error the caller reports is the only diagnostic. The whole repair
/// is grouped before the assertion: in `() => run as any` the assertion would
/// type only the arrow's body.
#[cold]
fn repaired_expression(source: &str) -> IsolatedExpression<'_> {
    let repair = repair_incomplete(source.trim());
    let text = cstr!("(({}) as any)", repair.text);
    let mapped_start = repair.mapped_start + 2;
    retained::note(
        text.as_str(),
        mapped_start,
        repair.mapped_len,
        retained::authored_start(source),
    );
    IsolatedExpression::Owned {
        text,
        mapped_start,
        mapped_len: repair.mapped_len,
    }
}

#[cold]
fn repaired_statement(source: &str) -> IsolatedExpression<'_> {
    let repair = repair_incomplete(source.trim());
    retained::note(
        repair.text.as_str(),
        repair.mapped_start,
        repair.mapped_len,
        retained::authored_start(source),
    );
    IsolatedExpression::Owned {
        text: repair.text,
        mapped_start: repair.mapped_start,
        mapped_len: repair.mapped_len,
    }
}

/// Isolate interactive member/call edits, but leave a dangling operator with
/// its authored diagnostic owner. The latter must reach TypeScript verbatim:
/// repairing `count +` to `count` silently turned a syntax error into a
/// misleading type error (#10188).
pub(crate) fn isolate_diagnostic_expression(source: &str) -> IsolatedExpression<'_> {
    let isolated = isolate_incomplete_expression(source);
    if !isolated.is_owned() {
        return isolated;
    }
    let trimmed = source.trim();
    let preserves_editor_recovery = trimmed.ends_with('.') || delimiter_imbalance(trimmed);
    if preserves_editor_recovery {
        isolated
    } else if ends_with_dangling_operator(trimmed) || has_trailing_keyword_before_closers(trimmed) {
        IsolatedExpression::Borrowed(source)
    } else {
        isolated
    }
}

/// Whether a value written verbatim before a generated terminator is one the
/// repair rejects: it ends in an operator, member dot, keyword or opening
/// delimiter, or its delimiters do not balance (`(ready`, `load(items[0]`). A
/// balanced value that ends in a closing delimiter keeps its native syntax
/// owner.
pub(crate) fn ends_unfinished(source: &str) -> bool {
    let trimmed = source.trim();
    let uncommented = if trimmed.ends_with("*/") {
        vize_semantic::drawer::strip_js_comments(trimmed)
    } else {
        std::borrow::Cow::Borrowed(trimmed)
    };
    let trimmed = uncommented.trim();
    let unfinished_tail = !trimmed.ends_with([')', ']', '}'])
        && (ends_with_dangling_operator(trimmed)
            || has_trailing_keyword_before_closers(trimmed)
            || trimmed.ends_with(['(', '[', '{']));
    (unfinished_tail || delimiter_imbalance(trimmed))
        && isolate_incomplete_expression(trimmed).is_owned()
}

/// A repaired value: `text` retains `mapped_len` authored bytes at
/// `mapped_start`, which are at `authored_start` of the trimmed value.
struct Repair {
    text: String,
    mapped_start: usize,
    mapped_len: usize,
    authored_start: usize,
}

impl Repair {
    fn prefix(text: String, mapped_len: usize) -> Self {
        Self {
            text,
            mapped_start: 0,
            mapped_len,
            authored_start: 0,
        }
    }
}

fn repair_incomplete(trimmed: &str) -> Repair {
    if let Some((open, close, inner, inner_offset)) = outermost_inner(trimmed) {
        let inner_repair = if looks_incomplete(inner.as_str()) && !expression_parses(inner.as_str())
        {
            repair_incomplete(inner.as_str())
        } else {
            let len = inner.len();
            Repair::prefix(inner, len)
        };
        let mut wrapped = String::from("");
        wrapped.push(open);
        wrapped.push_str(inner_repair.text.as_str());
        wrapped.push(close);
        if expression_parses(wrapped.as_str()) {
            // The rebuilt delimiters are authored bytes only when nothing
            // between them was dropped or added.
            if wrapped.as_str() == trimmed {
                let len = wrapped.len();
                return Repair::prefix(wrapped, len);
            }
            return Repair {
                mapped_start: 1 + inner_repair.mapped_start,
                mapped_len: inner_repair.mapped_len,
                authored_start: inner_offset + inner_repair.authored_start,
                text: wrapped,
            };
        }
    }
    if let Some((text, mapped_len)) = member_placeholder(trimmed) {
        return Repair::prefix(text, mapped_len);
    }
    let mut current = String::from(trimmed);
    let limit = trimmed.len();
    for _ in 0..limit {
        let before = current.len();
        if !strip_incomplete_tail(&mut current) || current.len() >= before {
            break;
        }
        let candidate = current.trim();
        if candidate.is_empty() {
            break;
        }
        if expression_parses(candidate) {
            let repaired = String::from(candidate);
            let len = repaired.len();
            return Repair::prefix(repaired, len);
        }
        if candidate.len() != current.len() {
            current = String::from(candidate);
        }
    }
    // Nothing authored survives. `undefined` would be judged an always-falsy
    // condition through the `any` assertion, and a global such as `Object`
    // can be shadowed by a `v-for` alias; an element access names nothing.
    let fallback = String::from("[][0]");
    let len = fallback.len();
    Repair::prefix(fallback, len)
}

fn member_placeholder(trimmed: &str) -> Option<(String, usize)> {
    let bytes = trimmed.as_bytes();
    if bytes.last() != Some(&b'.') {
        return None;
    }
    let prev = bytes.get(bytes.len().saturating_sub(2))?;
    if *prev == b'.' || prev.is_ascii_digit() {
        return None;
    }
    let mut candidate = String::from(trimmed);
    candidate.push_str(" x");
    if !expression_parses(candidate.as_str()) {
        return None;
    }
    Some((candidate, trimmed.len()))
}

/// The delimiters wrapping all of `source`, its trimmed inner text, and the
/// inner text's byte offset in `source`.
fn outermost_inner(source: &str) -> Option<(char, char, String, usize)> {
    let mut chars = source.chars();
    let open = chars.next()?;
    let close = match open {
        '(' => ')',
        '[' => ']',
        '{' => '}',
        _ => return None,
    };
    if !source.ends_with(close) || !wrapper_covers_all(source, open, close) {
        return None;
    }
    let mut inner = String::from("");
    let mut body = source.chars();
    body.next();
    body.next_back();
    for ch in body {
        inner.push(ch);
    }
    let trimmed = inner.trim();
    if trimmed.is_empty() {
        return None;
    }
    let offset = open.len_utf8() + inner.len() - inner.trim_start().len();
    Some((open, close, String::from(trimmed), offset))
}

fn wrapper_covers_all(source: &str, open: char, close: char) -> bool {
    let mut depth = 0i32;
    let mut quote: Option<char> = None;
    let mut escaped = false;
    let last = source.chars().count().saturating_sub(1);
    for (index, ch) in source.chars().enumerate() {
        if let Some(active) = quote {
            if escaped {
                escaped = false;
                continue;
            }
            if ch == '\\' {
                escaped = true;
                continue;
            }
            if ch == active {
                quote = None;
            }
            continue;
        }
        if matches!(ch, '\'' | '"' | '`') {
            quote = Some(ch);
            continue;
        }
        if ch == open {
            depth += 1;
        } else if ch == close {
            depth -= 1;
            if depth == 0 {
                return index == last;
            }
            if depth < 0 {
                return false;
            }
        }
    }
    false
}

fn expression_parses(expr: &str) -> bool {
    let allocator = Allocator::default();
    let wrapped = cstr!("void ({expr});\n");
    let parsed = Parser::new(&allocator, wrapped.as_str(), SourceType::ts()).parse();
    !parsed.panicked && parsed.diagnostics.is_empty()
}

fn looks_incomplete(trimmed: &str) -> bool {
    delimiter_imbalance(trimmed)
        || ends_with_dangling_operator(trimmed)
        || has_trailing_keyword_before_closers(trimmed)
}

fn ends_with_dangling_operator(source: &str) -> bool {
    let mut reversed = source.chars().rev().peekable();
    while let Some(ch) = reversed.next() {
        if ch.is_whitespace() || matches!(ch, ')' | ']' | '}') {
            continue;
        }
        if ch == '.' {
            let previous_is_digit = reversed.peek().is_some_and(|prev| prev.is_ascii_digit());
            if previous_is_digit {
                return false;
            }
            return true;
        }
        return is_dangling_operator(ch);
    }
    false
}

fn is_dangling_operator(ch: char) -> bool {
    matches!(
        ch,
        '?' | '+'
            | '-'
            | '*'
            | '/'
            | '%'
            | '='
            | '!'
            | '<'
            | '>'
            | '&'
            | '|'
            | '^'
            | '~'
            | ':'
            | ','
    )
}

fn has_trailing_keyword_before_closers(source: &str) -> bool {
    has_trailing_keyword(
        source.trim_end_matches(|ch: char| ch.is_whitespace() || matches!(ch, ')' | ']' | '}')),
    )
}

fn has_trailing_keyword(trimmed: &str) -> bool {
    const KEYWORDS: &[&str] = &[
        "instanceof",
        "typeof",
        "await",
        "delete",
        "yield",
        "void",
        "new",
        "in",
        "of",
        "as",
    ];
    // Every keyword ends in one of these bytes.
    if !matches!(
        trimmed.as_bytes().last(),
        Some(b'd' | b'e' | b'f' | b'n' | b's' | b't' | b'w')
    ) {
        return false;
    }
    KEYWORDS.iter().any(|keyword| {
        if !trimmed.ends_with(keyword) {
            return false;
        }
        !trimmed
            .chars()
            .nth_back(keyword.chars().count())
            .is_some_and(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '$')
    })
}

fn strip_incomplete_tail(current: &mut String) -> bool {
    let trimmed = current.trim_end();
    if trimmed.len() != current.len() {
        *current = String::from(trimmed);
    }
    if current.is_empty() {
        return false;
    }
    if let Some(stripped) = current.strip_suffix("?.") {
        *current = String::from(stripped);
        return true;
    }
    let Some(last) = current.chars().next_back() else {
        return false;
    };
    if is_tail_operator(last) {
        current.pop();
        return true;
    }
    if is_identifier_char(last) {
        while current.chars().next_back().is_some_and(is_identifier_char) {
            current.pop();
        }
        return true;
    }
    current.pop();
    true
}

fn is_tail_operator(ch: char) -> bool {
    matches!(
        ch,
        '.' | '?'
            | '+'
            | '-'
            | '*'
            | '/'
            | '%'
            | '='
            | '!'
            | '<'
            | '>'
            | '&'
            | '|'
            | '^'
            | '~'
            | ':'
            | ','
            | '('
            | '['
            | '{'
    )
}

fn is_identifier_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '_' || ch == '$'
}

#[cfg(test)]
mod mapping_tests;
#[cfg(test)]
mod tests;
