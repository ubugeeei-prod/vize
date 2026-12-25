//! TSRX-only expression spacing: replace nested markup with an opaque token view.

use super::{META, NoMultiSpaces};
use vize_ir_l1::markup::tsrx::Region;
use vize_linter_rule::{
    context::LintContext,
    ir::ByteRange,
    markup::{MarkupContext, MarkupElement, MarkupRule, MarkupTraversal},
    rule::TsrxSpacing,
};
use vize_shared_lib::SmallVec;

pub struct TsrxNoMultiSpaces<'a> {
    rule: NoMultiSpaces,
    regions: &'a [Region<'a>],
}

impl<'a> TsrxNoMultiSpaces<'a> {
    pub fn new(spacing: TsrxSpacing, regions: &'a [Region<'a>]) -> Self {
        let rule = NoMultiSpaces {
            ignore_properties: spacing.ignore_properties,
        };
        Self { rule, regions }
    }

    fn expression(&self, ctx: &mut LintContext<'_>, start: usize, expression: &[u8]) {
        let first = self
            .regions
            .partition_point(|region| (region.span.start as usize) < start);
        let mut masked: Option<SmallVec<[u8; 128]>> = None;
        for region in self.regions.get(first..).unwrap_or_default() {
            let from = region.span.start as usize - start;
            let to = region.span.end as usize - start;
            if from >= expression.len() {
                break;
            }
            if from < to && to <= expression.len() {
                let bytes = masked.get_or_insert_with(|| SmallVec::from_slice(expression));
                if let Some(markup) = bytes.get_mut(from..to) {
                    // Not a quote, comment or whitespace. Keep one view byte per
                    // authored byte so the ordinary scanner reports original spans.
                    markup.fill(b'_');
                }
            }
        }
        self.rule
            .check_expression(ctx, start, masked.as_deref().unwrap_or(expression));
    }
}

impl MarkupRule for TsrxNoMultiSpaces<'_> {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::ElementsAndInterpolations
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        let ctx = ctx.lint();
        // Keep real tag spacing; scan the binding values using the TSRX view.
        NoMultiSpaces {
            ignore_properties: true,
        }
        .check_element(ctx, element, true);
        if self.rule.ignore_properties {
            return;
        }
        element.walk_bindings(&mut |binding| {
            let Some(expression) = binding.expression() else {
                return;
            };
            let range = binding.range();
            let Some(authored) = ctx.source.get(range.start as usize..range.end as usize) else {
                return;
            };
            if let Some(relative) = authored.find(expression) {
                self.expression(ctx, range.start as usize + relative, expression.as_bytes());
            }
        });
    }

    fn enter_interpolation(&self, ctx: &mut MarkupContext<'_, '_>, range: ByteRange) {
        let ctx = ctx.lint();
        if let Some(expression) = ctx.source.get(range.start as usize..range.end as usize) {
            self.expression(ctx, range.start as usize, expression.as_bytes());
        }
    }
}
