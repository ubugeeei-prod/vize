//! Vue ecosystem lint rules.
//!
//! These rules cover the conventions that make first-party and de-facto Vue
//! ecosystem packages feel native in editors and production builds. They stay in
//! Rust so hosts can share one fast rule implementation across the CLI, LSP, and
//! JavaScript bindings.

mod i18n_no_missing_key;
mod nuxt_prefer_nuxt_link;
mod router_link_require_to;
pub mod tailwind;
mod void_link_require_href;
mod void_link_valid_method;
mod vue_router_prefer_named_link;

use vize_linter_rule::rule::RuleSink;

pub use i18n_no_missing_key::VueI18nNoMissingKey;
pub use nuxt_prefer_nuxt_link::NuxtPreferNuxtLink;
pub use router_link_require_to::RouterLinkRequireTo;
pub use tailwind::{
    TailwindEnforceCanonicalClasses, TailwindEnforceConsistentClassOrder,
    TailwindEnforceConsistentLineWrapping, TailwindNoConflictingClasses,
    TailwindNoDeprecatedClasses, TailwindNoDuplicateClasses, TailwindNoUnknownClasses,
    TailwindNoUnnecessaryWhitespace,
};
pub use void_link_require_href::VoidLinkRequireHref;
pub use void_link_valid_method::VoidLinkValidMethod;
pub use vue_router_prefer_named_link::VueRouterPreferNamedLink;

pub fn register(registry: &mut dyn RuleSink) {
    register_if_missing(registry, Box::new(RouterLinkRequireTo));
    register_if_missing(registry, Box::new(VueRouterPreferNamedLink));
    register_if_missing(registry, Box::new(VueI18nNoMissingKey));
    register_if_missing(registry, Box::new(VoidLinkRequireHref));
    register_if_missing(registry, Box::new(VoidLinkValidMethod));
}

pub(crate) fn register_nuxt(registry: &mut dyn RuleSink) {
    register_if_missing(registry, Box::new(NuxtPreferNuxtLink));
}

pub fn register_all(registry: &mut dyn RuleSink) {
    register(registry);
    register_nuxt(registry);
}

pub fn register_opt_in(registry: &mut dyn RuleSink) {
    register_all(registry);
    tailwind::register_opt_in(registry);
}

fn register_if_missing(registry: &mut dyn RuleSink, rule: Box<dyn vize_linter_rule::rule::Rule>) {
    if !registry.has_rule(rule.meta().name) {
        registry.register(rule);
    }
}
