//! Freezing an element's attributes under `v-pre`.
//!
//! The rule has two halves, because the shipped tokenizer enters `v-pre`
//! only once it has finished reading the opening tag that carries it:
//!
//! - **Inside** the subtree the tokenizer never split a name, so every
//!   attribute already reads as the plain one it was authored as and
//!   `Analyzed::freeze_as_authored` simply reclassifies it.
//! - **On the element that opens the subtree** the names arrived split
//!   into head, argument and modifiers, and the `v-pre` rewrite
//!   reassembles them — which is where [`frozen_name`] comes in.

use vize_shared_lib::{Allocator, StringBuilder};

use super::super::directive::{AttrForm, Directive, classify};

/// One attribute's name as the shipped lane freezes it on the element
/// that *opens* a `v-pre` subtree.
///
/// The tokenizer read the spelling as a directive — head, argument,
/// modifiers — before `v-pre` took effect, and the `v-pre` rewrite
/// reassembles the name from those parts. Separators do not survive
/// that: the `:` before an argument, the `[`/`]` around a dynamic one,
/// and every `.modifier` are all lost, so `v-bind:x` freezes as
/// `v-bindx`, `:[d]` as `:d` and `v-my:a.m` as `v-mya`. A shorthand
/// prefix is part of the head and stays, so `:x`, `@c`, `.p` and `^a`
/// are unchanged. This is the shipped compatibility contract, not current compiler-dom parity.
pub(super) fn frozen_name<'a>(
    allocator: &'a Allocator,
    authored: &'a str,
    directive: &Directive<'a>,
) -> &'a str {
    let drops_nothing = !authored.get(1..).unwrap_or(authored).contains(':')
        && !authored.contains('[')
        && !authored.contains(']')
        && directive.modifiers.is_empty();
    if drops_nothing {
        // The common shape: nothing to rebuild, so keep borrowing.
        return authored;
    }
    let mut trimmed = authored;
    for modifier in &directive.modifiers {
        if let Some(rest) = trimmed.strip_suffix(modifier)
            && let Some(rest) = rest.strip_suffix('.')
        {
            trimmed = rest;
        }
    }
    let mut out = StringBuilder::with_capacity_in(trimmed.len(), allocator);
    for (index, ch) in trimmed.char_indices() {
        match ch {
            ':' if index > 0 => {}
            '[' | ']' => {}
            other => out.push(other),
        }
    }
    out.into_str()
}

/// The shipped parser's frozen attribute name on the element opening v-pre.
/// Source-shaped consumers share this rewrite with the L1→L2 producer.
pub fn frozen_attribute_name<'a>(allocator: &'a Allocator, authored: &'a str) -> &'a str {
    match classify(authored) {
        AttrForm::Directive(directive) => frozen_name(allocator, authored, &directive),
        AttrForm::Static => authored,
    }
}

/// Correct compiler-only head projection; default/public callers keep compatibility.
pub(super) use vize_ir_l1::framework::vue::directive::frozen_attribute_name as literal_attribute_name;
