//! L2 → DOM render-function emission (P2-11).
//!
//! The published home for the DOM backend. `vize_atelier_dom` calls this
//! module for normal DOM emission; it writes JS directly from L2 ops, without
//! relief codegen-nodes.
//!
//! This installment emits **static native HTML / SVG / MathML**, interpolations,
//! mixed text siblings, static-name `ui.bind`, static-name `ui.on`
//! (including event/key/option modifiers), native `ui.if`, **native
//! `ui.for`**, **object-spread `v-bind`** (`normalizeProps` /
//! `mergeProps`), **static-name components** (`resolveComponent` /
//! `createVNode` / `createBlock`), **object `v-on`** (`toHandlers`),
//! and **implicit default slots** (`withCtx` / `_: 1|2`, including text,
//! static-vnode hoists, static `ui.for` item blocks, named / scoped
//! `<template>` slots, `createSlots` for `v-if` / `v-for` slot
//! templates, **slot outlets** (`renderSlot` / `_: 3 FORWARDED`), and
//! Vue builtins (`Teleport` / `KeepAlive` / `Transition` / `Suspense`),
//! `<component :is>` (`resolveDynamicComponent`), and **template
//! fragments** (empty → `null`, multi-root / compound-root
//! `_Fragment` + `STABLE_FRAGMENT`), **`<template v-if>` /
//! `<template v-for>` fragments** (`STABLE_FRAGMENT` / unwrap after
//! hoist), **slot outlet same-name `:name` / `v-bind:name`**,
//! **object `v-on`** (`toHandlers(..., true)`), **`v-model`**
//! (native `withDirectives` + `vModelText`-family helpers; component
//! `modelValue` / `onUpdate:` product props), and **custom directives**
//! (`resolveDirective` + `_withDirectives`, merged with native
//! `v-model`, including dynamic component model arguments), **colon /
//! vnode-hook events** (`@update:…`,
//! `@vue:mounted`) including merged duplicate handlers, and
//! **destructured `v-for` aliases** (`({ id })`, `[a, b]`, defaults),
//! **`createSlots` + `v-slots`** (`...expr` on the `{ _: 2 }` base), and
//! **dynamic `v-if` keys** (`:key="expr"`), foreign namespace boundaries,
//! template refs, Vue 2 `.native` event sugar, static+dynamic `style`,
//! dynamic `v-on` keys, native-element `v-once` / `v-memo`, `v-html` /
//! `v-text`, ordinary template comments, `v-bind` modifiers, dynamic
//! `v-bind` keys / modifiers, and Vue 2 pipe filters legalized by
//! `legacy-sugar`, and **module mode**
//! ([`DomEmitOptions`]: `import { … } from "vue"` + `export function
//! render(_ctx, _cache)`, custom runtime module / global names), and
//! **`cache_handlers`** (`_cache[n] || (_cache[n] = …)` around a `v-on`
//! handler, guarded-and-forwarded when it is a reference, dropping the
//! handler from the patch flag; suppressed under `v-for` / slot params),
//! and **`scope_id`** (`<style scoped>`'s `"data-v-abc123": ""` pair on
//! every props object — inline, hoisted and component alike, and once as a
//! trailing `mergeProps` argument rather than per spread segment), and
//! experimental in-tag comments. `atelier_dom` selects this lane for supported
//! DOM compiles, including source-map requests whose maps are verified against
//! compatibility codegen. Compatibility codegen remains available only for
//! unsupported option surfaces.

mod annotations;
mod budget;
mod buf;
mod builtin;
mod cache_slots;
mod child_values;
mod children;
mod component;
mod constant_expr;
mod create_slots;
mod create_slots_walk;
mod cx;
mod directive;
mod dispatch;
mod dynamic_arg;
mod entity;
mod entry;
mod error;
mod filter;
mod flag;
mod for_bindings;
mod fragment;
mod helper;
mod helper_preference;
mod hoist;
mod html;
pub(crate) mod js;
mod js_comment;
mod links;
mod memo;
mod merge;
mod model;
mod model_key;
mod namespace;
mod on;
mod on_body;
mod on_dynamic;
mod on_typed;
mod once;
mod options;
mod outlet;
mod outlet_props;
mod patch;
mod prefix;
pub use for_bindings::{exceptional_for_binding_names, rewrite_for_alias_expressions};
mod props;
mod props_bind;
mod props_class;
mod props_dynamic;
mod props_object;
mod props_object_merge;
mod props_static;
mod props_value;
mod render_expr;
mod run;
mod slot_root;
mod slots;
mod static_cache;
#[cfg(test)]
mod string_literal_tests;
mod style;
mod style_carrier;
mod tpl;
mod transform_expr;
mod vfor;
mod vfor_item;
mod vif;
mod vnode;
mod vnode_children;
mod vnode_static;
mod vtext;

use alloc::vec::Vec as StdVec;
use vize_l0::String;
use vize_l0::id::NodeId;

use crate::write::NoLinks;
use vize_l0::side_table::SideTable;
use vize_l2::op::Namespace;
use vize_l2::scope::ScopeAnalysis;

use vize_l2::analysis::fragment_facts::{BranchFragments, LoopFragment};
use vize_l2::analysis::if_facts::IfAnalysis;
use vize_l2::analysis::pass_facts::L2Analyses;
use vize_l2::analysis::text_facts::TextParts;
use vize_l2::walk::PageWalk;

pub use self::budget::{
    DomEmitBudget, ObservedDomEmit, RecordedDomEmit, emit_dom_source_observed,
    emit_dom_source_observed_with_options, emit_dom_source_observed_with_options_captured,
    emit_dom_source_observed_with_options_captured_and_slot_scope,
    emit_dom_source_observed_with_options_captured_slot_scope_and_environment,
    emit_dom_source_observed_with_options_captured_slot_scope_environment_and_syntax,
    emit_dom_source_recorded_with_options_slot_scope_environment_and_syntax,
    emit_dom_source_strict_slots_observed_with_options, emit_dom_source_with_caps_observed,
    emit_dom_source_with_options_captured, emit_dom_source_with_options_captured_and_slot_scope,
    emit_dom_source_with_options_captured_slot_scope_and_environment,
    emit_dom_source_with_options_captured_slot_scope_environment_and_syntax,
};
#[cfg(any(test, feature = "legacy-differential"))]
pub use self::budget::{
    ObservedPatchAnalysisEmit, emit_dom_source_patch_facts_observed,
    emit_dom_source_patch_facts_observed_with_options,
};
use self::dispatch::{emit_for_item_call, emit_for_op, emit_if_branch_call, emit_if_op};
pub use self::entity::{
    decode_html_attribute_entities, decode_html_entities, decode_ssr_static_text,
};
pub use self::entry::{
    DomEmit, DomEmitSections, emit_dom_source, emit_dom_source_strict_slots_with_options,
    emit_dom_source_with_caps, emit_dom_source_with_options,
};
pub use self::error::{EmitError, UnsupportedReason, UnsupportedRefusal};
pub use self::helper::RuntimeHelpers;
#[doc(hidden)]
pub use self::js::parse_rejected_expression_is_raw_js;
pub use self::options::ReactiveRead;
pub use self::options::{BindingKind, BindingTable, DomEmitMode, DomEmitOptions};
pub use self::run::{
    DomEmitAliases, DomEmitWithImports, DomHelperAlias, DomRuntimeImport, DomRuntimeSource,
    RecordedDomEmitWithImports, SlotProbeAliases, canonical_dom_helpers, emit_dom,
    emit_dom_recorded_with_imports, emit_dom_recorded_with_options, emit_dom_with_imports,
    emit_dom_with_options, supported_dom_helper_aliases,
};
pub use self::transform_expr::{
    TransformContent, TransformExpressions, TransformRefusal, TransformScopeMark, TransformedExpr,
    decode_template_entities,
};

/// Per-emit numbering + helper buffer. Page-order ids re-derive the
/// same arithmetic the L2 passes use so compound text facts resolve.
struct EmitCx<'facts, L = NoLinks> {
    buf: buf::LinkedBuf<L>,
    source: &'facts str,
    facts: &'facts L2Analyses,
    texts: &'facts SideTable<TextParts>,
    if_facts: &'facts SideTable<IfAnalysis>,
    scopes: &'facts SideTable<ScopeAnalysis>,
    wrappers: &'facts SideTable<BranchFragments>,
    for_wrappers: &'facts SideTable<LoopFragment>,
    patch_facts: patch::PatchAnalysisTable,
    walk: PageWalk,
    scope_names: StdVec<String>,
    /// Sibling `v-if` chains share one counter; nested chains reset.
    if_branch_key: u32,
    /// `v-once` / `v-memo` cache slots are numbered in render-order,
    /// sharing the function-level `_cache` array like the shipped lane.
    once_cache_index: u32,
    /// Static children nested inside `v-once` follow shipped one-shot hoists.
    once_depth: u32,
    /// Slot objects inside `v-for` carry `_: 2 /* DYNAMIC */`.
    in_v_for: bool,
    /// Emission is inside a `v-for` render-list item that was lowered from
    /// a `v-if` branch, where descendant hoists stay inline like the shipped lane.
    conditional_v_for_item: bool,
    /// The next array child is the single component child of a lowered
    /// `<template v-for>` item; its root props inherit the old item-root hoist.
    template_for_item_single_root: bool,
    /// Page-order id for the component currently claiming
    /// `template_for_item_single_root`.
    template_for_item_root_id: Option<NodeId>,
    /// The current branch root was unwrapped from `<template v-if>`.
    template_if_branch_root: bool,
    /// The node about to be emitted is the lone child of a conditional
    /// `createSlots` entry: the shipped hoist walk treats it as the branch
    /// root and hoists neither it nor its props (P3-17).
    slot_if_branch_root: bool,
    /// The current `v-for` branch root came from an authored `<template v-if>`.
    template_if_for_branch_root: bool,
    /// A native root unwrapped from `<template v-for>` drops an authored
    /// child key unless the key was authored on the template wrapper.
    suppress_template_for_child_key: bool,
    /// `v-for + v-memo` uses Vue's special `_cached` callback shape, so
    /// the item emitter must skip the ordinary `_withMemo` wrapper.
    skip_memo: bool,
    /// The props being emitted belong to a component, which receives a
    /// method handler uncached (vuejs/core#1541).
    component_props: bool,
    /// Nested components inside a scoped `withCtx` treat forwarded
    /// outlets as `_: 2` + `DYNAMIC_SLOTS` (Vue `has_slot_params`).
    slot_param_depth: u32,
    /// Legacy `hoist_static_vnodes` recursion state. Directive/component/branch
    /// roots stay inline, but descendants may still become hoisted static VNodes.
    hoist_static_vnodes: bool,
    /// Transition/BaseTransition slots keep keyed native roots as block VNodes.
    transition_slot_root: bool,
    /// The shipped lane caches static child vnodes only after transform
    /// produced at least one root hoist.
    static_cache: bool,
    /// Current native parent namespace. DOM runtime namespace inference
    /// depends on SVG/MathML boundaries staying block-local while same-namespace
    /// descendants remain inline VNodes.
    parent_ns: Namespace,
    /// `prefix_identifiers`: expressions go through [`prefix`] on their
    /// way out instead of being pushed verbatim.
    prefix_identifiers: bool,
    /// Child values cannot use a statically collected block child list.
    untracked_children: bool,
    /// Lazy JSX callback returns preserve authored child array entries.
    lazy_render_children: bool,
    /// A runtime `class` follows `createVNode`: only truthy non-strings normalize.
    runtime_class: bool,
    /// A key holding a backslash has been written. A dynamic prop name is
    /// written only after its element's props object spelled it as a key, so
    /// the dynamic-props arrays look at names only once this is set.
    escape_names: bool,
    /// `hoist_static`: static props and static VNode declarations are emitted
    /// only when the public transform option enabled them.
    hoist_static: bool,
    /// The shipped lane's `is_ts`: expressions are type-erased first.
    is_ts: bool,
    /// The SFC module selector refuses malformed slot params before assembly.
    strict_slot_params: bool,
    /// The shipped lane's `cache_handlers`.
    cache_handlers: bool,
    /// Whether development-only codegen hints should be retained.
    development: bool,
    /// Scoped-style attr that only module-level static VNode hoists bake into
    /// props; runtime VNodes rely on Vue's current scope id.
    hoisted_scope_id: Option<&'facts str>,
    /// The shipped lane's `scope_id`, emitted as the trailing props pair.
    scope_id: Option<&'facts str>,
    no_slotted: bool,
    /// `CodegenContext::skip_scope_id`: inside a `mergeProps` call the scope
    /// pair is emitted once as a trailing argument, never per segment.
    skip_scope_id: bool,
    /// `(digit offset in `buf.code`, ordering key, slot number)` for
    /// every `_cache` index written so far. The shipped codegen takes a
    /// slot when it *reaches* the construct, so the ordering key is where
    /// that construct starts — the same place for every shape but
    /// `withMemo`, whose slot number prints after the body it wraps. Slot
    /// bodies here are rendered in source order, which is what the
    /// `_hoisted_N` numbering needs (the shipped lane assigns *those* in
    /// the transform), so the sites are recorded and the numbering is
    /// re-derived once the printed order is known.
    cache_sites: StdVec<(usize, usize, u32)>,
    /// The op-visit count at which prefixing first needed `_unref`
    /// (`u32::MAX`: never) — where the transform would register it.
    used_unref: core::cell::Cell<u32>,
    used_is_ref: core::cell::Cell<(u32, bool)>,
    /// The shipped lane's `component_name`, for the self-reference flag
    /// on `resolveComponent`.
    component_name: Option<&'facts str>,
    /// The transform scope and codegen slot params the prefixer consults.
    scope: prefix::PrefixScope<'facts>,
}

#[doc(hidden)]
pub use budget::{
    SurfacePreflight, emit_dom_source_with_preflight,
    emit_dom_source_with_preflight_and_environment,
    emit_dom_source_with_preflight_environment_and_syntax,
};
