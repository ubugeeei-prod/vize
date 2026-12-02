//! The declared normalization of the TS-21 oracle.
//!
//! The oracle compares L2 folios of original and mutant as **full
//! normalized artifacts** — whole-document `Display`-mode prints, whole
//! value equality, never a substring (TS-13). `Display` is the
//! `folio-format.md` elision (every ` @s:e` span, line tails and
//! expression payloads alike, and nothing else), which is exactly the
//! quotient a byte-shifting mutation needs; the `ops=` header is
//! recomputed by the printer from the normalized tree. On top of that,
//! each mutator declares the *minimal* structural quotient its
//! justification licenses (`mutators.rs` for the arguments):
//!
//! - `sort_attrs` (reorder only): `attr` lines under one owner sort by
//!   name, then value — the canonical quotient by the permutation the
//!   mutator induces.
//!
//! The P2-15 `merge_text` and `condense` rules are **gone — the P2-9
//! ratchet**: installment 4 absorbed the text merge and the condense
//! into the lowering itself (`davinci/vize_l1_to_l2/src/lower/text.rs`),
//! so split/merge and whitespace mutants lower to the original's
//! artifact with no declared rule at all, exactly as the P2-15 record's
//! "left open" clause demanded ("turn them off and watch the suite stay
//! green"). Their sensitivity pins moved with them (`main.rs`): the
//! same real differences must survive the *lowering's* canonical
//! operations, no normalization involved.
//!
//! A normalization applied to both sides can only mask differences,
//! never invent one; the sensitivity pins in `main.rs` prove the
//! remaining quotient does not collapse real differences.

use vize_l0::String;
use vize_l0::dump::{Dump, Mode as DumpMode};
use vize_l2::dump::{
    Attribute as DumpAttribute, Binding as DumpBinding, Op as DumpOp, Page as L2Page,
};

/// Which structural rules a comparison applies (spans always elide).
#[derive(Debug, Clone, Copy, Default)]
pub struct Normalization {
    pub sort_attrs: bool,
}

impl Normalization {
    pub const REORDER: Self = Self { sort_attrs: true };
    /// Wrap, split/merge and whitespace mutants compare with no
    /// structural rule at all (span elision only) since the P2-9
    /// ratchet.
    pub const NONE: Self = Self { sort_attrs: false };
}

/// The full normalized artifact: apply `rules`, print `Display`.
pub fn normalized_display(folio: &L2Page, rules: Normalization) -> String {
    let mut folio = folio.clone();
    if rules.sort_attrs {
        walk_region(&mut folio.ops);
    }
    folio.print_to_string(DumpMode::Display)
}

fn walk_region(ops: &mut [DumpOp]) {
    for op in ops.iter_mut() {
        match op {
            DumpOp::Element(element) => {
                sort_attrs(&mut element.attributes);
                sort_binding_attrs(&mut element.bindings);
                walk_region(&mut element.children);
            }
            DumpOp::Component(component) => {
                sort_attrs(&mut component.attributes);
                sort_binding_attrs(&mut component.bindings);
                walk_region(&mut component.children);
            }
            DumpOp::If(if_op) => {
                for branch in &mut if_op.branches {
                    walk_region(&mut branch.ops);
                }
            }
            DumpOp::And(and) => walk_region(&mut and.ops),
            DumpOp::For(for_op) => walk_region(&mut for_op.ops),
            DumpOp::OriginalFor(for_op) => walk_region(&mut for_op.ops),
            DumpOp::RenderExpr(host) => {
                for region in &mut host.regions {
                    walk_region(&mut region.ops);
                }
            }
            DumpOp::Slot(slot) => {
                // The outlet's props surface (P2-9 series 5): static
                // slot props sort under the same reorder quotient as
                // element attributes.
                sort_attrs(&mut slot.attributes);
                sort_binding_attrs(&mut slot.bindings);
                walk_region(&mut slot.fallback);
            }
            DumpOp::Text(_)
            | DumpOp::Interpolation(_)
            | DumpOp::ChildValue(_)
            | DumpOp::Comment(_) => {}
        }
    }
}

fn sort_attrs(attrs: &mut [DumpAttribute]) {
    attrs.sort_by(|a, b| {
        (a.name.as_str(), a.value.as_deref()).cmp(&(b.name.as_str(), b.value.as_deref()))
    });
}

fn sort_binding_attrs(bindings: &mut [DumpBinding]) {
    for binding in bindings {
        if let DumpBinding::Model(model) = binding {
            sort_attrs(&mut model.attributes);
        }
    }
}

#[test]
fn reorder_quotient_reaches_lazy_roots_without_changing_the_host() {
    let page = L2Page::parse(
        r#"[l2-dump-v2]
ops=2

[l2-dump-v2.ops]
ui.render-expr js("f(<b z='2' a='1'/>)" @0:19) @0:19
  region @2:18
    ui.element b @2:18
      attr z="2" @5:10
      attr a="1" @11:16

"#,
    )
    .unwrap();
    assert_eq!(
        normalized_display(&page, Normalization::REORDER),
        r#"[l2-dump-v2]
ops=2

[l2-dump-v2.ops]
ui.render-expr js("f(<b z='2' a='1'/>)")
  region
    ui.element b
      attr a="1"
      attr z="2"

"#
    );
}
