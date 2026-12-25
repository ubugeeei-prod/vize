mod no_inline_template;
mod prefer_static_class;
mod require_vapor_attribute;

use vize_linter_rule::rule::RuleSink;

pub use no_inline_template::NoInlineTemplate;
pub use prefer_static_class::PreferStaticClass;
pub use require_vapor_attribute::RequireVaporAttribute;

pub(crate) fn register(registry: &mut dyn RuleSink) {
    registry.register(Box::new(NoInlineTemplate));
    registry.register(Box::new(PreferStaticClass));
    registry.register(Box::new(RequireVaporAttribute::default()));
}
