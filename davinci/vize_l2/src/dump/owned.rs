//! The owned mirror of the L2 op family, and the arena-to-owned
//! conversion.
//!
//! One mirror type per lifetime-carrying op type; the lifetime-free op
//! types ([`Span`], [`Namespace`], [`OpaqueReason`](crate::expr::OpaqueReason))
//! are reused directly, and the expression mirrors live in [`expr`].
//! [`Page::of`] is the bridge, and its matches are exhaustive
//! with no `_` arm on purpose: a new op variant must break this file
//! loudly (the same staleness discipline the canary test enforces).

use alloc::vec::Vec;

use vize_l0::{Span, String, ensure_sufficient_stack};

use crate::dump::Page;
use crate::op::{Attribute as IrAttribute, DynamicName, Namespace, Op as IrOp, Region};

mod binding;
mod callee;
mod expr;
mod render_expr;
pub use render_expr::{RenderExpr, RenderExprRegion};

pub use crate::dump::owned::binding::{
    Bind, Binding, Model, On, SlotContent, SlotsObject, VueCloak, VueCssBind, VueDirective,
    VueHtml, VueMemo, VueOnce, VueShow, VueSlotScope, VueSync, VueText,
};
pub use crate::dump::owned::expr::{Contract, Expr, ForBinding};

use binding::own_binding;
use expr::own_expr;

/// Mirror of [`IrOp`]: one region op.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Op {
    /// `ui.element`.
    Element(Element),
    /// `ui.component`.
    Component(Component),
    /// `ui.text`.
    Text(Text),
    /// `ui.interpolation`.
    Interpolation(Interpolation),
    /// `ui.jsx-child`.
    ChildValue(Interpolation),
    /// `ui.comment`.
    Comment(Comment),
    /// `ui.if`.
    If(If),
    /// `ui.and`.
    And(And),
    /// `ui.for`.
    For(For),
    /// `ui.for` retaining an original owner reference for diagnostics only.
    OriginalFor(OriginalFor),
    /// `ui.slot`.
    Slot(Slot),
    /// `ui.render-expr`.
    RenderExpr(RenderExpr),
}

/// Mirror of [`DynamicName`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Name {
    /// A literal name.
    Static(String),
    /// A computed name.
    Dynamic(Expr),
}

/// Mirror of [`IrAttribute`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Attribute {
    /// IrAttribute name.
    pub name: String,
    /// The value; `None` for a bare boolean attribute.
    pub value: Option<String>,
    /// Source range.
    pub span: Span,
}

/// Mirror of [`crate::op::ElementOp`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Element {
    /// Tag name.
    pub tag: String,
    /// Markup namespace.
    pub namespace: Namespace,
    /// Static attributes, in order.
    pub attributes: Vec<Attribute>,
    /// Attached bindings, in order.
    pub bindings: Vec<Binding>,
    /// The owned children region.
    pub children: Vec<Op>,
    /// Source range.
    pub span: Span,
}

/// Mirror of [`crate::op::ComponentOp`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Component {
    /// Component name.
    pub name: String,
    /// Static attributes, in order.
    pub attributes: Vec<Attribute>,
    /// Attached bindings, in order.
    pub bindings: Vec<Binding>,
    /// The owned children region.
    pub children: Vec<Op>,
    /// Source range.
    pub span: Span,
}

/// Mirror of [`crate::op::TextOp`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Text {
    /// The text content.
    pub content: String,
    /// Source range.
    pub span: Span,
}

/// Mirror of [`crate::op::InterpolationOp`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Interpolation {
    /// The rendered expression.
    pub expression: Expr,
    /// Whether this is Vue 0.x/1.x triple-mustache raw HTML.
    pub raw_html: bool,
    /// Source range.
    pub span: Span,
}

/// Mirror of [`crate::op::CommentOp`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Comment {
    /// The comment body.
    pub content: String,
    /// Source range.
    pub span: Span,
}

/// Mirror of [`crate::op::IfOp`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct If {
    /// The branches, in order.
    pub branches: Vec<Branch>,
    /// Source range.
    pub span: Span,
}

/// Mirror of [`crate::op::IfBranch`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Branch {
    /// The condition; `None` for the unconditional branch.
    pub condition: Option<Expr>,
    /// The branch's owned region.
    pub ops: Vec<Op>,
    /// Source range.
    pub span: Span,
}

/// Mirror of [`crate::op::AndOp`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct And {
    /// The value tested and, when falsy, rendered.
    pub left: Expr,
    /// The region a truthy `left` renders.
    pub ops: Vec<Op>,
    /// Source range.
    pub span: Span,
}

/// Mirror of [`crate::op::ForOp`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct For {
    /// The iteration binding.
    pub binding: ForBinding,
    /// The host-language head, for a host loop.
    pub host: Option<alloc::boxed::Box<HostFor>>,
    /// The repeated region.
    pub ops: Vec<Op>,
    /// Source range.
    pub span: Span,
}

/// Diagnostic mirror of [`crate::op::HostFor`]: the authored head as text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HostFor {
    /// The authored per-iteration declaration.
    pub left: String,
    /// The authored `index` name.
    pub index: Option<String>,
    /// The `key` expression.
    pub key: Option<Expr>,
    /// `for await`.
    pub r#await: bool,
    /// The `@empty` region.
    pub empty: Option<Vec<Op>>,
}

/// Diagnostic mirror of [`crate::op::OriginalForOp`].
///
/// The numeric node is readback only: parsing this mirror cannot create an
/// original op, recover its header, or authorize a lookup in a File.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OriginalFor {
    /// The original owner node, without a typed capability.
    pub node: u32,
    /// The repeated region.
    pub ops: Vec<Op>,
    /// Source range.
    pub span: Span,
}

/// Mirror of [`crate::op::SlotOp`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Slot {
    /// The outlet name.
    pub name: Name,
    /// Static slot props, in order.
    pub attributes: Vec<Attribute>,
    /// Attached bindings, in order.
    pub bindings: Vec<Binding>,
    /// The fallback region.
    pub fallback: Vec<Op>,
    /// Source range.
    pub span: Span,
}

impl Page {
    /// Project a live arena tree into the frozen role-free document model.
    ///
    /// Direct callees regain their old first synthetic `is` binding. Explicit
    /// probes project to the old child/host payload with the same count,
    /// operand and span. This is intentionally one-way: parsed bytes cannot
    /// reconstruct use roles or
    /// certify original source. Use [`super::SemanticPage`] for semantic keys.
    #[must_use]
    pub fn of(ops: &[IrOp<'_>]) -> Self {
        ensure_sufficient_stack(|| Self { ops: own_ops(ops) })
    }

    /// Total op count of the tree: region ops plus attached bindings, all
    /// levels. This is what the printed `ops=` header states.
    #[must_use]
    pub fn op_count(&self) -> u64 {
        ensure_sufficient_stack(|| self.ops.iter().map(count_op).sum())
    }
}

fn own_ops(ops: &[IrOp<'_>]) -> Vec<Op> {
    ops.iter()
        .map(|op| ensure_sufficient_stack(|| own_op(op)))
        .collect()
}

fn own_region(region: &Region<'_>) -> Vec<Op> {
    ensure_sufficient_stack(|| own_ops(&region.ops))
}

fn own_op(op: &IrOp<'_>) -> Op {
    ensure_sufficient_stack(|| own_op_guarded(op))
}

fn own_op_guarded(op: &IrOp<'_>) -> Op {
    match op {
        IrOp::Element(element) => Op::Element(Element {
            tag: String::from(element.tag),
            namespace: element.namespace,
            attributes: element.attributes.iter().map(own_attribute).collect(),
            bindings: element.bindings.iter().map(own_binding).collect(),
            children: own_region(&element.children),
            span: element.span,
        }),
        IrOp::Component(component) => Op::Component(callee::project(component)),
        IrOp::Text(text) => Op::Text(Text {
            content: String::from(text.content),
            span: text.span,
        }),
        IrOp::Interpolation(interpolation) => Op::Interpolation(Interpolation {
            expression: own_expr(&interpolation.expression),
            raw_html: interpolation.raw_html,
            span: interpolation.span,
        }),
        IrOp::ChildValue(child) | IrOp::SlotProbeLate(child) | IrOp::SlotProbeOnce(child) => {
            Op::ChildValue(Interpolation {
                expression: own_expr(&child.expression),
                raw_html: child.raw_html,
                span: child.span,
            })
        }
        IrOp::Comment(comment) => Op::Comment(Comment {
            content: String::from(comment.content),
            span: comment.span,
        }),
        IrOp::If(if_op) => Op::If(If {
            branches: if_op
                .branches
                .iter()
                .map(|branch| Branch {
                    condition: branch.condition.as_ref().map(own_expr),
                    ops: own_region(&branch.region),
                    span: branch.span,
                })
                .collect(),
            span: if_op.span,
        }),
        IrOp::And(and) => Op::And(And {
            left: own_expr(&and.left),
            ops: own_region(&and.region),
            span: and.span,
        }),
        IrOp::RenderExpr(host)
        | IrOp::RenderSlotProbeOnce(host)
        | IrOp::DefaultSlotValue(host)
        | IrOp::SlotObjectProperties(host) => Op::RenderExpr(RenderExpr {
            expression: own_expr(&host.expression),
            regions: host
                .regions
                .iter()
                .map(|region| RenderExprRegion {
                    span: region.span,
                    ops: own_region(&region.region),
                })
                .collect(),
            span: host.span,
        }),
        IrOp::For(for_op) => Op::For(For {
            binding: ForBinding {
                source: own_expr(&for_op.binding.source),
                value: own_expr(&for_op.binding.value),
                key: for_op.binding.key.as_ref().map(own_expr),
                index: for_op.binding.index.as_ref().map(own_expr),
            },
            host: for_op.host.as_ref().map(|host| {
                alloc::boxed::Box::new(HostFor {
                    left: String::from(host.left_text),
                    index: host.index.map(|index| String::from(index.name.as_str())),
                    key: host.key.as_ref().map(own_expr),
                    r#await: host.r#await,
                    empty: host.empty.as_ref().map(own_region),
                })
            }),
            ops: own_region(&for_op.region),
            span: for_op.span,
        }),
        IrOp::OriginalFor(for_op) => Op::OriginalFor(OriginalFor {
            node: for_op.id().node().index(),
            ops: own_region(&for_op.region),
            span: for_op.span,
        }),
        IrOp::Slot(slot) => Op::Slot(Slot {
            name: own_name(&slot.name),
            attributes: slot.attributes.iter().map(own_attribute).collect(),
            bindings: slot.bindings.iter().map(own_binding).collect(),
            fallback: own_region(&slot.fallback),
            span: slot.span,
        }),
    }
}

pub(super) fn own_name(name: &DynamicName<'_>) -> Name {
    match name {
        DynamicName::Static(text) => Name::Static(String::from(*text)),
        DynamicName::Dynamic(expr) => Name::Dynamic(own_expr(expr)),
    }
}

pub(super) fn own_attribute(attribute: &IrAttribute<'_>) -> Attribute {
    Attribute {
        name: String::from(attribute.name),
        value: attribute.value.map(String::from),
        span: attribute.span,
    }
}

fn count_op(op: &Op) -> u64 {
    ensure_sufficient_stack(|| count_op_guarded(op))
}

fn count_op_guarded(op: &Op) -> u64 {
    match op {
        Op::Element(element) => {
            1 + element.bindings.len() as u64 + element.children.iter().map(count_op).sum::<u64>()
        }
        Op::Component(component) => {
            1 + component.bindings.len() as u64
                + component.children.iter().map(count_op).sum::<u64>()
        }
        Op::Text(_) | Op::Interpolation(_) | Op::ChildValue(_) | Op::Comment(_) => 1,
        Op::If(if_op) => {
            1 + if_op
                .branches
                .iter()
                .flat_map(|branch| branch.ops.iter())
                .map(count_op)
                .sum::<u64>()
        }
        Op::For(for_op) => {
            let empty = for_op
                .host
                .iter()
                .flat_map(|host| host.empty.iter().flatten());
            1 + for_op.ops.iter().chain(empty).map(count_op).sum::<u64>()
        }
        Op::OriginalFor(for_op) => 1 + for_op.ops.iter().map(count_op).sum::<u64>(),
        Op::And(and) => 1 + and.ops.iter().map(count_op).sum::<u64>(),
        Op::RenderExpr(host) => {
            1 + host
                .regions
                .iter()
                .flat_map(|region| &region.ops)
                .map(count_op)
                .sum::<u64>()
        }
        Op::Slot(slot) => {
            1 + slot.bindings.len() as u64 + slot.fallback.iter().map(count_op).sum::<u64>()
        }
    }
}
