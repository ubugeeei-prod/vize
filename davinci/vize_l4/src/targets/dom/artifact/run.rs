//! The L2 → DOM emit driver: option validation, [`EmitCx`] construction,
//! preamble assembly and the render-function body.
//!
//! Split out of `emit.rs` so the module root stays the capability index
//! and the type declarations; nothing here is new behaviour.

use alloc::vec::Vec as StdVec;
use vize_l0::diag::{Severity, Stage};
use vize_l2::op::Namespace;

use vize_l1_to_l2::lower::Lowered;
use vize_l2::analysis::pass_facts::L2Analyses;
use vize_l2::walk::PageWalk;

use super::buf::{AuthoredRecorded, Buf, DomLinks, DomRecorded, LinkedBuf};
use super::fragment::emit_root;
use super::helper::Helper;
use super::{
    DomEmit, DomEmitOptions, DomEmitSections, EmitCx, EmitError, RecordedDomEmit,
    UnsupportedReason, cache_slots, component, directive, filter, fragment, helper_preference,
    prefix, static_cache,
};
use crate::write::NoLinks;
use vize_l2::op::Region;

pub(super) struct DomEmitObservation {
    pub(super) emit: DomEmit,
    pub(super) emit_visits: u32,
    #[cfg(any(test, feature = "legacy-differential"))]
    pub(super) patch_fact_entries: usize,
}

/// Emit a DOM render function from an already-lowered (and typically
/// transformed) L2 artifact under the shipped default options. `facts`
/// is the transform product compounds compile from.
pub fn emit_dom<P>(lowered: &Lowered<'_, P>, facts: &L2Analyses) -> Result<DomEmit, EmitError> {
    emit_dom_with_options(lowered, facts, &DomEmitOptions::DEFAULT)
}

/// [`emit_dom`] under explicit [`DomEmitOptions`].
pub fn emit_dom_with_options<'f, P>(
    lowered: &'f Lowered<'_, P>,
    facts: &'f L2Analyses,
    options: &DomEmitOptions<'f>,
) -> Result<DomEmit, EmitError> {
    emit_dom_with_emit_budget(lowered, facts, options).map(|(emit, _)| emit)
}

/// Record the same already-lowered emission without parsing or lowering again.
#[cold]
#[inline(never)]
pub(crate) fn emit_dom_recorded_with_options<'f, P>(
    lowered: &'f Lowered<'_, P>,
    facts: &'f L2Analyses,
    options: &DomEmitOptions<'f>,
) -> Result<RecordedDomEmit, EmitError> {
    let mut recorded = AuthoredRecorded::default();
    let observed =
        emit_dom_observed_into(lowered, facts, options, false, false, true, &mut recorded)?;
    let (links, composed) = recorded.into_parts();
    Ok(RecordedDomEmit {
        emit: observed.emit,
        links: links.into_links(),
        composed,
        budget: None,
    })
}

pub(super) fn emit_dom_with_emit_budget<'f, P>(
    lowered: &'f Lowered<'_, P>,
    facts: &'f L2Analyses,
    options: &DomEmitOptions<'f>,
) -> Result<(DomEmit, u32), EmitError> {
    emit_dom_observed(lowered, facts, options, false, false, true)
        .map(|observed| (observed.emit, observed.emit_visits))
}

pub(super) fn emit_dom_observed<'f, P>(
    lowered: &'f Lowered<'_, P>,
    facts: &'f L2Analyses,
    options: &DomEmitOptions<'f>,
    strict_slot_params: bool,
    no_slotted: bool,
    development: bool,
) -> Result<DomEmitObservation, EmitError> {
    emit_dom_observed_into(
        lowered,
        facts,
        options,
        strict_slot_params,
        no_slotted,
        development,
        &mut NoLinks,
    )
}

/// The emitter's entry points the render function calls, per sink. Each
/// sink implements them with ordinary functions here, so the emitter behind
/// them is compiled in this crate, once per sink, and a non-recording emit
/// reaches the same code it always did.
pub(super) trait EmitBody: DomLinks {
    /// The template root as resolved component names need it: only a
    /// recording sink links them to their first use.
    type Root<'r>: Copy;

    fn root<'r>(root: &'r Region<'r>) -> Self::Root<'r>;

    fn emit_root(cx: &mut EmitCx<'_, Self>, root: &Region<'_>) -> Result<(), EmitError>;
    fn component_resolves(cx: &mut EmitCx<'_, Self>, names: &[&str], root: Self::Root<'_>) -> bool;
    fn directive_resolves(cx: &mut EmitCx<'_, Self>, names: &[&str]) -> bool;
    fn filter_resolves(cx: &mut EmitCx<'_, Self>, names: &[vize_l0::String]);
    fn renumber(cx: &mut EmitCx<'_, Self>);
}

impl EmitBody for NoLinks {
    type Root<'r> = ();

    #[inline(always)]
    fn root<'r>(_root: &'r Region<'r>) {}

    fn emit_root(cx: &mut EmitCx<'_, Self>, root: &Region<'_>) -> Result<(), EmitError> {
        emit_root(cx, root)
    }

    fn component_resolves(cx: &mut EmitCx<'_, Self>, names: &[&str], (): ()) -> bool {
        component::emit_resolves(cx, names)
    }

    fn directive_resolves(cx: &mut EmitCx<'_, Self>, names: &[&str]) -> bool {
        directive::emit_resolves(cx, names)
    }

    fn filter_resolves(cx: &mut EmitCx<'_, Self>, names: &[vize_l0::String]) {
        filter::emit_resolves(cx, names);
    }

    fn renumber(cx: &mut EmitCx<'_, Self>) {
        cache_slots::renumber(cx);
    }
}

impl EmitBody for DomRecorded {
    type Root<'r> = &'r Region<'r>;

    #[inline]
    fn root<'r>(root: &'r Region<'r>) -> &'r Region<'r> {
        root
    }

    #[inline]
    fn emit_root(cx: &mut EmitCx<'_, Self>, root: &Region<'_>) -> Result<(), EmitError> {
        let source = cx.source;
        cx.buf.links_mut().collect_loops(source, root);
        emit_root(cx, root)
    }

    #[inline]
    fn component_resolves(cx: &mut EmitCx<'_, Self>, names: &[&str], root: &Region<'_>) -> bool {
        component::emit_resolves_linked(cx, names, root)
    }

    #[inline]
    fn directive_resolves(cx: &mut EmitCx<'_, Self>, names: &[&str]) -> bool {
        directive::emit_resolves(cx, names)
    }

    #[inline]
    fn filter_resolves(cx: &mut EmitCx<'_, Self>, names: &[vize_l0::String]) {
        filter::emit_resolves(cx, names);
    }

    #[inline]
    fn renumber(cx: &mut EmitCx<'_, Self>) {
        cache_slots::renumber(cx);
    }
}

/// [`emit_dom_observed`] with the render code's template links put in
/// `recorded`: an out-parameter, so a sink that keeps none does not move the
/// observation to pair it with nothing. Inlined into its callers so the
/// non-recording render function is the one [`emit_dom_observed`] always
/// compiled to.
#[inline(always)]
pub(super) fn emit_dom_observed_into<'f, P, L: EmitBody>(
    lowered: &'f Lowered<'_, P>,
    facts: &'f L2Analyses,
    options: &DomEmitOptions<'f>,
    strict_slot_params: bool,
    no_slotted: bool,
    development: bool,
    recorded: &mut L,
) -> Result<DomEmitObservation, EmitError> {
    if options.is_ts && !cfg!(feature = "typescript") {
        return Err(EmitError::unsupported(
            UnsupportedReason::TypeScriptLaneUnavailable,
        ));
    }
    if lowered.diagnostics.iter().any(|diagnostic| {
        diagnostic.severity() == Severity::Error
            && !(options.prefix_identifiers
                && diagnostic.stage == Stage::Semantic
                && diagnostic.message.as_str() == vize_l1_to_l2::lower::SAME_KEY_MESSAGE
                && diagnostic
                    .exemption()
                    .is_some_and(|exemption| vize_l1_to_l2::exemptions::LOWERING.eq(exemption)))
    }) {
        return Err(EmitError::Diagnostics);
    }
    // `static_cache = inline || !hoists.is_empty()`, with `hoists` empty
    // when `hoist_static` disables the transform's static hoist pass. The
    // shipped hoist pass also excludes component props under a hoisted scope
    // id, so those props cannot enable child vnode caching in scoped SFCs.
    let static_cache = options.inline
        || (options.hoist_static
            && static_cache::enabled(
                &lowered.artifact.root,
                facts,
                &lowered.artifact.branch_fragments,
                options.hoisted_scope_id.is_none(),
            ));
    let mut cx = EmitCx {
        buf: LinkedBuf::<L>::new(Buf::new(options.inline)),
        source: lowered.artifact.source,
        facts,
        texts: &lowered.artifact.texts,
        if_facts: &lowered.artifact.if_facts,
        scopes: &lowered.artifact.scopes,
        wrappers: &lowered.artifact.branch_fragments,
        for_wrappers: &lowered.artifact.loop_fragments,
        patch_facts: super::patch::PatchAnalysisTable::new(),
        walk: PageWalk::new(),
        scope_names: StdVec::new(),
        if_branch_key: 0,
        once_cache_index: 0,
        once_depth: 0,
        in_v_for: false,
        conditional_v_for_item: false,
        template_for_item_single_root: false,
        template_for_item_root_id: None,
        template_if_branch_root: false,
        slot_if_branch_root: false,
        template_if_for_branch_root: false,
        suppress_template_for_child_key: false,
        skip_memo: false,
        component_props: false,
        slot_param_depth: 0,
        hoist_static_vnodes: false,
        transition_slot_root: false,
        static_cache,
        parent_ns: Namespace::Html,
        prefix_identifiers: options.prefix_identifiers,
        untracked_children: lowered.artifact.features.has_child_values(),
        runtime_class: lowered.artifact.features.has_runtime_class_bindings(),
        escape_names: false,
        hoist_static: options.hoist_static,
        is_ts: options.is_ts,
        strict_slot_params,
        cache_handlers: options.cache_handlers,
        development,
        hoisted_scope_id: options.hoisted_scope_id,
        scope_id: options.scope_id,
        no_slotted,
        skip_scope_id: false,
        cache_sites: StdVec::new(),
        used_unref: core::cell::Cell::new(u32::MAX),
        used_is_ref: core::cell::Cell::new((u32::MAX, false)),
        component_name: options.component_name,
        scope: prefix::PrefixScope::new(
            options.bindings,
            options.prefix_identifiers,
            options.is_ts,
            options.inline,
        ),
    };
    cx.scope.enable_vdom_setup_writes();
    let filters = &facts.filters.names;
    if facts.filters.resolve_before_components {
        cx.buf.prefer(Helper::ResolveFilter);
    }
    let mut helper_walk = PageWalk::new();
    let prefer_cx = helper_preference::PreferCx {
        source: lowered.artifact.source,
        facts,
        texts: &lowered.artifact.texts,
        for_wrappers: &lowered.artifact.loop_fragments,
        bindings: options.bindings,
        inline: options.inline,
        authored_eager_unref: core::cell::Cell::new(u32::MAX),
        authored_for: core::cell::Cell::new(u32::MAX),
        first_for_source_unref: core::cell::Cell::new(false),
        early_transition_slot_for: core::cell::Cell::new(false),
    };
    let assets = helper_preference::prefer_helpers(
        &mut cx.buf,
        &prefer_cx,
        &mut helper_walk,
        &lowered.artifact.root,
    );
    let authored_eager_unref = prefer_cx.authored_eager_unref.get();
    let authored_for = prefer_cx.authored_for.get();
    let first_for_source_unref = prefer_cx.first_for_source_unref.get();
    let early_transition_slot_for = prefer_cx.early_transition_slot_for.get();
    fragment::prefer_root_fragment(&mut cx.buf, &lowered.artifact.root);
    // The render function opens at the template's first byte.
    cx.buf.anchor(0);
    cx.buf
        .push(options.mode.render_signature(options.bindings.is_some()));
    cx.buf.indent();
    cx.buf.newline();
    let assets_start = cx.buf.code.len();
    let names = assets.components;
    let dirs = assets.directives;
    let mut resolved_assets = false;
    if !names.is_empty() {
        resolved_assets |= L::component_resolves(&mut cx, &names, L::root(&lowered.artifact.root));
    }
    if !dirs.is_empty() {
        resolved_assets |= L::directive_resolves(&mut cx, &dirs);
    }
    if !filters.is_empty() {
        L::filter_resolves(&mut cx, filters);
        resolved_assets = true;
    }
    let mut assets_end = cx.buf.code.len();
    if resolved_assets {
        cx.buf.newline();
        assets_end = cx.buf.code.len();
    }
    cx.buf.push("return ");
    let return_expr_start = cx.buf.code.len();
    L::emit_root(&mut cx, &lowered.artifact.root)?;
    let return_expr_end = cx.buf.code.len();
    cx.buf.deindent();
    cx.buf.newline();
    cx.buf.push("}");
    // Ordinary reads register `_unref` when the body emits them. Model and
    // runtime-directive reads register it while transforming their directive,
    // before a later loop can register `renderList`.
    let emitted_unref = cx.used_unref.get();
    let unref_visit = if authored_eager_unref < emitted_unref {
        authored_eager_unref
    } else {
        emitted_unref
    };
    // The preference walk can encounter a model read that the final render
    // body does not wrap. A visit orders a helper; it does not create one.
    if emitted_unref != u32::MAX {
        if early_transition_slot_for && unref_visit < authored_for {
            // A dynamic slot can pre-register renderList at its owning
            // component before visiting earlier default-slot expressions.
            // The shipped transform registers their unref first.
            cx.buf
                .prefer_at_visit_before(Helper::Unref, unref_visit, Helper::RenderList);
        } else if unref_visit == authored_for && !first_for_source_unref {
            // The first `_unref` is inside the loop callback; the loop's
            // `renderList` was registered before visiting that child.
            cx.buf
                .prefer_at_visit_after(Helper::Unref, unref_visit, Helper::RenderList);
        } else {
            cx.buf.prefer_at_visit(Helper::Unref, unref_visit);
        }
        cx.buf.use_helper(Helper::Unref);
    }
    let (is_ref_visit, unref_before_is_ref) = cx.used_is_ref.get();
    if is_ref_visit != u32::MAX {
        // A model registers its authored read's Unref before generating the
        // write handler's IsRef at the same element visit. For other tied
        // bindings, preserve the order observed while emitting the element.
        let eager_unref_tied = authored_eager_unref == is_ref_visit;
        if unref_visit < is_ref_visit
            || (unref_visit == is_ref_visit && (unref_before_is_ref || eager_unref_tied))
        {
            cx.buf
                .prefer_at_visit_after(Helper::IsRef, is_ref_visit, Helper::Unref);
        } else {
            cx.buf
                .prefer_at_visit_before(Helper::IsRef, is_ref_visit, Helper::Unref);
        }
        cx.buf.use_helper(Helper::IsRef);
    }
    L::renumber(&mut cx);
    let emit_visits = cx.walk.visits();
    #[cfg(any(test, feature = "legacy-differential"))]
    let patch_fact_entries = cx.patch_facts.materialized_len();
    let (preamble, imports_len) = cx.buf.preamble_with_imports_len(options);
    let helpers = cx.buf.helpers();
    let (buf, links) = cx.buf.into_parts();
    let code = buf.code.into_compact();
    *recorded = links;
    Ok(DomEmitObservation {
        emit: DomEmit {
            preamble,
            code,
            helpers,
            sections: DomEmitSections {
                imports_len,
                assets_start,
                assets_end,
                return_expr_start,
                return_expr_end,
            },
        },
        emit_visits,
        #[cfg(any(test, feature = "legacy-differential"))]
        patch_fact_entries,
    })
}

impl EmitBody for AuthoredRecorded {
    type Root<'r> = &'r Region<'r>;

    #[inline]
    fn root<'r>(root: &'r Region<'r>) -> &'r Region<'r> {
        root
    }

    #[inline]
    fn emit_root(cx: &mut EmitCx<'_, Self>, root: &Region<'_>) -> Result<(), EmitError> {
        emit_root(cx, root)
    }

    #[inline]
    fn component_resolves(cx: &mut EmitCx<'_, Self>, names: &[&str], root: &Region<'_>) -> bool {
        component::emit_resolves_linked(cx, names, root)
    }

    #[inline]
    fn directive_resolves(cx: &mut EmitCx<'_, Self>, names: &[&str]) -> bool {
        directive::emit_resolves(cx, names)
    }

    #[inline]
    fn filter_resolves(cx: &mut EmitCx<'_, Self>, names: &[vize_l0::String]) {
        filter::emit_resolves(cx, names);
    }

    #[inline]
    fn renumber(cx: &mut EmitCx<'_, Self>) {
        cache_slots::renumber(cx);
    }
}
