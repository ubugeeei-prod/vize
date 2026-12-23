//! JavaScript spelling of the module generated for a JavaScript SFC.
//!
//! TypeScript reads JSDoc types, `checkJs` and `@ts-check` only in a JavaScript
//! file, and there it rejects TypeScript syntax before it checks any type. The
//! generator writes TypeScript, so this pass moves each type it wrote into a
//! JSDoc comment. Authored text is never edited: TypeScript syntax in it is
//! the author's error, and TypeScript reports it.

use std::ops::Range;

use oxc_allocator::Allocator;
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::String as CompactString;

use super::tsx_syntax::{
    Coordinates,
    rewrite::{Part, Rewrite, Splice},
};
use crate::virtual_ts::VizeMapping;

mod collect;
use collect::{Collector, PrivateTypes};

/// Rewrite `code` as JavaScript, with the per-prop value helper that a
/// TypeScript module gets when it is published. `false` leaves it as TypeScript
/// when the script does not parse or a construct has no JSDoc form.
pub(super) fn rewrite(
    code: &mut CompactString,
    source: &str,
    opts_into_checking: bool,
    declaration_key: Option<u32>,
    coordinates: Coordinates<'_>,
) -> bool {
    // One syntax error stops the check of the whole program.
    let parses = |code: &str| {
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, code, SourceType::tsx()).parse();
        parsed.diagnostics.is_empty()
    };
    let valid = cfg!(debug_assertions) && parses(code);
    let end = code.len();
    if let Some(collector) = coordinates.diagnostic_ownership
        && let Some(helper) = collector.borrow().attr_value_helper()
    {
        code.push_str(helper);
    }
    let authored = authored_ranges(code, source, coordinates.mappings);
    let private = if declaration_key.is_some() {
        PrivateTypes::Exported
    } else {
        PrivateTypes::Scoped
    };
    let Some(mut rewrite) = build(code, authored.clone(), opts_into_checking, private) else {
        code.truncate(end);
        return false;
    };
    if let Some(key) = declaration_key
        && let Some(renamed) = export_private_types(code, authored, key)
    {
        renamed.apply(
            code,
            Coordinates {
                mappings: &mut *coordinates.mappings,
                mapping_meta: &mut *coordinates.mapping_meta,
                semantic_links: &mut *coordinates.semantic_links,
                prop_default_key_links: &mut *coordinates.prop_default_key_links,
                diagnostic_ownership: coordinates.diagnostic_ownership,
            },
        );
        let authored = authored_ranges(code, source, coordinates.mappings);
        // A longer name changes nothing that the first build accepted.
        let Some(again) = build(code, authored, opts_into_checking, private) else {
            return false;
        };
        rewrite = again;
    }
    rewrite.apply(code, coordinates);
    debug_assert!(!valid || parses(code), "{code}");
    true
}

fn export_private_types(code: &str, authored: Vec<Range<usize>>, key: u32) -> Option<Rewrite> {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, code, SourceType::tsx()).parse();
    let splices = collect::export_private_types(code, authored, &parsed.program, key);
    Rewrite::from_splices(code, splices, &[])
}

/// The JavaScript spelling of generated text that maps to no authored byte.
pub(in crate::batch::virtual_project) fn generated_text(code: &str) -> Option<CompactString> {
    build(code, Vec::new(), false, PrivateTypes::Scoped).map(Rewrite::into_text)
}

fn build(
    code: &str,
    authored: Vec<Range<usize>>,
    opts_into_checking: bool,
    private: PrivateTypes,
) -> Option<Rewrite> {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, code, SourceType::tsx()).parse();
    if parsed.panicked {
        return None;
    }
    let mut splices = Vec::new();
    if opts_into_checking {
        splices.push(Splice {
            old: 0..0,
            parts: vec![Part::Text("// @ts-check\n".into())],
        });
    }
    let comments = parsed
        .program
        .comments
        .iter()
        .map(|comment| comment.span.start as usize..comment.span.end as usize)
        .collect();
    let (edits, comments) =
        Collector::new(code, authored, comments).collect(&parsed.program, private)?;
    splices.extend(edits);
    Rewrite::from_splices(code, splices, &comments)
}

/// Generated runs that repeat authored bytes, sorted and joined.
fn authored_ranges(code: &str, source: &str, mappings: &[VizeMapping]) -> Vec<Range<usize>> {
    let copied = |generated: &Range<usize>, authored: &Range<usize>| {
        !generated.is_empty() && code.get(generated.clone()) == source.get(authored.clone())
    };
    let mut ranges = Vec::new();
    for row in mappings {
        if copied(&row.gen_range, &row.src_range) {
            ranges.push(row.gen_range.clone());
        } else {
            ranges.extend(
                row.sub_spans
                    .iter()
                    .filter(|span| copied(&span.gen_range, &span.src_range))
                    .map(|span| span.gen_range.clone()),
            );
        }
    }
    ranges.sort_unstable_by_key(|range| (range.start, range.end));
    let mut joined: Vec<Range<usize>> = Vec::with_capacity(ranges.len());
    for range in ranges {
        match joined.last_mut() {
            Some(last) if range.start <= last.end => last.end = last.end.max(range.end),
            _ => joined.push(range),
        }
    }
    joined
}

#[cfg(test)]
#[expect(clippy::string_slice, reason = "tests assert by panicking")]
mod tests;
