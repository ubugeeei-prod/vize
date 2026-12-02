//! DOM patch-flag facts for VNode emission.
//!
//! P3-7 starts moving patch flags out of ad-hoc call construction and into a
//! named fact surface. The current facts are still DOM-realization facts: they
//! consume L2 binding ops, static-value classification, handler cache facts,
//! the L3 reactivity-lattice view of binding metadata, and the emitter's
//! position inputs, then the VNode writer only applies the few position-local
//! masks (`v-for`, `v-once`, `v-memo`).

mod names;
mod storage;
#[cfg(test)]
mod tests;

use crate::targets::dom::artifact::buf::DomLinks;
use alloc::vec::Vec as StdVec;
use vize_l0::id::NodeId;
use vize_l0::{Span, String};
use vize_l2::op::{Attribute, BindOp, BindingOp, ModelOp, OnOp};
use vize_l3::lattice::{
    BindingId, BindingInfo, BindingInput, BindingOrigin, EffectKind, EffectSet, EscapeKind,
    ReactivityClass, Verdict, evaluate_binding,
};

use super::component::selector::PropFilter;
use super::options::BindingKind;
use super::props::{
    BindName, StaticBindKeyCasing, bind_name, bind_value_is_static_patchless,
    bind_value_uses_legacy_patchless_runtime_expr, has_prop_modifier, is_dynamic_bind_name,
    is_emitted_key_bind, static_bind_key,
};
pub(in crate::targets::dom::artifact) use storage::PatchAnalysisTable;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct PatchAnalysis {
    pub flag: i32,
    pub dynamic_props: StdVec<String>,
}

impl<L: DomLinks> super::EmitCx<'_, L> {
    #[inline]
    pub(super) fn materialize_patch_facts<'a>(
        &mut self,
        owner: Option<NodeId>,
        bindings: &[BindingOp<'a>],
        is_component: bool,
        if_key: Option<&str>,
        for_item: bool,
    ) -> PatchAnalysis {
        // Every fact comes from a binding, and most vnodes have none.
        let facts = if bindings.is_empty() {
            PatchAnalysis {
                flag: 0,
                dynamic_props: StdVec::new(),
            }
        } else {
            self.bound_patch_facts(bindings, is_component, if_key, for_item, PropFilter::None)
        };
        self.patch_facts.materialize(owner, facts)
    }

    pub(super) fn materialize_component_patch_facts<'a>(
        &mut self,
        owner: Option<NodeId>,
        bindings: &[BindingOp<'a>],
        selector: PropFilter<'_>,
        if_key: Option<&str>,
        for_item: bool,
    ) -> PatchAnalysis {
        if !selector.selected() {
            return self.materialize_patch_facts(owner, bindings, true, if_key, for_item);
        }
        let facts = self.bound_patch_facts(bindings, true, if_key, for_item, selector);
        self.patch_facts.materialize(owner, facts)
    }

    /// [`binding_patch_facts`] under this emit's inputs, kept out of its
    /// callers: the predicates and their call are work only bindings need.
    #[inline(never)]
    fn bound_patch_facts<'a>(
        &self,
        bindings: &[BindingOp<'a>],
        is_component: bool,
        if_key: Option<&str>,
        for_item: bool,
        selector: PropFilter<'_>,
    ) -> PatchAnalysis {
        binding_patch_facts(
            bindings,
            is_component,
            if_key,
            for_item,
            self.is_ts,
            &|bind| !self.scope.inline() && self.literal_const_identifier(bind),
            &|model| !self.scope.inline() && self.literal_const_model(model),
            &|on| {
                super::props::handler_is_constant(self.source, on, self.is_ts, &|name| {
                    // The shipped patch gate looks up raw handler names in SFC
                    // binding metadata even when a slot/loop parameter shadows
                    // the script binding. Module-mode reads otherwise carry a
                    // `$setup.` prefix and must stay dynamic.
                    self.reads_lattice_static_patch_binding_name(name)
                        && (self.reads_constant_binding_name(name)
                            || self.scope.is_slot_param(name)
                            || self.scope.binds_in_pattern(name))
                })
            },
            &|on| super::on::caches_owned_handler(self, on, is_component),
            self.caches_handlers(),
            selector,
        )
    }

    fn literal_const_identifier(&self, bind: &BindOp<'_>) -> bool {
        let Ok(value) = super::props::bind_value(bind) else {
            return false;
        };
        let Some(js) = value.js() else {
            return false;
        };
        self.literal_const_name(js.source)
    }

    fn literal_const_model(&self, model: &ModelOp<'_>) -> bool {
        let Ok(value) = super::model::js_source(model) else {
            return false;
        };
        self.literal_const_name(value.as_str())
    }

    fn literal_const_name(&self, source: &str) -> bool {
        let name = source.trim();
        if !vize_l0::is_simple_identifier(name)
            || self.scope.is_slot_param(name)
            || self.scope.binds_in_pattern(name)
        {
            return false;
        }
        self.scope.bindings().and_then(|table| table.kind(name)) == Some(BindingKind::LiteralConst)
    }

    fn reads_lattice_static_patch_binding_name(&self, name: &str) -> bool {
        self.scope
            .bindings()
            .and_then(|table| table.kind(name))
            .is_some_and(handler_static_patch_binding)
    }
}

#[inline]
#[expect(clippy::too_many_arguments, reason = "independent patch-flag inputs")]
pub(super) fn binding_patch_facts<'a>(
    bindings: &[BindingOp<'a>],
    is_component: bool,
    if_key: Option<&str>,
    for_item: bool,
    is_ts: bool,
    bind_is_literal_const: &dyn Fn(&BindOp<'a>) -> bool,
    model_is_literal_const: &dyn Fn(&ModelOp<'a>) -> bool,
    handler_is_constant: &dyn Fn(&OnOp<'a>) -> bool,
    handler_is_cached: &dyn Fn(&OnOp<'a>) -> bool,
    caches_handlers: bool,
    selector: PropFilter<'_>,
) -> PatchAnalysis {
    if super::merge::has_object_spread(bindings) {
        return super::merge::object_patch(
            bindings,
            is_component,
            if_key,
            for_item,
            is_ts,
            bind_is_literal_const,
            model_is_literal_const,
            handler_is_constant,
            handler_is_cached,
            caches_handlers,
            selector,
        );
    }
    let mut flag = 0i32;
    let mut dynamic_props = StdVec::new();
    for binding in bindings
        .iter()
        .filter(|binding| !selector.excludes_binding(binding))
    {
        match binding {
            BindingOp::Bind(bind) => match bind_name(bind) {
                _ if is_emitted_key_bind(bind, if_key) => {
                    if for_item && is_dynamic_bind_name(bind) {
                        flag |= 16;
                    }
                }
                Ok(BindName::Static(raw_name)) => {
                    let literal_const = bind_is_literal_const(bind);
                    match raw_name {
                        "ref" => flag |= 512,
                        "key" => {}
                        key if key.ends_with("Modifiers") => {}
                        "class" if literal_const => {
                            if has_prop_modifier(bind) {
                                flag |= 32;
                            }
                        }
                        "class"
                            if bind_value_is_static_patchless(bind, is_ts)
                                || (!for_item
                                    && bind_value_uses_legacy_patchless_runtime_expr(bind)) => {}
                        "class" if !is_component => flag |= 2,
                        "style" if literal_const => {
                            if has_prop_modifier(bind) {
                                flag |= 32;
                            }
                        }
                        "style"
                            if bind_value_is_static_patchless(bind, is_ts)
                                || (!for_item
                                    && bind_value_uses_legacy_patchless_runtime_expr(bind)) => {}
                        "style" if !is_component => flag |= 4,
                        _ if literal_const => {
                            if has_prop_modifier(bind) {
                                flag |= 32;
                            }
                        }
                        _ if bind_value_is_static_patchless(bind, is_ts) => {}
                        _ => {
                            flag |= 8;
                            let Ok(key) = static_bind_key(bind, StaticBindKeyCasing::Preserve)
                            else {
                                continue;
                            };
                            dynamic_props.push(String::from(key.as_str()));
                            if has_prop_modifier(bind) {
                                flag |= 32;
                            }
                        }
                    }
                }
                Ok(BindName::Dynamic(_)) => {
                    flag |= 16;
                    if has_prop_modifier(bind) {
                        flag |= 32;
                    }
                }
                Ok(BindName::Spread) | Err(_) => {}
            },
            BindingOp::On(on) => {
                if super::on_dynamic::is_dynamic_on_name(on) {
                    flag |= 16;
                    continue;
                }
                let Ok(key) = super::on::event_key_for(on, !is_component) else {
                    continue;
                };
                if !handler_is_constant(on) && !handler_is_cached(on) {
                    flag |= 8;
                    dynamic_props.push(key.clone());
                }
                if !is_component && super::on::needs_hydration(key.as_str(), on) {
                    flag |= 32;
                }
            }
            BindingOp::Model(model) => {
                super::model::patch(
                    model,
                    is_component,
                    model_is_literal_const(model),
                    &mut flag,
                    &mut dynamic_props,
                    caches_handlers,
                );
            }
            BindingOp::VueHtml(_) => {
                flag |= 8;
                dynamic_props.push(String::from("innerHTML"));
            }
            BindingOp::VueText(_) => {
                flag |= 8;
                dynamic_props.push(String::from("textContent"));
            }
            _ => {}
        }
    }
    // The shipped `NEED_PATCH` gate names `v-model` beside `v-show`, the
    // custom directives and `ref`. Only a *cached* update handler reaches
    // the difference: without caching the model always sets `PROPS`,
    // which suppresses `NEED_PATCH` on both sides.
    let has_model = bindings
        .iter()
        .any(|binding| matches!(binding, BindingOp::Model(_)));
    if (super::directive::has_runtime(bindings) || has_model) && flag & (2 | 4 | 8 | 16) == 0 {
        flag |= 512;
    }
    if flag & 16 != 0 {
        flag &= !(2 | 4 | 8);
    }
    names::retain_first(&mut dynamic_props);
    PatchAnalysis {
        flag,
        dynamic_props,
    }
}

pub(super) fn prune_legacy_patchless_dynamic_props(
    bindings: &[BindingOp<'_>],
    dynamic_props: &mut StdVec<String>,
) {
    prune_legacy_patchless_dynamic_props_filtered(bindings, dynamic_props, PropFilter::None);
}

pub(super) fn prune_legacy_patchless_dynamic_props_filtered(
    bindings: &[BindingOp<'_>],
    dynamic_props: &mut StdVec<String>,
    selector: PropFilter<'_>,
) {
    for binding in bindings
        .iter()
        .filter(|binding| !selector.excludes_binding(binding))
    {
        let BindingOp::Bind(bind) = binding else {
            continue;
        };
        if has_prop_modifier(bind) || !bind_value_uses_legacy_patchless_runtime_expr(bind) {
            continue;
        }
        let Ok(BindName::Static(_)) = bind_name(bind) else {
            continue;
        };
        let Ok(key) = static_bind_key(bind, StaticBindKeyCasing::Preserve) else {
            continue;
        };
        dynamic_props.retain(|name| name.as_str() != key.as_str());
    }
}

pub(super) fn apply_static_ref_patch(attributes: &[Attribute<'_>], flag: &mut i32) {
    apply_static_ref_patch_filtered(attributes, flag, PropFilter::None);
}

pub(super) fn apply_static_ref_patch_filtered(
    attributes: &[Attribute<'_>],
    flag: &mut i32,
    selector: PropFilter<'_>,
) {
    let has_static_ref = attributes
        .iter()
        .any(|attr| attr.name == "ref" && !selector.excludes_attribute(attr));
    // The shipped gate is the *normal prop* flags alone: NEED_PATCH still
    // combines with TEXT and NEED_HYDRATION, because neither of those updates
    // a ref on its own.
    if has_static_ref && *flag & (2 | 4 | 8 | 16) == 0 {
        *flag |= 512;
    }
}

fn handler_static_patch_binding(kind: BindingKind) -> bool {
    matches!(kind, BindingKind::SetupConst | BindingKind::LiteralConst)
        && binding_kind_lattice_fact(kind).fires_as(ReactivityClass::Static)
}

fn binding_kind_lattice_fact(kind: BindingKind) -> BindingInfo {
    evaluate_binding(binding_kind_lattice_input(kind))
}

fn binding_kind_lattice_input(kind: BindingKind) -> BindingInput {
    BindingInput {
        id: BindingId::new(binding_kind_lattice_id(kind)),
        origin: binding_kind_origin(kind),
        effects: binding_kind_effects(kind),
        escape: EscapeKind::None,
        verdict: Verdict::Proven,
        span: Span::new(0, 0),
    }
}

fn binding_kind_origin(kind: BindingKind) -> BindingOrigin {
    match kind {
        BindingKind::Props | BindingKind::PropsAliased => BindingOrigin::Prop,
        _ => BindingOrigin::Local,
    }
}

fn binding_kind_effects(kind: BindingKind) -> EffectSet {
    match kind {
        BindingKind::SetupConst
        | BindingKind::LiteralConst
        | BindingKind::ExternalModule
        | BindingKind::JsGlobalUniversal
        | BindingKind::JsGlobalBrowser
        | BindingKind::JsGlobalNode
        | BindingKind::JsGlobalDeno
        | BindingKind::JsGlobalBun => EffectSet::empty(),
        BindingKind::Props | BindingKind::PropsAliased => EffectSet::one(EffectKind::ReadProp),
        BindingKind::SetupLet => EffectSet::one(EffectKind::MutateLocal),
        BindingKind::SetupMaybeRef
        | BindingKind::SetupRef
        | BindingKind::SetupReactiveConst
        | BindingKind::Data
        | BindingKind::Options
        | BindingKind::VueGlobal => EffectSet::one(EffectKind::ReadReactive),
    }
}

fn binding_kind_lattice_id(kind: BindingKind) -> u32 {
    match kind {
        BindingKind::SetupLet => 0,
        BindingKind::SetupMaybeRef => 1,
        BindingKind::SetupRef => 2,
        BindingKind::SetupReactiveConst => 3,
        BindingKind::SetupConst => 4,
        BindingKind::Props => 5,
        BindingKind::PropsAliased => 6,
        BindingKind::Data => 7,
        BindingKind::Options => 8,
        BindingKind::LiteralConst => 9,
        BindingKind::JsGlobalUniversal => 10,
        BindingKind::JsGlobalBrowser => 11,
        BindingKind::JsGlobalNode => 12,
        BindingKind::JsGlobalDeno => 13,
        BindingKind::JsGlobalBun => 14,
        BindingKind::VueGlobal => 15,
        BindingKind::ExternalModule => 16,
    }
}
