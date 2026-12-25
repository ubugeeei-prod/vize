//! Parse-only Vue Single File Component support.
//!
//! This crate exposes the zero-copy SFC descriptor parser without depending on
//! the DOM, SSR, Vapor, script-transform, code-generation, or CSS-engine
//! portions of [`vize_compiler_sfc`](https://docs.rs/vize_compiler_sfc).

#![cfg_attr(
    test,
    expect(
        clippy::disallowed_macros,
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "test modules format fixtures with std strings"
    )
)]

mod css_transform;
mod parse;
mod types;

pub use parse::{parse_sfc, parse_sfc_with_script_vapor, parse_sfc_without_css_vars};
pub use types::{
    BindingMetadata, BindingType, BlockLocation, PadOption, SfcCustomBlock, SfcDescriptor,
    SfcError, SfcParseOptions, SfcScriptBlock, SfcStyleBlock, SfcTemplateBlock,
};

#[doc(hidden)]
pub mod __internal {
    pub use super::css_transform::{
        CssVBindEdit, checked_v_bind_expression_ranges, extract_and_transform_v_bind,
        extract_and_transform_v_bind_with_context, extract_and_transform_v_bind_with_edits,
        extract_and_transform_v_bind_with_scope, find_matching_paren, prod_scoped_v_bind_name,
        scoped_v_bind_name, v_bind_expression_ranges,
    };

    /// Compatibility descriptor projection keeps the shipped CSS variable
    /// vocabulary while SFC block splitting is owned by L1.
    pub fn extract_css_vars(css: &str) -> Vec<vize_carton::String> {
        super::extract_css_vars(css)
    }
}

pub(crate) fn extract_css_vars(css: &str) -> Vec<vize_carton::String> {
    css_transform::extract_v_bind_vars(css)
}
