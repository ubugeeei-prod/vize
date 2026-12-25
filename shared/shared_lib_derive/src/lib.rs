//! `#[derive(Dump)]` - the mechanical half of the Davinci stage-dump
//! contract.
//!
//! **Experimental:** generated format and macro API may change in any alpha
//! release; record intentional breaking changes in the release notes.
//!
//! The derive generates `vize_shared_lib::dump::Dump`'s exact shape -
//! `print(&self, w, mode)` and `parse(input) -> Result<Self, DumpError>` -
//! for an owned document struct, following the normalization rules written
//! in `docs/next/plan/folio-format.md` ("Derived pages"): stable field
//! order from the type shape, fixed section order, sorted map iteration,
//! empty sections omitted, LF line endings, 1-based error line numbers.
//!
//! **Mechanical trio only.** The derive owns print, parse and field order;
//! anything carrying a semantic decision - what `Display` elides, what a
//! section means - stays hand-written. A derived page therefore prints the
//! same canonical text in both modes: eliding is a decision, and the derive
//! refuses to make decisions. `CroquisPage` keeps its hand impl for exactly
//! this reason (its grammar is nothing but decisions).
//!
//! # The generated page
//!
//! For a struct `BudgetObserver` the page is headed `[budget-observer]`
//! (kebab-case of the type name). `#[dump(name = "stable-page")]` retains
//! a wire header across Rust type renames. Scalar fields print as `name=value` lines
//! in declaration order inside the header section; `Vec<T>` fields print as
//! `[page.field]` sections of one entry per line, order preserved; and
//! `FxHashMap<K, V>` fields print as `[page.field]` sections of `key=value`
//! lines sorted by printed key (byte order). Field values go through
//! `vize_shared_lib::dump::value::DumpValue`, so an unsupported field type is
//! a missing-impl compile error in the deriving crate, not a silent format.
//!
//! # Host build dependency
//!
//! This crate is a proc-macro: it runs on the **host** at build time and is
//! never linked into any target, so it is `std` by nature. The code it
//! *generates* runs inside `no_std + alloc` crates and therefore names only
//! `::core` and `vize_shared_lib` support paths - never `::std` or `::alloc`.
//! This is the approved `std` host-build edge P2-14's boundary audit records.

// The house string discipline (.cargo/clippy.toml: no std String / format! /
// to_string) exists for the compiler's hot paths. A proc-macro crate runs
// on the host at build time, is never linked into any target, and speaks
// syn/quote's std-String API - pulling vize_carton into a build dependency
// to satisfy the lint would invert the point of the rule.
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    clippy::disallowed_macros,
    reason = "a build-time proc macro speaks syn/quote's std String API"
)]

mod codegen;
mod emit_ts;
mod model;
mod ts_scan;
mod ts_segments;
mod ts_syntax;

use proc_macro::TokenStream;
use syn::{DeriveInput, parse_macro_input};

/// Derive `vize_shared_lib::dump::Dump` for an owned document struct.
///
/// See the crate docs for the generated page format, and
/// `docs/next/plan/folio-format.md` for the normalization contract the
/// generated pair upholds (TS-16: `print(parse(t)) == t` byte-exact in
/// `Full` mode, `parse(print(v)) == v` structurally).
#[proc_macro_derive(Dump, attributes(dump))]
pub fn derive_dump(input: TokenStream) -> TokenStream {
    let input = parse_macro_input!(input as DeriveInput);
    match model::PageModel::from_input(&input) {
        Ok(model) => codegen::expand(&model).into(),
        Err(error) => error.to_compile_error().into(),
    }
}

/// Write a TypeScript template into a buffer without `format!`.
///
/// Static text is reserved and copied with `push_str`. `{expr}` writes a
/// string or an integer. `{%expr}` uses `Display`. `{{` and `}}` are braces.
#[proc_macro]
pub fn emit_ts(input: TokenStream) -> TokenStream {
    emit_ts::expand(input)
}

/// Write TypeScript as tokens, not as `push_str("}")`.
///
/// Braces come from the token tree, so a missing closer does not compile.
/// `#expr` splices a string or an integer. `#TsString("text")` is a quoted
/// TypeScript string, folded to static bytes when the argument is a literal.
/// `#("  ")` is raw text. `#(item in items => ...)*` repeats a body.
/// `#{ ... }` pastes Rust into the write pass; `__ts` is the buffer. A brace
/// group that contains `#{ }` prints `{` and `}` with no added spaces.
/// `$Name` is one identifier. Each reserved segment is exact.
///
/// ```ignore
/// ts! { &mut ts =>
///     type $Slots #declaration = Awaited<ReturnType<typeof __setup #arguments>>;
/// }
/// ```
#[proc_macro]
pub fn ts(input: TokenStream) -> TokenStream {
    ts_syntax::expand(input)
}
