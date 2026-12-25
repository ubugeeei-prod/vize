//! Structured control flow: `ui.if`, `ui.and` and `ui.for`.
//!
//! Control flow is regions, not directive attributes: `v-if`, JSX
//! `<Show>`-style patterns and pug conditionals normalize to the same two
//! ops, and each op owns the content it controls (see [`crate::op`] for
//! why ownership is the fusion-tractability point).

use oxc_ast::ast::{BindingIdentifier, ForStatementLeft};
use vize_shared_lib::{Box, Span, Vec};

use super::Region;
use crate::expr::ExprRef;

/// `ui.if` - structured conditional.
///
/// The folio models the structure and the L2 verifier ([`crate::verify`])
/// owns the invariants (at least one branch, at most one trailing
/// unconditional branch); the type deliberately encodes neither, matching
/// the "models the dump, not the analysis" folio rule.
#[derive(Debug)]
pub struct IfOp<'a> {
    /// The branches, in authored order.
    pub branches: Vec<'a, IfBranch<'a>>,
    /// The whole conditional's source range, every branch included.
    pub span: Span,
}

/// One branch of a [`IfOp`], owning its region.
#[derive(Debug)]
pub struct IfBranch<'a> {
    /// The branch condition; `None` for the unconditional (`else`) branch.
    pub condition: Option<ExprRef<'a>>,
    /// The content this branch renders.
    pub region: Region<'a>,
    /// The branch's source range.
    pub span: Span,
}

/// `ui.and` - a child `left && <region>` whose `left` is not known to be a
/// boolean.
///
/// `left` is evaluated once. A truthy value renders the region; a falsy one
/// is the child's value, rendered as a renderer-normalized child value
/// (`0`, `NaN` and `''` as text; `false`, `null` and `undefined` as
/// nothing), which a `ui.if` cannot express. A provably boolean `left`
/// lowers to a one-branch `ui.if` instead.
#[derive(Debug)]
pub struct AndOp<'a> {
    /// The value tested and, when falsy, rendered.
    pub left: ExprRef<'a>,
    /// The content a truthy `left` renders.
    pub region: Region<'a>,
    /// The whole `left && right` source range.
    pub span: Span,
}

/// `ui.for` - structured iteration over one owned region.
#[derive(Debug)]
pub struct ForOp<'a> {
    /// What is iterated and what each iteration binds.
    pub binding: ForBinding<'a>,
    /// The repeated content.
    pub region: Region<'a>,
    /// The authored host-language head, for a loop written in host syntax
    /// (`@for (const item of items; index i; key item.id)`). `None` for a
    /// template directive loop.
    pub host: Option<Box<'a, HostFor<'a>>>,
    /// The whole iteration's source range.
    pub span: Span,
}

impl<'a> ForOp<'a> {
    /// All owned regions in page order: the repeated body, then `@empty`.
    /// Loop bindings apply only to the first region.
    pub fn regions(&self) -> impl Iterator<Item = &Region<'a>> {
        core::iter::once(&self.region).chain(self.empty_region())
    }

    /// Mutable regions in the same order as [`Self::regions`].
    pub fn regions_mut(&mut self) -> impl Iterator<Item = &mut Region<'a>> {
        core::iter::once(&mut self.region)
            .chain(self.host.as_mut().and_then(|host| host.empty.as_mut()))
    }

    /// A host loop's `@empty` region: content rendered once, outside the
    /// loop, when the collection yields no item.
    #[must_use]
    pub fn empty_region(&self) -> Option<&Region<'a>> {
        self.host.as_ref().and_then(|host| host.empty.as_ref())
    }
}

/// The host-language head of a [`ForOp`] and its `@empty` region.
///
/// The head is retained host AST with authored spans, never re-synthesized.
/// A host loop's [`ForBinding`] keeps the collection as `source`, the
/// authored left side as opaque `value` text and no `key`/`index`: those
/// live here, where the host grammar put them.
#[derive(Debug)]
pub struct HostFor<'a> {
    /// The per-iteration declaration (`const item`, `const { a, b }`).
    pub left: &'a ForStatementLeft<'a>,
    /// The authored text of `left`.
    pub left_text: &'a str,
    /// The `index` binding, when authored.
    pub index: Option<&'a BindingIdentifier<'a>>,
    /// The `key` expression, when authored.
    pub key: Option<ExprRef<'a>>,
    /// `for await`.
    pub r#await: bool,
    /// Content rendered when the collection yields no item.
    pub empty: Option<Region<'a>>,
}

/// The iteration binding of a [`ForOp`]: the source and the per-iteration
/// binding positions.
///
/// The value/key/index split mirrors the authored grammar
/// (`(value, key, index) in source`). These positions are where the
/// P2-5b escape classes bite first: the authored v-for value is
/// [`OpaqueReason::ForValue`](crate::expr::OpaqueReason::ForValue) text
/// (Vue's `in`/`of` split grammar disagrees with JS `in` on
/// `a in b in c`), and the positions here hold what the splitter
/// produced - each an [`ExprRef`] that is `Js` when its text is admitted
/// and `Opaque` otherwise. P2-8's lowering assigns the classes; the type
/// only makes them representable.
#[derive(Debug, Clone, Copy)]
pub struct ForBinding<'a> {
    /// The iterated collection, object, or range.
    pub source: ExprRef<'a>,
    /// The per-iteration value binding.
    pub value: ExprRef<'a>,
    /// The second binding position (object key), when authored.
    pub key: Option<ExprRef<'a>>,
    /// The third binding position (index), when authored.
    pub index: Option<ExprRef<'a>>,
}

/// See [`crate::op`] for the guard rationale.
#[cfg(target_pointer_width = "64")]
const _: () = {
    assert!(core::mem::size_of::<IfOp<'_>>() == 32);
    assert!(core::mem::size_of::<AndOp<'_>>() == 48);
    assert!(core::mem::size_of::<IfBranch<'_>>() == 48);
    assert!(core::mem::size_of::<ForOp<'_>>() == 104);
    assert!(core::mem::size_of::<ForBinding<'_>>() == 64);
};
