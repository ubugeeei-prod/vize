//! The `v-model` pass: the P2-9 port of the element family's one
//! remaining transform-time behaviour — the live lane's model
//! validation in `crates/vize_atelier_core/src/lane/element.rs`
//! (`process_element_props`; the old step files of the family measured
//! **dead** in the shipped lane, the installment-4 pattern again).
//!
//! # What survived the port, and where the rest went
//!
//! - **Absorbed by lowering (P2-8):** the `ui.model` contract itself
//!   (read/write pair, argument name position, element kind and
//!   modifiers as attributes), and the `VModelNoExpression` diagnostic.
//! - **DOM realization (P2-11):** everything the live lane *generates* —
//!   the component `modelValue`/`onUpdate:` product props, the native
//!   update handler, `vModelText`-family helper selection, modifier
//!   objects. The L2 contract never expands in L2 (`op/model.rs`).
//! - **The pass body (here):** the two validations the live lane runs
//!   unconditionally before expanding, with relief's exact wording:
//!   `VModelOnScope` — the model value must not be an iteration or
//!   slot-scope binding — and `VModelArgOnElement` — a plain element's
//!   model takes no argument (the default dialect; the JSX-compat
//!   static-argument allowance is that lane's option, not this pass's).
//!
//! # The scope environment (hygiene consumption, third form)
//!
//! The legacy check is `ctx.is_in_scope(value_exp)`: whole trimmed text
//! against the alias **texts** of enclosing `v-for` scopes and the
//! enumerated prop names of enclosing `v-slot` scopes. The pass mirrors
//! it structurally: a `ui.for` region opens a frame holding its
//! value/key/index source texts (exactly what `enter_v_for_scope`
//! registers; a destructuring text also declares the names it binds,
//! enumerated only when a model's read is spelled in it, as Vue's
//! `addIdentifiers` registers them), and a slot carrier (component,
//! or `template` element, with children and a params-bearing
//! `ui.slot-content`) opens a frame over its children holding the
//! params' simple-identifier name, or its destructuring pattern. A
//! pattern frame declares every name the params' parameter goal binds —
//! nested, default-valued and rest positions alike, as Vue's
//! `trackSlotScopes` registers them — enumerated by the lowering's own
//! parameter walk ([`crate::lower::visit_bindings`], the one-scanner rule,
//! #4365). The parse runs only for a model whose read the pattern spells,
//! so a template without such a model pays nothing.
//!
//! # Classification (the review point)
//!
//! **`MandatoryDiagnostic`, barrier** — the series' **first** diagnostic
//! kind, and the measured answer to "one pass or several" for the
//! element family: `v-bind`/`v-on` carry **zero** transform-time
//! behaviour in the live lane (their work is all codegen — realization),
//! so their port is entirely lowering; what is left of the family is
//! exactly these diagnostics.
//!
//! - *Why mandatory:* both errors are user-visible at every tier — the
//!   live lane validates unconditionally; skipping loses them.
//! - *Why `MandatoryDiagnostic` and not `MandatoryLowering`:* the pass
//!   canonicalizes nothing and mutates nothing — the artifact and every
//!   fact the lowering published are byte-identical across it; its
//!   whole product is the two diagnostics plus [`ModelAnalysis`], the
//!   record of which models failed (the legacy lane *removes* invalid
//!   models from its tree — a binding op cannot leave the L2 surface
//!   without shifting every page-order id, so the fault fact is the
//!   removal's preserving twin). The diagnostic kind's literal
//!   definition finally fits, after three installments of the recorded
//!   preserving-mandatory tension on the lowering side.
//! - *Why barrier:* law 1 (mandatory passes never fuse — enforced at
//!   construction), and independently the scope environment is
//!   ancestor-context a fused single visit does not carry.
//! - `Preserved::ALL`: nothing moves.
//!
//! # Facts and accounting
//!
//! The pass drives its own shaped recursion over the shared
//! [`super::walk::PageWalk`] (the environment is call-stack scoped), and
//! asserts the re-derived count against the lowering's minted accounting
//! on every run. [`ModelAnalysis`] is keyed by the `ui.model` binding op's
//! page-order id, sparse: entries exist only for faulted models. Every
//! diagnostic leaves provenance (`error.v-model-on-scope` /
//! `error.v-model-arg-on-element`).

use alloc::vec::Vec as StdVec;

use vize_l0::Allocator;
use vize_l0::diag::Diagnostic;
use vize_l0::pass::{Fusability, PassDesc, PassKind, Preserved};
use vize_l0::side_table::SideTable;
use vize_l0::{String, ensure_sufficient_stack};
pub use vize_l2::analysis::model_facts::{ModelAnalysis, ModelFault};
use vize_l2::expr::ExprRef;
use vize_l2::op::{BindingOp, Op};
use vize_l2::provenance::ProvenanceSink;

use super::walk::{PageWalk, assert_accounting};
use crate::lower::Lowered;
use vize_l2::artifact::L2TemplateParts;

mod check;
use check::check_model;

/// The pass name in pipeline strings and folio pages.
pub const NAME: &str = "v-model";

/// The on-scope message, byte-identical to relief's
/// `ErrorCode::VModelOnScope` (pinned in the `vize_atelier_core`
/// differential suite, which owns the relief edge).
pub const ON_SCOPE_MESSAGE: &str = "v-model cannot be used on v-for or v-slot scope variables.";

/// See [`ON_SCOPE_MESSAGE`]; relief's `ErrorCode::VModelArgOnElement`.
pub const ARG_ON_ELEMENT_MESSAGE: &str = "v-model argument is not supported on plain elements.";

/// The pass description — classification reasoning in the module docs.
pub const DESC: PassDesc = PassDesc::new(
    NAME,
    PassKind::MandatoryDiagnostic,
    Fusability::Barrier,
    // The pass touches nothing: diagnostics and facts beside the tree.
    Preserved::ALL,
);

/// Run the pass over `lowered`.
///
/// One shaped page-order recursion carrying the scope environment;
/// diagnostics and provenance append to `lowered`'s own channels, the
/// tree is untouched.
///
/// # Panics
///
/// Panics when the re-derived page-order count disagrees with the
/// lowering's minted accounting — a compiler bug by the id law, never an
/// input property.
#[must_use]
pub fn run(lowered: &mut Lowered<'_, impl ProvenanceSink>) -> SideTable<ModelAnalysis> {
    let Lowered {
        allocator,
        artifact: L2TemplateParts {
            root, provenance, ..
        },
        op_count,
        diagnostics,
        ..
    } = lowered;
    let mut channels = Channels {
        allocator,
        diagnostics,
        provenance,
        facts: SideTable::new(),
    };
    let mut walk = PageWalk::new();
    let mut env: StdVec<ScopeName<'_>> = StdVec::new();
    region(&mut walk, &mut channels, &mut env, &root.ops);
    assert_accounting(&walk, *op_count, NAME);
    channels.facts
}

pub(super) struct Channels<'l, P> {
    /// The compile arena, for a pattern frame's on-demand parameter parse.
    pub(super) allocator: &'l Allocator,
    pub(super) diagnostics: &'l mut StdVec<Diagnostic>,
    pub(super) provenance: &'l mut P,
    pub(super) facts: SideTable<ModelAnalysis>,
}

fn region<'a>(
    walk: &mut PageWalk,
    channels: &mut Channels<'_, impl ProvenanceSink>,
    env: &mut StdVec<ScopeName<'a>>,
    ops: &[Op<'a>],
) {
    ensure_sufficient_stack(|| region_guarded(walk, channels, env, ops));
}

fn region_guarded<'a>(
    walk: &mut PageWalk,
    channels: &mut Channels<'_, impl ProvenanceSink>,
    env: &mut StdVec<ScopeName<'a>>,
    ops: &[Op<'a>],
) {
    for op in ops {
        visit(walk, channels, env, op);
    }
}

fn visit<'a>(
    walk: &mut PageWalk,
    channels: &mut Channels<'_, impl ProvenanceSink>,
    env: &mut StdVec<ScopeName<'a>>,
    op: &Op<'a>,
) {
    let id = walk.mint();
    let _ = id;
    match op {
        Op::Element(element) => {
            let slot_name = owner_bindings(walk, channels, env, &element.bindings);
            let scoped = element.tag == "template" && !element.children.ops.is_empty();
            with_slot_scope(env, scoped.then_some(slot_name).flatten(), |env| {
                region(walk, channels, env, &element.children.ops);
            });
        }
        Op::Component(component) => {
            walk.skip_callee(&component.callee);
            let slot_name = owner_bindings(walk, channels, env, &component.bindings);
            let scoped = !component.children.ops.is_empty();
            with_slot_scope(env, scoped.then_some(slot_name).flatten(), |env| {
                region(walk, channels, env, &component.children.ops);
            });
        }
        Op::Text(_)
        | Op::Interpolation(_)
        | Op::ChildValue(_)
        | Op::SlotProbeLate(_)
        | Op::SlotProbeOnce(_)
        | Op::Comment(_) => {}
        Op::RenderExpr(host)
        | Op::RenderSlotProbeOnce(host)
        | Op::DefaultSlotValue(host)
        | Op::SlotObjectProperties(host) => {
            for part in &host.regions {
                region(walk, channels, env, &part.region.ops);
            }
        }
        Op::If(if_op) => {
            for branch in if_op.branches.iter() {
                region(walk, channels, env, &branch.region.ops);
            }
        }
        Op::And(and) => region(walk, channels, env, &and.region.ops),
        Op::For(for_op) => {
            // The legacy `enter_v_for_scope` registers the alias texts
            // (value even when it is a pattern; key and index when
            // authored) — mirrored as texts; `check` enumerates a
            // destructuring text lazily, so this arm stays unchanged.
            let before = env.len();
            let value = for_op.binding.value.source();
            if !value.is_empty() {
                env.push(ScopeName::Text(String::from(value)));
            }
            for expr in [&for_op.binding.key, &for_op.binding.index]
                .into_iter()
                .flatten()
            {
                env.push(ScopeName::Text(String::from(expr.source())));
            }
            region(walk, channels, env, &for_op.region.ops);
            env.truncate(before);
            if let Some(empty) = for_op.empty_region() {
                region(walk, channels, env, &empty.ops);
            }
        }
        Op::OriginalFor(for_op) => {
            // Alias facts live in the original File, not in neutral expression texts.
            region(walk, channels, env, &for_op.region.ops);
        }
        Op::Slot(slot) => {
            // Outlets never carry `ui.model` (the lowering rejects the
            // spelling), and the legacy lane opens no slot scope on
            // them; the bindings only mint their ids here.
            for _ in slot.bindings.iter() {
                let _ = walk.mint();
            }
            region(walk, channels, env, &slot.fallback.ops);
        }
    }
}

/// One frame entry of the scope environment.
pub(super) enum ScopeName<'a> {
    /// A `v-for` alias text, or a simple-identifier slot-props name. A
    /// destructuring alias text is enumerated on demand like a pattern.
    Text(String),
    /// A destructuring slot-props pattern, enumerated on demand.
    Pattern(&'a str),
}

/// Mint an owner's binding ids in page order, validate its models, and
/// return the slot scope its first params-bearing `ui.slot-content`
/// would open over the owner's children (the legacy
/// `enter_v_slot_scope_if_needed` reads the first `v-slot` only).
fn owner_bindings<'a>(
    walk: &mut PageWalk,
    channels: &mut Channels<'_, impl ProvenanceSink>,
    env: &StdVec<ScopeName<'a>>,
    bindings: &[BindingOp<'a>],
) -> Option<ScopeName<'a>> {
    let mut slot_name: Option<Option<ScopeName<'a>>> = None;
    for binding in bindings {
        let id = walk.mint();
        match binding {
            BindingOp::Model(model) => check_model(channels, env, id, model),
            BindingOp::SlotContent(content) => {
                if slot_name.is_none() {
                    slot_name = Some(content.params.as_ref().and_then(slot_scope));
                }
            }
            BindingOp::Bind(_)
            | BindingOp::On(_)
            | BindingOp::VueDirective(_)
            | BindingOp::SlotsObject(_)
            | BindingOp::VueCssBind(_)
            | BindingOp::VueSync(_)
            | BindingOp::VueSlotScope(_)
            | BindingOp::VueOnce(_)
            | BindingOp::VueMemo(_)
            | BindingOp::VueShow(_)
            | BindingOp::VueHtml(_)
            | BindingOp::VueText(_)
            | BindingOp::VueCloak(_) => {}
        }
    }
    slot_name.flatten()
}

/// The scope a params position opens: its simple identifier, or its
/// pattern text. A foreign dialect's params stay unenumerated.
fn slot_scope<'a>(params: &ExprRef<'a>) -> Option<ScopeName<'a>> {
    if let Some(name) = crate::lower::simple_identifier(params) {
        return Some(ScopeName::Text(String::from(name)));
    }
    match params {
        ExprRef::Foreign(_) => None,
        ExprRef::Js(_) | ExprRef::Filter(_) | ExprRef::Opaque(_) => {
            Some(ScopeName::Pattern(params.source()))
        }
    }
}

/// Push a slot scope around `body` when one applies.
fn with_slot_scope<'a>(
    env: &mut StdVec<ScopeName<'a>>,
    name: Option<ScopeName<'a>>,
    body: impl FnOnce(&mut StdVec<ScopeName<'a>>),
) {
    match name {
        Some(name) => {
            env.push(name);
            body(env);
            env.pop();
        }
        None => body(env),
    }
}
