//! Expression-text helpers for the fallthrough scan, split under the
//! 350-line source budget.

use vize_relief::ExpressionNode;

pub(super) fn expression_source<'a>(
    expression: &'a ExpressionNode<'a>,
    source: &'a str,
) -> &'a str {
    match expression {
        ExpressionNode::Simple(simple) => simple.content,
        ExpressionNode::Compound(compound) => compound.loc.span.slice(source),
    }
}

/// How a `v-bind` object reads `$attrs`, from its text alone.
pub(super) enum AttrsUse {
    /// `$attrs` itself, or a spread of it.
    Forwarded,
    /// `$attrs` appears in another position, which only its parse decides.
    Mentioned,
    Absent,
}

pub(super) fn attrs_use(source: &str) -> AttrsUse {
    if source == "$attrs" {
        return AttrsUse::Forwarded;
    }

    let mut rest = source;
    let mut mentioned = false;
    while let Some((before, after)) = rest.split_once("$attrs") {
        if before.trim_end().ends_with("...") {
            return AttrsUse::Forwarded;
        }
        mentioned = true;
        rest = after;
    }
    if mentioned {
        AttrsUse::Mentioned
    } else {
        AttrsUse::Absent
    }
}
