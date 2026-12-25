//! Zero-copy, rule-facing markup IR shared by Vue-template and JSX/TSX rules.
//!
//! `vize_linter_rule::markup` defines it and says how a rule reads it.

#[cfg(any(test, feature = "legacy-differential"))]
pub use crate::markup_differential as differential;
pub use vize_linter_rule::markup::{
    L2Markup, LintL2Template, MarkupAttribute, MarkupBinding, MarkupBindingKind, MarkupBranch,
    MarkupConditional, MarkupContext, MarkupDirective, MarkupDocument, MarkupDocumentVisitor,
    MarkupElement, MarkupElementKind, MarkupLevel, MarkupList, MarkupNode, MarkupRule,
    MarkupRuleRequirements, MarkupRules, MarkupText, MarkupTraversal, RankedMarkupRule,
    SameNameBinding, SameNameSpelling,
};
/// Compatibility name retained for one minor release; use [`LintL2Template`].
#[deprecated(note = "use LintL2Template; retained for one minor release (#13707)")]
pub type L2Template<'a> = LintL2Template<'a>;
