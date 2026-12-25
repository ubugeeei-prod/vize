//! Opinionated rule bundles.
//!
//! These rules go beyond the general happy path and enforce stronger stylistic,
//! structural, and framework-specific conventions.

pub mod a11y;
pub(crate) mod class_values;
pub mod html;
#[doc(hidden)]
pub mod slot_name_casing_option;
#[cfg(not(target_arch = "wasm32"))]
pub mod type_aware;
pub mod vapor;
pub mod vue;

use vize_linter_rule::rule::RuleSink;

pub fn register(registry: &mut dyn RuleSink) {
    vue::register(registry);
    vapor::register(registry);
    a11y::register(registry);
    html::register(registry);
    #[cfg(not(target_arch = "wasm32"))]
    type_aware::register(registry);
}

pub(crate) fn register_nuxt(registry: &mut dyn RuleSink) {
    vue::register_nuxt(registry);
    vapor::register(registry);
    a11y::register(registry);
    html::register(registry);
    #[cfg(not(target_arch = "wasm32"))]
    type_aware::register(registry);
}
