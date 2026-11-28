//! Map ordered authored targets without rescanning every span per directive.

use std::ops::Range;

use super::{ContentMapperSpan, echo_owns_mapping, mapped_virtual_ranges};
use crate::template_diagnostic_directives::{DirectivePolicy, TemplateDiagnosticDirective};
use crate::virtual_ts::diagnostic_ownership::DiagnosticEcho;

pub(super) trait DirectiveTargets {
    fn targets(&self) -> &[Range<usize>];
    fn expects_error(&self) -> bool;
}

impl DirectiveTargets for TemplateDiagnosticDirective {
    fn targets(&self) -> &[Range<usize>] {
        &self.targets
    }

    fn expects_error(&self) -> bool {
        self.policy == DirectivePolicy::Expect
    }
}

pub(super) fn mapped_ranges<D: DirectiveTargets>(
    spans: &[ContentMapperSpan],
    directives: &[D],
    echoes: &[DiagnosticEcho],
) -> Vec<Vec<Range<usize>>> {
    try_ordered_ranges(spans, directives, echoes).unwrap_or_else(|| {
        directives
            .iter()
            .map(|directive| {
                mapped_virtual_ranges(
                    spans,
                    directive.targets(),
                    if directive.expects_error() {
                        echoes
                    } else {
                        &[]
                    },
                )
            })
            .collect()
    })
}

/// Rust's slice binary search makes at most ceil(log2(len)) + 1 comparisons.
fn partition_comparison_bound(len: usize) -> usize {
    if len == 0 {
        0
    } else {
        (len - 1).bit_width() as usize + 1
    }
}

fn worth_checking_order(spans: usize, directives: usize) -> bool {
    if directives <= 1 {
        return false;
    }
    let Some(original) = spans.checked_mul(directives) else {
        return false;
    };
    // Score the fixed route work: target visit/shape/range/order (four per
    // directive); span validation visit/length/two bounds/order (five per row);
    // mapping visit/length/two ends/first target/termination (six per row);
    // and target presence/end per partition predicate. Additional candidate,
    // echo and union work depends on overlap. This is an admission score in
    // source-work units, not a total operation or wall-time bound.
    directives
        .checked_mul(4)
        .and_then(|validation| {
            spans
                .checked_mul(partition_comparison_bound(directives) * 2 + 11)
                .and_then(|queries| validation.checked_add(queries))
        })
        .is_some_and(|indexed| indexed < original)
}

fn try_ordered_ranges<D: DirectiveTargets>(
    spans: &[ContentMapperSpan],
    directives: &[D],
    echoes: &[DiagnosticEcho],
) -> Option<Vec<Vec<Range<usize>>>> {
    if !worth_checking_order(spans.len(), directives.len()) {
        return None;
    }
    // Borrow the checked order: no span copy, sort, or separate index. Empty
    // targets stay distinct, so strict point/touching semantics are retained.
    let mut previous_end = 0;
    for directive in directives {
        let [target] = directive.targets() else {
            return None;
        };
        if target.start > target.end || previous_end > target.start {
            return None;
        }
        previous_end = target.end;
    }

    // Refuse unsupported rows before allocating any output. This extra
    // borrowed pass keeps late disorder/overflow fallback allocation-free.
    let mut previous_generated = 0;
    for ContentMapperSpan([generated, length, original, original_length, _, _]) in spans {
        if *length == 0 {
            continue;
        }
        generated.checked_add(*length)?;
        original.checked_add(*original_length)?;
        if previous_generated > *generated {
            return None;
        }
        previous_generated = *generated;
    }

    let mut mapped: Vec<Vec<Range<usize>>> = vec![Vec::new(); directives.len()];
    for span @ ContentMapperSpan([generated, length, original, original_length, _, _]) in spans {
        if *length == 0 {
            continue;
        }
        // Both ends were checked above on these same immutable rows.
        let end = generated + length;
        let source_end = original + original_length;

        let first = directives.partition_point(|directive| {
            directive
                .targets()
                .first()
                .is_some_and(|target| target.end <= *original)
        });
        let mut owned_echo = None;
        for (directive, ranges) in directives
            .iter()
            .skip(first)
            .zip(mapped.iter_mut().skip(first))
        {
            let [target] = directive.targets() else {
                return None;
            };
            if target.start >= source_end {
                break;
            }
            if directive.expects_error()
                && *owned_echo.get_or_insert_with(|| mapping_is_owned_echo(span, echoes))
            {
                continue;
            }
            if let Some(last) = ranges.last_mut()
                && *generated <= last.end
            {
                last.end = last.end.max(end);
            } else {
                ranges.push(*generated..end);
            }
        }
    }
    Some(mapped)
}

fn mapping_is_owned_echo(span: &ContentMapperSpan, excluded: &[DiagnosticEcho]) -> bool {
    let [generated, length, ..] = span.0;
    let first = excluded.partition_point(|echo| echo.generated.end < generated);
    excluded
        .iter()
        .skip(first)
        .take_while(|echo| echo.generated.start <= generated + length)
        .any(|echo| echo_owns_mapping(span, echo))
}

#[cfg(test)]
mod tests;
