//! # vize_linter_builtin_rules
//!
//! The rules that ship with the Vize linter, one module for each family.
//!
//! A rule implements the traits of `vize_linter_rule`. This crate does not
//! choose which rules run: `vize_linter` holds the presets, reads the
//! configuration, parses the file and runs the rules.

#![cfg_attr(
    test,
    expect(
        clippy::disallowed_macros,
        clippy::disallowed_methods,
        clippy::disallowed_types,
        clippy::items_after_test_module,
        clippy::useless_asref,
        reason = "unit tests build fixtures with std strings and format!"
    )
)]

#[macro_use]
extern crate vize_linter_rule;

pub mod a11y;
pub mod css;
pub mod ecosystem;
pub mod facts;
pub mod html;
pub mod musea;
pub mod opinionated;
pub mod petite_vue;
pub mod script;
pub mod ssr;
pub mod type_aware;
pub mod vapor;
pub mod vue;

pub use opinionated::vue::{
    ComponentCasing, HtmlSelfClosingHtmlOptions, HtmlSelfClosingOptions, HtmlSelfClosingStyle,
    VOnEventHyphenationStyle,
};
pub use vue::{
    HyphenationStyle, NoMutatingPropsOptions, SfcElementOrderGroup, SfcElementOrderOptions,
};

/// Register every rule that belongs to the Nuxt preset but not to the broader
/// presets it builds on.
#[doc(hidden)]
pub fn register_nuxt(registry: &mut dyn vize_linter_rule::rule::RuleSink) {
    opinionated::register_nuxt(registry);
    ecosystem::register_nuxt(registry);
}
