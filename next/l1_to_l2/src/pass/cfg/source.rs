//! The consumer entry: complexity facts of one template block inside a
//! larger authored file (an SFC), with file-absolute spans, and the
//! default thresholds the metric spec pins.
//!
//! Lint (`vue/max-template-complexity`) and cross-file analysis
//! (`vize_semantic_project`) both start from a file and a template byte range;
//! this is the one place that turns that pair into facts, so neither
//! consumer re-derives the L1 → L2 → pass pipeline. The facts are read
//! through the P4-1a fact API ([`super::group`]) under the consumer's own
//! declared demand.

use vize_shared_lib::analysis::{AnalysisConsumer, AnalysisManager};

use super::ComplexityAnalysis;
use super::group::{TEMPLATE_FACTS, TemplateComplexityGroup};

#[cfg(test)]
use super::{COGNITIVE_WARN_ABOVE, CYCLOMATIC_WARN_ABOVE};

/// Consumer `C`'s read of the facts of the template occupying
/// `source[start..end]`, spans relative to `source`; `None` when the range
/// is not a valid slice of `source`, or when `C` demands a group the
/// template registry does not compute or does not declare the complexity
/// group (a consumer declaration bug, never an input property).
///
/// Computes the [`TemplateComplexityGroup`] for the block through a fact
/// manager, reads it through `C`'s declared view, and places the owned
/// facts in the file.
#[must_use]
pub fn template_facts<C: AnalysisConsumer>(
    source: &str,
    start: u32,
    end: u32,
) -> Option<ComplexityAnalysis> {
    let template = source.get(start as usize..end as usize)?;
    let mut manager = AnalysisManager::new(&TEMPLATE_FACTS);
    let view = manager.prepare::<C>(template).ok()?;
    let table = view.get::<TemplateComplexityGroup>().ok()?;
    table.get(&()).cloned().map(|facts| facts.shifted(start))
}

#[expect(
    clippy::disallowed_macros,
    reason = "test fixtures and insta snapshots use std strings and format"
)]
#[cfg(test)]
mod tests {
    use super::super::group::TemplateComplexityGroup;
    use super::{COGNITIVE_WARN_ABOVE, CYCLOMATIC_WARN_ABOVE, template_facts};
    use vize_shared_lib::analysis::{Analysis, AnalysisConsumer, Demand};

    struct Probe;
    impl AnalysisConsumer for Probe {
        const NAME: &'static str = "cfg-source-probe";
        const DEMAND: Demand = Demand::NONE.with(TemplateComplexityGroup::ID);
    }

    #[test]
    fn the_thresholds_are_the_ones_the_spec_pins() {
        let spec = include_str!("../../../../../docs/next/plan/complexity-metrics.md");
        let cyclomatic = alloc::format!("cyclomatic complexity exceeds {CYCLOMATIC_WARN_ABOVE}**");
        let cognitive = alloc::format!("cognitive\ncomplexity exceeds {COGNITIVE_WARN_ABOVE}**");
        // Each threshold sentence appears exactly once in the spec.
        assert_eq!(spec.matches(cyclomatic.as_str()).count(), 1, "{cyclomatic}");
        assert_eq!(spec.matches(cognitive.as_str()).count(), 1, "{cognitive}");
    }

    #[test]
    fn a_block_keeps_file_absolute_spans() {
        let source = "<script>x</script>\n<template><p v-if=\"a\">x</p></template>";
        let start = source.find("<template>").expect("template") + "<template>".len();
        let end = source.find("</template>").expect("close");
        let facts = template_facts::<Probe>(
            source,
            u32::try_from(start).expect("small"),
            u32::try_from(end).expect("small"),
        )
        .expect("the range is a slice");
        let row = facts.contributions.first().expect("one v-if row");
        assert_eq!(row.span.slice(source), "a");
        assert_eq!((facts.cyclomatic, facts.cognitive), (2, 1));
        assert!(!facts.exceeds_default_thresholds());
    }

    #[test]
    fn a_range_outside_the_source_is_refused() {
        assert_eq!(template_facts::<Probe>("<p/>", 2, 9), None);
    }
}
