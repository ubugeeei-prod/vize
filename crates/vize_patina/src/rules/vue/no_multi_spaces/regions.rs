//! Source-ordered spans of markup nested inside a TSRX expression.

use super::NoMultiSpaces;
use crate::context::LintContext;
use core::{iter::Peekable, slice::Iter};
use vize_l1::markup::tsrx::Region;

impl NoMultiSpaces {
    pub(super) fn check_expression(
        &self,
        ctx: &mut LintContext<'_>,
        start: usize,
        expression: &[u8],
        regions: &[Region<'_>],
    ) {
        // Keep the ordinary scanner's inner loop free of TSRX span checks.
        if regions.is_empty() {
            self.scan_expression::<false>(ctx, start, expression, &[]);
        } else {
            self.scan_expression::<true>(ctx, start, expression, regions);
        }
    }
}

pub(super) struct Spans<'a> {
    regions: Peekable<Iter<'a, Region<'a>>>,
    end: usize,
}

impl<'a> Spans<'a> {
    pub(super) fn new(regions: &'a [Region<'a>], start: usize, len: usize) -> Self {
        let first = regions.partition_point(|region| (region.span.start as usize) < start);
        Self {
            regions: regions.get(first..).unwrap_or_default().iter().peekable(),
            end: start + len,
        }
    }

    pub(super) fn skip(&mut self, offset: usize) -> Option<usize> {
        // Discard spans inside a region that the scanner already skipped.
        while let Some(region) = self
            .regions
            .next_if(|region| region.span.start as usize <= offset)
        {
            let end = region.span.end as usize;
            if region.span.start as usize == offset && end > offset && end <= self.end {
                return Some(end);
            }
        }
        None
    }
}
