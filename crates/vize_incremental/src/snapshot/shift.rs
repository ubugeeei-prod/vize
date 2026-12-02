//! Moving an adopted region: every span of its ops and diagnostics shifts by
//! the distance the region moved inside its block. Matches are exhaustive
//! with no `_` arm on purpose — a new op, binding or expression variant must
//! break this file loudly, never be left unshifted.

use vize_l0::Span;
use vize_l0::diag::Diagnostic;

use super::region::RegionLowering;

/// A copy of `lowering` whose spans moved from `from` to `to`, or `None` when
/// a moved span would leave the `u32` offset range.
#[must_use]
pub fn shifted(lowering: &RegionLowering, from: u32, to: u32) -> Option<RegionLowering> {
    let mut moved = lowering.clone();
    vize_l2::dump::shift::try_shift_ops(&mut moved.ops, from, to).ok()?;
    shift_diagnostics(&mut moved.surface, &mut moved.semantic, from, to)?;
    Some(moved)
}

pub(super) fn shifted_semantic(
    lowering: &super::region::SemanticRegionLowering,
    from: u32,
    to: u32,
) -> Option<super::region::SemanticRegionLowering> {
    let page = lowering.page.shifted(from, to)?;
    let mut surface = lowering.surface.clone();
    let mut semantic = lowering.semantic.clone();
    shift_diagnostics(&mut surface, &mut semantic, from, to)?;
    Some(super::region::SemanticRegionLowering {
        page,
        surface,
        semantic,
    })
}

fn shift_diagnostics(
    surface: &mut [Diagnostic],
    semantic: &mut [Diagnostic],
    from: u32,
    to: u32,
) -> Option<()> {
    let delta = i64::from(to) - i64::from(from);
    let mut in_range = true;
    let mut shift = |span: &mut Span| {
        for position in [&mut span.start, &mut span.end] {
            match u32::try_from(i64::from(*position) + delta) {
                Ok(moved) => *position = moved,
                Err(_) => in_range = false,
            }
        }
    };
    for diagnostic in surface.iter_mut().chain(semantic) {
        shift_diagnostic(diagnostic, &mut shift);
    }
    in_range.then_some(())
}

type Shift<'s> = dyn FnMut(&mut Span) + 's;

fn shift_diagnostic(diagnostic: &mut Diagnostic, shift: &mut Shift<'_>) {
    shift(&mut diagnostic.span);
    for part in &mut diagnostic.parts {
        shift(&mut part.span);
    }
}

#[cfg(test)]
mod tests {
    //! The diagnostic original-For mirror moves its region without a head copy.

    use super::shifted;
    use crate::snapshot::region::RegionLowering;
    use vize_l0::{Span, String};
    use vize_l2::dump::{Expr, Interpolation, Op, OriginalFor};

    fn original_region(start: u32) -> RegionLowering {
        RegionLowering {
            ops: vec![Op::OriginalFor(OriginalFor {
                node: 7,
                span: Span::new(start, start + 12),
                ops: vec![Op::OriginalFor(OriginalFor {
                    node: 8,
                    span: Span::new(start + 3, start + 11),
                    ops: vec![Op::Interpolation(Interpolation {
                        raw_html: false,
                        span: Span::new(start + 6, start + 9),
                        expression: Expr::Js {
                            source: String::from("x"),
                            span: Span::new(start + 7, start + 8),
                        },
                    })],
                })],
            })],
            surface: Vec::new(),
            semantic: Vec::new(),
        }
    }

    #[test]
    fn original_regions_shift_once_without_changing_diagnostic_node_numbers() {
        let original = original_region(10);
        assert_eq!(shifted(&original, 10, 20), Some(original_region(20)));
        assert_eq!(shifted(&original, 10, 0), Some(original_region(0)));
        assert_eq!(original, original_region(10));
    }

    #[test]
    fn out_of_range_original_region_spans_refuse_adoption() {
        let original = original_region(10);
        assert_eq!(shifted(&original, 10, u32::MAX - 2), None);
        assert_eq!(shifted(&original, 11, 0), None);
    }

    #[test]
    fn host_replacement_and_descendant_spans_move_together_without_rewriting_source() {
        use vize_l2::dump::{RenderExpr, RenderExprRegion, Text};
        let original = RegionLowering {
            ops: vec![Op::RenderExpr(RenderExpr {
                expression: Expr::Js {
                    source: "f(<A/>)".into(),
                    span: Span::new(10, 17),
                },
                regions: vec![RenderExprRegion {
                    span: Span::new(12, 16),
                    ops: vec![Op::Text(Text {
                        content: "lazy".into(),
                        span: Span::new(12, 16),
                    })],
                }],
                span: Span::new(9, 18),
            })],
            surface: Vec::new(),
            semantic: Vec::new(),
        };
        let moved = shifted(&original, 10, 30).unwrap();
        let Op::RenderExpr(host) = &moved.ops[0] else {
            panic!("host")
        };
        assert_eq!(host.span, Span::new(29, 38));
        assert!(
            matches!(&host.expression, Expr::Js { source, span } if source == "f(<A/>)" && *span == Span::new(30, 37))
        );
        assert_eq!(host.regions[0].span, Span::new(32, 36));
        assert!(
            matches!(&host.regions[0].ops[0], Op::Text(text) if text.span == Span::new(32, 36))
        );
        assert_eq!(shifted(&moved, 30, 10), Some(original.clone()));
        assert_eq!(shifted(&original, 10, u32::MAX), None);
    }
}
