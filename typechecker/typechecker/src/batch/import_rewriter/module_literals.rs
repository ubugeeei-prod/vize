//! Module literals that a syntax rewrite found in the parse it made anyway.
//!
//! The rewrite moves each literal without changing it, so the module rewrite
//! that follows can use the moved spans in place of a parse of the new text.

use std::ops::Range;

use oxc_ast::ast::Program;
use oxc_ast_visit::Visit;
use oxc_span::SourceType;

use super::ModuleRewriteSyntax;
use super::collect::{ModuleSpecifierCollector, SpanOccurrence};

pub(in crate::batch) struct ModuleLiterals(Vec<SpanOccurrence>);

impl ModuleLiterals {
    /// The literals of a clean parse of `source`. `None` for a module with a
    /// bare `export *`, whose edge needs more than its literal.
    pub(in crate::batch) fn collect(source: &str, program: &Program<'_>) -> Option<Self> {
        let mut collector = ModuleSpecifierCollector::with_stars();
        collector.visit_program(program);
        if !collector.empty_stars.is_empty() {
            return None;
        }
        let mut occurrences = collector.specifiers;
        super::jsdoc::collect(source, &program.comments, &mut occurrences);
        Some(Self(occurrences))
    }

    /// The syntax of `new` as `source_type`. `places` answers with every new
    /// range of an old one, or `None` when it did not move as one run.
    pub(in crate::batch) fn relocate(
        self,
        old: &str,
        new: &str,
        source_type: SourceType,
        places: impl Fn(&Range<usize>) -> Option<Vec<Range<usize>>>,
    ) -> Option<ModuleRewriteSyntax> {
        let mut moved = Vec::with_capacity(self.0.len());
        for (start, end, specifier, mode) in self.0 {
            let range = start as usize..end as usize;
            for place in places(&range)? {
                // A comment inside a moved type is blank in the new text.
                if new.get(place.clone()) == old.get(range.clone()) {
                    moved.push((
                        u32::try_from(place.start).ok()?,
                        u32::try_from(place.end).ok()?,
                        specifier.clone(),
                        mode,
                    ));
                }
            }
        }
        moved.sort_by_key(|occurrence| occurrence.0);
        debug_assert_eq!(
            moved,
            super::collect::collect_specifier_spans(new, source_type),
            "{new}"
        );
        Some(ModuleRewriteSyntax::retain(
            new,
            source_type,
            moved,
            &[],
            false,
        ))
    }
}
