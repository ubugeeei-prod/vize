//! Keep semantic context while a member name or call is being edited.

use std::ops::Range;

use oxc_allocator::Allocator;
use oxc_parser::{Parser, ParserReturn};
use oxc_span::SourceType;
use vize_carton::String;

mod declaration;
use declaration::starts_declaration;

/// Parse facts for analysis without discarding an entire script at `value.` or
/// `value?.`. Diagnostics and emitted code must still use the authored source.
///
/// Valid programs take the ordinary parser path. An unfinished call followed
/// by a declaration can produce a non-fatal partial AST, so its opening
/// parenthesis is blanked before analysis. On a fatal error, only a member or
/// call operator at the parser diagnostic is blanked in an arena-owned view.
/// Every existing byte offset is preserved; comments, strings, numeric literals
/// and valid optional chains are untouched. A bounded retry also handles
/// independent holes in nested expressions.
pub fn parse_program_for_analysis<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    source_type: SourceType,
) -> ParserReturn<'a> {
    let original = parse_original_for_analysis(allocator, source, source_type);
    match repair(allocator, source, &original) {
        Some(mut repaired) => {
            repaired.diagnostics = original.diagnostics;
            repaired
        }
        None => original,
    }
}

/// The authored parse that [`recover_program_for_analysis`] may repair.
pub fn parse_original_for_analysis<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    source_type: SourceType,
) -> ParserReturn<'a> {
    vize_carton::micro_count!("croquis.oxc.original.bytes", source.len());
    vize_carton::micro_span!(
        "croquis.oxc.original",
        Parser::new(allocator, source, source_type).parse()
    )
}

/// The repaired parse [`parse_program_for_analysis`] would analyze in place
/// of a failed `original` of `source`, or `None` when `original` stands.
pub fn recover_program_for_analysis<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    original: &ParserReturn<'_>,
) -> Option<ParserReturn<'a>> {
    repair(allocator, source, original).map(|mut repaired| {
        repaired.diagnostics.clone_from(&original.diagnostics);
        repaired
    })
}

/// Read [`parse_program_for_analysis`] of `source`, taking the authored parse
/// from [`super::with_shared_parse`] so every reader of one script shares it.
/// A repaired parse stays private to this read.
pub fn with_shared_program_for_analysis<R>(
    parses: Option<&super::ScriptParses<'_>>,
    source: &str,
    source_type: SourceType,
    read: impl for<'a> FnOnce(&ParserReturn<'a>) -> R,
) -> R {
    super::with_shared_parse(parses, source, source_type, |original| {
        let allocator = Allocator::default();
        match recover_program_for_analysis(&allocator, source, original) {
            Some(repaired) => read(&repaired),
            None => read(original),
        }
    })
}

/// A repaired parse of `source` whose diagnostics the caller replaces with
/// the authored ones.
fn repair<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    original: &ParserReturn<'_>,
) -> Option<ParserReturn<'a>> {
    if !original.fatal_error && original.diagnostics.is_empty() {
        return None;
    }
    let source_type = original.program.source_type;

    let (range, replacement, attempts) = if original.fatal_error {
        // The old first retry parsed these identical bytes only to recover the
        // same operator diagnostic. Reuse it, keeping the other three attempts.
        let range = missing_member_operator(original, source)
            .or_else(|| incomplete_call_operator(original, source))
            .or_else(|| incomplete_call_before_declaration(source))?;
        let replacement = if range.len() == 2 { "  " } else { " " };
        (range, replacement, 3)
    } else {
        let range = incomplete_call_operator(original, source)
            .or_else(|| incomplete_call_before_declaration(source))?;
        (range, " ", 4)
    };
    let mut analysis = String::from(source);
    analysis.replace_range(range, replacement);
    for _ in 0..attempts {
        let view = allocator.alloc_str(&analysis);
        vize_carton::micro_count!("croquis.oxc.recovery.bytes", view.len());
        let mut parsed = vize_carton::micro_span!(
            "croquis.oxc.recovery",
            Parser::new(allocator, view, source_type).parse()
        );
        if !parsed.fatal_error {
            // The recovered AST only borrows the repaired view to establish
            // structure. Its spans are byte-for-byte compatible with the
            // authored source, so every later source slice must use the
            // authored bytes and keep the incomplete operator visible to the
            // native TypeScript diagnostic owner.
            parsed.program.source_text = source;
            return Some(parsed);
        }
        let Some(range) = missing_member_operator(&parsed, view)
            .or_else(|| incomplete_call_operator(&parsed, view))
            .or_else(|| incomplete_call_before_declaration(view))
        else {
            break;
        };
        analysis.replace_range(range.clone(), if range.len() == 2 { "  " } else { " " });
    }
    None
}

/// A fatal parse can report only the unmatched call's eventual closing point,
/// so no diagnostic label necessarily remains beside the authored `(`. The
/// line boundary is still deterministic: a declaration cannot continue an
/// unfinished call whose preceding line ends at its opening parenthesis.
fn incomplete_call_before_declaration(source: &str) -> Option<Range<usize>> {
    source.char_indices().find_map(|(line_break, character)| {
        if !matches!(character, '\n' | '\r' | '\u{2028}' | '\u{2029}') {
            return None;
        }
        let end = source.get(..line_break)?.trim_end().len();
        let before = source.get(..end)?.strip_suffix('(')?.trim_end();
        if before.is_empty()
            || !before.chars().next_back().is_some_and(|character| {
                character.is_alphanumeric() || matches!(character, '_' | '$' | ')' | ']')
            })
        {
            return None;
        }
        let next = source.get(line_break..)?.trim_start();
        starts_declaration(next).then_some(end - 1..end)
    })
}

/// TypeScript ends an unfinished call at a line break when the following line
/// starts a declaration. Blank only the unmatched opening parenthesis in the
/// analysis view so imports and later bindings remain available to projection;
/// emitted code and diagnostics continue to use the authored `(`.
fn incomplete_call_operator(parsed: &ParserReturn<'_>, source: &str) -> Option<Range<usize>> {
    parsed.diagnostics.iter().rev().find_map(|error| {
        let label = error
            .labels
            .iter()
            .find(|label| label.primary())
            .or_else(|| error.labels.first())?;
        let position = (label.offset() as usize).min(source.len());
        let line_break = source
            .get(..position)?
            .char_indices()
            .rev()
            .find(|(_, character)| matches!(character, '\n' | '\r' | '\u{2028}' | '\u{2029}'))
            .map(|(offset, _)| offset)?;
        let end = member_trivia_start(parsed, source, line_break)?;
        let before = source.get(..end)?.strip_suffix('(')?.trim_end();
        if before.is_empty()
            || !before.chars().next_back().is_some_and(|character| {
                character.is_alphanumeric() || matches!(character, '_' | '$' | ')' | ']')
            })
        {
            return None;
        }
        let next = source.get(line_break..)?.trim_start();
        starts_declaration(next).then_some(end - 1..end)
    })
}

fn missing_member_operator(parsed: &ParserReturn<'_>, source: &str) -> Option<Range<usize>> {
    let error = parsed.diagnostics.last()?;
    let label = error
        .labels
        .iter()
        .find(|label| label.primary())
        .or_else(|| error.labels.first())?;
    let position = label.offset() as usize;
    // OXC points its optional-chain missing-identifier diagnostic at `?.`
    // itself, while the ordinary dot diagnostic points at the next token.
    if label.len() == 2 && source.get(position..position + 2) == Some("?.") {
        return Some(position..position + 2);
    }
    let mut end = member_trivia_start(parsed, source, position.min(source.len()))?;
    // The unexpected token must delimit the unfinished member name. A line
    // break also does so when the next statement has already been typed:
    // TypeScript ends `value.` there for recovery and reports TS1003 at the
    // dot, while OXC can point its fatal diagnostic inside `const` / `function`.
    let followed_by_line_break = if source.get(..end)?.ends_with('.') {
        false
    } else {
        let line_break = source
            .get(..position)?
            .char_indices()
            .rev()
            .find(|(_, character)| matches!(character, '\n' | '\r' | '\u{2028}' | '\u{2029}'))
            .map(|(offset, _)| offset)?;
        end = member_trivia_start(parsed, source, line_break)?;
        true
    };
    if source
        .as_bytes()
        .get(position)
        .is_some_and(|byte| !matches!(byte, b';' | b',' | b'(' | b')' | b']' | b'}'))
        && !followed_by_line_break
    {
        return None;
    }
    let before = source.get(..end)?.strip_suffix('.')?;
    let start = before.strip_suffix('?').map_or(before.len(), str::len);
    // A spread token or an absent receiver is not a missing member name.
    let receiver = source.get(..start).unwrap_or_default().trim_end();
    if receiver.is_empty() || receiver.ends_with('.') {
        return None;
    }
    Some(start..end)
}

fn member_trivia_start(parsed: &ParserReturn<'_>, source: &str, mut end: usize) -> Option<usize> {
    loop {
        end = source.get(..end)?.trim_end().len();
        // OXC retains lexed comments even after a fatal parse error. A comment
        // after the dot is trivia; content inside it is never a repair target.
        if let Some(comment) = parsed
            .program
            .comments
            .iter()
            .find(|comment| comment.span.end as usize == end)
        {
            end = comment.span.start as usize;
        } else {
            return Some(end);
        }
    }
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod retry_parity_tests;
