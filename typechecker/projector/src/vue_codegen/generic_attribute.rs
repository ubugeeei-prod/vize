//! Echoes of `<script setup generic="...">` in generated code.
//!
//! The generator maps the setup signature onto the attribute: that copy is
//! the authored list's one owner, for diagnostics and navigation alike. Every
//! other unmapped copy of one of the plan's rendered spellings is an echo.

use std::ops::Range;

use crate::virtual_ts::VizeMapping;
use crate::virtual_ts::generic_parameters::GenericParameters;

/// Generated echoes of one authored parameter list.
pub struct GenericCopies {
    pub attribute: Range<usize>,
    echoes: Vec<Range<usize>>,
}

impl GenericCopies {
    pub fn find(
        code: &str,
        mappings: &[VizeMapping],
        parameters: &GenericParameters,
    ) -> Option<Self> {
        let attribute = parameters.attribute()?;
        let mut covered: Vec<_> = mappings.iter().map(|row| row.gen_range.clone()).collect();
        covered.sort_by_key(|range| range.start);
        // Match complete, already-rendered lists. Quoted commas, nested types,
        // arrows and comments remain opaque here; OXC prepared their ranges.
        // Only a repeated authored constraint can carry an echoed diagnostic.
        // Bare names or unconstrained `unknown`/`any` arguments can occur in
        // unrelated generated helpers and do not establish that ownership.
        let fallback = parameters
            .has_repeated_fallback_constraint()
            .then_some(parameters.fallback.as_str());
        // Spellings usually coincide; an identical spelling finds identical
        // lists, which the nesting pass below drops anyway. Scan each once.
        let mut spellings: Vec<&str> = Vec::with_capacity(5);
        for rendered in parameters
            .declaration_variants()
            .into_iter()
            .chain(fallback)
        {
            if !spellings.contains(&rendered) {
                spellings.push(rendered);
            }
        }
        let mut copies: Vec<_> = spellings
            .into_iter()
            .flat_map(|rendered| exact_lists(code, rendered))
            .filter(|list| !overlaps_mapped(&covered, list.clone()))
            .map(|list| instantiation(code, list.start)..list.end)
            .collect();
        // Outer lists own any matching list nested inside their
        // constraints/defaults.
        copies.sort_by(|left, right| {
            left.start
                .cmp(&right.start)
                .then_with(|| right.end.cmp(&left.end))
        });
        let mut echoes: Vec<Range<usize>> = Vec::new();
        for copy in copies {
            if echoes.last().is_none_or(|last| last.end <= copy.start) {
                echoes.push(copy);
            }
        }
        (!echoes.is_empty()).then_some(Self { attribute, echoes })
    }

    /// Generated ranges whose diagnostics repeat the setup signature's.
    pub fn echoes(&self) -> impl Iterator<Item = &Range<usize>> {
        self.echoes.iter()
    }

    /// Follow a rewrite of the generated text, which can move an echo in parts.
    pub fn relocate(&mut self, runs: impl Fn(&Range<usize>) -> Vec<Range<usize>>) {
        let mut moved: Vec<_> = self.echoes.iter().flat_map(runs).collect();
        moved.sort_unstable_by_key(|run| run.start);
        self.echoes = moved;
    }

    pub fn shift_generated(&mut self, offset: usize) {
        for echo in &mut self.echoes {
            echo.start += offset;
            echo.end += offset;
        }
    }
}

fn exact_lists(code: &str, rendered: &str) -> Vec<Range<usize>> {
    let bracketed = |start: usize| {
        let open = start.checked_sub(1)?;
        let end = start + rendered.len();
        (code.as_bytes().get(open) == Some(&b'<') && code.as_bytes().get(end) == Some(&b'>'))
            .then_some(open..end + 1)
    };
    if rendered.is_empty() {
        // An empty spelling matches every char boundary; only `<>` brackets one.
        return code
            .match_indices(rendered)
            .filter_map(|(start, _)| bracketed(start))
            .collect();
    }
    // memmem reports the same leftmost non-overlapping matches as
    // `str::match_indices`, with a vectorized scan.
    memchr::memmem::find_iter(code.as_bytes(), rendered.as_bytes())
        .filter_map(bracketed)
        .collect()
}

fn overlaps_mapped(covered: &[Range<usize>], list: Range<usize>) -> bool {
    let after = covered.partition_point(|row| row.start < list.end);
    covered
        .get(..after)
        .is_some_and(|rows| rows.iter().any(|row| list.start < row.end))
}

/// Diagnostics on `Name<...>` (arity, `typeof` constraints) belong to the
/// copied list as much as those inside it.
fn instantiation(code: &str, open: usize) -> usize {
    let before = code.get(..open).unwrap_or_default();
    let name = before
        .trim_end_matches(|ch: char| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '$' | '.'));
    name.strip_suffix("typeof ").unwrap_or(name).len()
}
