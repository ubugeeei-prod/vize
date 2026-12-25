mod no_dupe_style_properties;
mod no_duplicate_class;

pub use no_dupe_style_properties::NoDupeStyleProperties;
pub use no_duplicate_class::NoDuplicateClass;
use vize_linter_rule::rule::RuleSink;

pub(crate) fn register(registry: &mut dyn RuleSink) {
    registry.register(Box::new(NoDupeStyleProperties));
}
