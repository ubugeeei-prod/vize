//! The lossless **pug** surface tree — charter #12's second L1 dialect
//! (Davinci P4-12c).
//!
//! [`parse_pug`] builds a typed tree whose in-order render is the exact
//! authored bytes, malformed input included, with the debug verifier
//! asserting `render(tree) == source` on every construction (TS-19's
//! law, the same contract as the Vue surface in [`crate::markup::parse`]).
//!
//! # What "pug" means here
//!
//! The pinned `pug@3.0.4` exactly as Vue feeds it: the template content
//! is first dedented the way `@vue/compiler-sfc` dedents `lang="pug"`
//! blocks, then lexed and parsed by ports of `pug-lexer@5.0.1` and
//! `pug-parser@6.0.0` ([`lex`], [`build`]) — so every structural decision
//! (indentation, text-block extents, `#[…]` bounds, the newline between
//! piped lines) is pug's own. The Vue lowering
//! (`vize_ir_l1_to_l2::lower::pug`) replays pug's code generator over this
//! tree; keyword constructs (mixin definitions, includes, conditionals,
//! iteration, filters, code) are recognised here with pug's patterns and
//! kept verbatim as [`PugNode::Refused`] heads with their blocks — the
//! lowering runs what it can evaluate at build time and refuses the rest
//! with diagnostics. Mixin calls are [`PugNode::Call`] nodes with a tag's
//! tail.
//!
//! # The hole policy (pug)
//!
//! The Vue surface's three clauses, applied to pug:
//!
//! 1. **`Missing`**: an unterminated `#[` tag interpolation's `]` is a
//!    zero-width `Missing` token at the line end.
//! 2. **`Unexpected`**: bytes pug would throw on — an unlexable line
//!    rest, an invalid `.class`/`#id`, an unclosed `(`, an attribute
//!    error, a token pug's parser rejects, an indented block no construct
//!    owns — become [`PugNode::Unexpected`] nodes,
//!    [`PugTextPiece::Unexpected`] pieces or [`PugAttrItem::Unexpected`]
//!    items, each under a recorded [`PugError`].
//! 3. **`leading`** carries inter-token whitespace, the dedent prefix and
//!    `\r` bytes the lexer view drops, and pug's *trivia*: unbuffered
//!    `//-` comments with their bodies, which pug strips before parsing
//!    (`pug-strip-comments`) and which therefore never shape the tree.

mod build;
mod chars;
mod error;
mod lex;
mod logical;
#[cfg(test)]
mod oversize_tests;
mod render;
mod tree;

use vize_shared_lib::{Allocator, Vec};

pub use error::{PugError, PugErrorCode};
pub use render::{PugHoleCounts, check_pug_fidelity, pug_hole_counts, render_pug};
pub use tree::{
    PugAttr, PugAttrGroup, PugAttrItem, PugBlock, PugCall, PugCode, PugComment, PugDotBlock,
    PugHtml, PugHtmlItem, PugInline, PugInterpolation, PugNode, PugRefusal, PugRefused, PugTag,
    PugTagPart, PugText, PugTextPiece, PugTree, PugUnexpected,
};

/// Which language of the pug family a template is written in. The
/// block-language registry (`crate::container::lang`) resolves it from the
/// block's `lang`; both are read by this one grammar.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub enum PugProfile {
    /// `pug`: pug 3, what Vue's toolchain renders `lang="pug"` with.
    #[default]
    Pug3,
    /// `jade`: the legacy jade 1.x language Vue's toolchain renders
    /// `lang="jade"` with (`@vue/consolidate` loads the `jade` package).
    /// Its constructs pug 3 removed (`- each`, the `mixin name()` call) are
    /// read with jade's meaning; the lowering reports every construct whose
    /// jade 1.x output differs from what it emits.
    Jade1,
}

/// Parse pug template content (as it sits between the SFC's `<template
/// lang="pug">` tags) into its lossless surface tree.
///
/// Total over arbitrary input: every byte lands in a token, malformed
/// source becomes typed holes plus [`PugError`]s, never a panic.
pub fn parse_pug<'a>(
    allocator: &'a Allocator,
    source: &'a str,
) -> (PugTree<'a>, Vec<'a, PugError>) {
    parse_pug_profiled(allocator, source, PugProfile::Pug3)
}

/// [`parse_pug`] for a template written in `profile`.
pub fn parse_pug_profiled<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    profile: PugProfile,
) -> (PugTree<'a>, Vec<'a, PugError>) {
    parse_pug_within(allocator, source, u32::MAX as usize, profile)
}

/// [`parse_pug`] with the addressable-size limit as a parameter, so the
/// oversized path is testable without a 4 GiB input.
fn parse_pug_within<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    limit: usize,
    profile: PugProfile,
) -> (PugTree<'a>, Vec<'a, PugError>) {
    let mut errors = Vec::new_in(&allocator);
    // L1 addresses sources with `u32` offsets. A larger source keeps byte
    // fidelity as the end-of-file token's leading, with no nodes, and
    // reports `SourceTooLarge` so consumers refuse it instead of deriving
    // an empty template.
    if source.len() > limit {
        errors.push(PugError {
            code: PugErrorCode::SourceTooLarge,
            offset: 0,
        });
        let eof = crate::markup::htmlish::surface::Token::present(
            source,
            crate::slice::from(source, source.len()),
        );
        let tree = PugTree {
            source,
            nodes: Vec::new_in(&allocator),
            eof,
            profile,
        };
        return (tree, errors);
    }
    let logical = logical::Logical::new(allocator, source);
    let mut tokens = Vec::new_in(&allocator);
    let mut lex_errors = Vec::new_in(&allocator);
    let jade = profile == PugProfile::Jade1;
    lex::lex(allocator, logical.text, &mut tokens, &mut lex_errors, jade);
    for &(code, at) in lex_errors.iter() {
        errors.push(PugError {
            code,
            offset: logical.at(at as usize),
        });
    }
    let mut tree = build::build(allocator, source, &logical, &tokens, &mut errors);
    tree.profile = profile;
    errors.sort_by_key(|error| error.offset);
    debug_assert!(
        check_pug_fidelity(&tree).is_ok(),
        "pug L1 fidelity: render(tree) != source"
    );
    (tree, errors)
}
