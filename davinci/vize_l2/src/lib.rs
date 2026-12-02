//! L2 - the Davinci semantic IR (codename Disegno): the pivot stage and the
//! primary consumer surface.
//!
//! # Start here
//!
//! - IR: [`L2Ir`], one native file: the sealed template artifact plus the
//!   script facts (bindings, references, units).
//! - Entry: built by `vize_l1_to_l2::lower_sfc_native(allocator, source, options)`
//!   from an `L1Ir`; this crate defines the IR and its queries, not a producer.
//! - Next level: `vize_l2_to_l3::lower_ir(allocator, &l2ir)` builds a `vize_l3::L3Ir`.
//! - The DOM and SSR compile paths still read `artifact::L2TemplateParts`
//!   through `vize_l1_to_l2::Lowered` instead of an `L2Ir`
//!   (`docs/davinci/decisions/2026-11-24-level-ir-names.md`).
//!
//! **Experimental:** the stage API may change in any alpha release; record
//! intentional breaking changes in the release notes.
//!
//! Named after Leonardo's *disegno*: the drawing that carries the idea,
//! independent of the material it is later executed in.
//!
//! L2 is the normalized, input-neutral representation of UI semantics
//! (`docs/davinci/architecture.md`, "L2 — Disegno"). Vue templates, JSX and
//! pug all lower into the same [`op`] family; whatever is genuinely
//! Vue-specific stays a `vue.*` dialect op instead of shaping the core.
//! The Vue template lowering into this family is `vize_l1_to_l2` (codename
//! Ricalco; P2-8); this crate holds the type family, its folio
//! page, the invariants that are enforceable by construction, and the verifier
//! for the ones that are not:
//!
//! - [`op`] — the op enums ([`op::Op`], [`op::BindingOp`]) and their payload
//!   types, arena-resident and **`Drop`-free by construction** through
//!   `vize_l0::{Box, Vec}` (whose const assertion rejects `Drop`
//!   payloads; P1-10 measured it catching two real violations).
//! - [`expr`] — [`expr::ExprRef`], the expression reference: retained JS
//!   AST, foreign dialect (type-only until phase 6), or the classified
//!   escape with pessimal documented semantics (P2-5b's decision; record
//!   in `docs/davinci/plan/phase-2-records/p2-5b.md`).
//! - [`dump`] — [`crate::dump::Page`], the L2 stage dump
//!   (`docs/davinci/plan/folio-format.md`, "Disegno page").
//! - [`verify`] — the between-pass invariant checks (P2-6), debug/CI only:
//!   local in the GHC `-dcore-lint` sense, and never in a release build.
//! - [`scope`] / [`provenance`] — the side-table vocabulary lowerings
//!   attach beside the tree (P2-8): hygiene scope tags on
//!   binding-introducing ops, and before/after provenance records that
//!   survive failure. Neutral types here so every input dialect's lowering
//!   (Vue today, JSX at P2-16) speaks the same facts.
//! - [`analysis`] — backend-neutral computations and canonical fact schemas
//!   over L2 control and retained expressions. Dialect lowering crates may
//!   adapt their transitional owners to these analyses without owning the
//!   product vocabulary.
//! - [`framework`] — framework meaning of script code (Vue macros), read by
//!   L1→L2, L3, L4 and the products; core modules never import it.
//! - [`query`] — [`query::Model`], the one semantic query surface products
//!   read: position, resolution and scope chain over a completed File.
//!
//! The crate is `no_std + alloc` from birth so L2 artifacts print and parse
//! on any target (wasm32-wasip2 included; P2-14 makes that lane required).

#![no_std]

extern crate alloc;

pub mod analysis;
pub mod artifact;
pub mod component;
pub mod dialect;
pub mod dump;
pub mod expr;
pub mod file;
pub mod framework;
pub mod lang;
pub mod op;
pub mod provenance;
pub mod query;
pub mod registry;
pub mod resolution;
pub mod scope;
pub mod summary;
pub mod verify;
pub mod walk;

#[cfg(feature = "module-ir")]
pub mod module;

/// Source-bound Vue/JS file semantics and its canonical component region.
pub use file::L2Ir;
/// Genuine borrowed original-region authority from an immutable lower owner.
pub use lang::tsrx::OriginalRegion;

#[cfg(feature = "expanded-css")]
pub mod style;
