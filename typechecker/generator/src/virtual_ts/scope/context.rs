//! Shared parameter-bundling contexts for recursive scope generation.

use crate::virtual_ts::VizeSemanticLink;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use vize_carton::CompactString;
use vize_carton::FxHashMap;
use vize_carton::FxHashSet;
use vize_carton::String;

use vize_semantic::{Croquis, EventHandlerScopeData, ScopeId, analysis::ComponentUsage};

use crate::virtual_ts::expressions::{ComponentPropSource, TemplateValueChecks};
use crate::virtual_ts::types::{VirtualTsCheckOptions, VirtualTsOptions, VizeMapping};
use std::cell::RefCell;
use std::ops::{Deref, DerefMut};

use super::dynamic_component::DynamicComponentAliases;
use super::explicit_generics::ExplicitGenerics;
use super::slot_outlet_props::SlotOutletChecks;

/// Where one component's listener aliases may be declared once and reused.
#[derive(Clone, PartialEq, Eq, Hash)]
pub(crate) struct ComponentContractKey {
    pub(super) component_type_name: String,
    pub(super) component_ref: String,
    pub(super) legacy_vue2: bool,
    pub(super) fallthrough_listeners: bool,
    pub(super) native_fallthrough_only: bool,
    pub(super) enclosing_vif_guard: Option<String>,
    pub(super) parent_scope: Option<u32>,
    pub(super) chained_guard_block: Option<u64>,
}

/// A component's own derivations (`event: None`) or one of its events.
#[derive(Clone, PartialEq, Eq, Hash)]
pub(crate) struct EventContractKey {
    pub(super) component: ComponentContractKey,
    pub(super) event: Option<EventContract>,
}

#[derive(Clone, PartialEq, Eq, Hash)]
pub(crate) struct EventContract {
    pub(super) name: String,
    pub(super) typed_handler: bool,
}

#[cfg(test)]
mod event_contract_key_tests {
    use super::*;

    fn key(native_fallthrough_only: bool, event: Option<&str>) -> EventContractKey {
        EventContractKey {
            component: ComponentContractKey {
                component_type_name: String::from("Child"),
                component_ref: String::from("Child"),
                legacy_vue2: false,
                fallthrough_listeners: true,
                native_fallthrough_only,
                enclosing_vif_guard: None,
                parent_scope: None,
                chained_guard_block: None,
            },
            event: event.map(|name| EventContract {
                name: String::from(name),
                typed_handler: true,
            }),
        }
    }

    #[test]
    fn native_fallthrough_mode_partitions_contract_deduplication() {
        let mut contracts = FxHashMap::default();
        assert_eq!(contracts.insert(key(false, Some("click")), 1), None);
        assert_eq!(contracts.insert(key(false, Some("click")), 2), Some(1));
        assert_eq!(contracts.insert(key(true, Some("click")), 3), None);
        assert_eq!(contracts.len(), 2);
    }

    #[test]
    fn a_component_contract_is_shared_by_its_events() {
        let mut contracts = FxHashMap::default();
        assert_eq!(contracts.insert(key(false, None), 1), None);
        assert_eq!(contracts.insert(key(false, Some("click")), 1), None);
        assert_eq!(contracts.insert(key(false, Some("close")), 1), None);
        assert_eq!(contracts.insert(key(false, None), 2), Some(1));
        assert_eq!(contracts.insert(key(true, None), 3), None);
    }
}

#[derive(Clone, Copy)]
pub(crate) enum GlobalComponentCheck {
    None,
    PascalOrKebabCase,
    All,
}

impl GlobalComponentCheck {
    pub(crate) fn allows(self, name: &str) -> bool {
        match self {
            Self::None => false,
            Self::All => true,
            // The global emitter conditionally resolves registry keys. Unknown
            // kebab tags keep its existing fallback; diagnostics still require All.
            Self::PascalOrKebabCase => {
                if vize_semantic::builtins::is_runtime_builtin_component(name)
                    || name
                        .as_bytes()
                        .first()
                        .is_some_and(|first| first.is_ascii_uppercase())
                {
                    return true;
                }
                if !name.contains('-') {
                    return false;
                }
                let canonical = vize_carton::capitalize(&vize_carton::camelize(name));
                canonical
                    .as_bytes()
                    .first()
                    .is_some_and(|first| first.is_ascii_uppercase())
            }
        }
    }
}

/// Components with a generated value binding, including the implicit SFC self.
#[derive(Clone, Copy)]
pub(crate) struct ComponentBindingCheck<'a> {
    pub(crate) globals: GlobalComponentCheck,
    /// Normalized PascalCase filename stem.
    pub(crate) self_component_name: Option<&'a str>,
    /// Exact registry keys retained by the global stub emitter, per authored usage.
    pub(crate) registry_slots: Option<&'a FxHashMap<u32, [String; 3]>>,
}

impl<'a> ComponentBindingCheck<'a> {
    pub(crate) fn is_self(self, name: &str) -> bool {
        self.self_component_name
            .is_some_and(|own| own == vize_carton::capitalize(&vize_carton::camelize(name)))
    }

    pub(crate) fn allows(self, name: &str) -> bool {
        self.globals.allows(name) || self.is_self(name)
    }

    pub(crate) fn registry_slot_provider(self, usage: u32) -> Option<&'a [String; 3]> {
        self.registry_slots?.get(&usage)
    }
}

/// Context for recursive scope generation, bundling shared parameters.
#[derive(Clone, Copy)]
pub(crate) struct ScopeGenContext<'a, 'template> {
    pub(crate) component_binding_check: ComponentBindingCheck<'a>,
    pub(super) inference_prelude: Option<&'a RefCell<super::root_owner_packets::RootOwnerBuffer>>,
    pub(crate) summary: &'a Croquis,
    pub(crate) virtual_ts_options: &'a VirtualTsOptions,
    pub(crate) expressions_by_scope: &'a FxHashMap<u32, Vec<&'a vize_semantic::TemplateExpression>>,
    pub(crate) skipped_expression_ranges: &'a FxHashSet<(u32, u32)>,
    pub(crate) children_map: &'a FxHashMap<u32, Vec<ScopeId>>,
    pub(crate) slot_outlets: &'a SlotOutletChecks,
    pub(crate) template_binding_access: &'a TemplateBindingAccess<'a>,
    pub(crate) syntactic_type_only_imported_names: &'a FxHashSet<CompactString>,
    pub(crate) checks: TemplateValueChecks<'a>,
    pub(crate) template_ast: Option<&'a vize_ast::RootNode<'template>>,
    pub(crate) template_source: Option<&'a str>,
    pub(crate) template_offset: u32,
    pub(crate) check_options: VirtualTsCheckOptions,
    pub(crate) legacy_vue2: bool,
    pub(crate) hoist_shared_preamble: bool,
    pub(crate) share_listener_relations: bool,
    /// The template runs inside the SFC's generic setup signature, so a
    /// component binding's type may be a type parameter.
    pub(crate) generic_component: bool,
    pub(crate) explicit_generics: &'a ExplicitGenerics,
    pub(super) dynamic_aliases: &'a DynamicComponentAliases,
    /// Component usages whose props have already been materialized for event
    /// inference, with the guard block that declaration is visible from.
    /// Every listener on one usage reads the same resolved object.
    pub(crate) event_inference_usages: &'a super::component_events::EmitInferenceDeclarations,
    /// First scope that resolved each stable component/event listener contract.
    /// Guarded handlers also key by their generated lexical block, because an
    /// alias declared in one sibling `if` is not visible from the next one.
    pub(crate) event_contracts: &'a RefCell<FxHashMap<EventContractKey, u32>>,
    /// `@vue-expect-error` owners whose later checks follow their bindings.
    pub(super) expect_splices: &'a super::expect_owner_splices::ExpectOwnerSplices<'a, 'template>,
}

pub(crate) struct ScopeGenerationOptions<'a, 'template> {
    /// The actual constructor plan's macro props contract, also read by `$props`.
    pub(crate) component_props_contract: &'a str,
    pub(crate) diagnostic_ownership:
        Option<&'a crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector>,
    pub(crate) generic_parameters:
        Option<&'a crate::virtual_ts::generic_parameters::GenericParameters>,
    pub(crate) check_options: VirtualTsCheckOptions,
    pub(crate) virtual_ts_options: &'a VirtualTsOptions,
    /// The batch project provides one ambient helper file for every generated
    /// module. Standalone editor/content-mapper documents keep helpers local.
    pub(crate) hoist_shared_preamble: bool,
    /// False when authored utility types or incomplete syntax require lexical capture.
    pub(crate) share_listener_relations: bool,
    /// Names already declared by the conservative Options API setup-spread fallback.
    /// Instance-global generation shares the same template scope and must not redeclare them.
    pub(crate) setup_spread_bindings: &'a [String],
    /// Template names the props projection declared as keyed locals because
    /// an opaque props type hides them from the analyzer.
    pub(crate) keyed_prop_bindings: &'a FxHashSet<String>,
    pub(crate) syntactic_type_only_imported_names: &'a FxHashSet<CompactString>,
    pub(crate) template_ast: Option<&'a vize_ast::RootNode<'template>>,
    pub(crate) component_binding_check: ComponentBindingCheck<'a>,
    pub(crate) legacy_vue2: bool,
    /// Options API generation declares `__default__`; template names outside
    /// the known bindings then resolve on the public instance (#3888).
    pub(crate) options_api: bool,
    pub(crate) preserve_event_navigation: bool,
    pub(crate) omit_navigation_references: bool,
    /// Whether the default-export rewrite declared the `__default__` alias. The
    /// public-instance form reads `typeof __default__`, so it stays off for a
    /// shape that never produced one (a re-exported default, no default export
    /// at all).
    pub(crate) has_default_alias: bool,
    /// Plain `<script>` content, when the component has one. Names it declares
    /// stay resolvable from template scope (a relocated `namespace`, a class, a
    /// plain binding), so those keep the free-name emission instead of the
    /// public-instance property access.
    pub(crate) script_content: Option<&'a str>,
    pub(crate) experimental_strict_slot_children: bool,
    /// Template-relative starts of the component roots a generic component
    /// forwards to. Non-empty, the template scope returns what they forward.
    pub(crate) forwarded_root_starts: &'a [u32],
    /// Template-relative starts of the component refs the template
    /// instantiates. Non-empty, the template scope returns their instances.
    pub(crate) instantiated_ref_starts: &'a [u32],
    /// Ref instance probes name the shared SDK factory instead of a per-file alias.
    pub(crate) shared_template_refs: bool,
}

/// Context for recursive component prop checks inside v-for scopes.
pub(crate) struct VForPropsContext<'a, 'template> {
    pub(crate) component_binding_check: ComponentBindingCheck<'a>,
    pub(crate) summary: &'a Croquis,
    pub(crate) options: &'a VirtualTsOptions,
    pub(crate) template_ast: Option<&'a vize_ast::RootNode<'template>>,
    /// Supplemental legacy checks are separate from ordinary callback owners.
    pub(crate) legacy_scalar_callbacks: Option<&'a FxHashMap<u32, FxHashSet<usize>>>,
    pub(crate) components_by_scope: &'a FxHashMap<u32, Vec<(usize, &'a ComponentUsage)>>,
    pub(crate) children_map: &'a FxHashMap<u32, Vec<ScopeId>>,
    pub(crate) vfor_enclosing_guards: &'a FxHashMap<u32, String>,
    pub(crate) template_binding_access: &'a TemplateBindingAccess<'a>,
    pub(crate) syntactic_type_only_imported_names: &'a FxHashSet<CompactString>,
    pub(crate) source_context: ComponentPropSource<'a>,
    pub(crate) preserve_event_navigation: bool,
    pub(crate) omit_navigation_references: bool,
    pub(crate) check_unknown_events: bool,
    pub(crate) event_navigation_element_access: bool,
    pub(crate) fallthrough_listener_events: bool,
    pub(crate) strict_v_model: bool,
    pub(crate) gated_model_inference: bool,
    pub(crate) typed_fallthrough_values: bool,
    pub(crate) hoist_shared_preamble: bool,
    pub(crate) experimental_strict_slot_children: bool,
    pub(crate) explicit_generics: &'a ExplicitGenerics,
    pub(super) dynamic_aliases: &'a DynamicComponentAliases,
    /// Declarations of the usages whose component only their scope can see.
    pub(super) scoped_usage_declarations:
        &'a super::component_props::ScopedUsageDeclarations<'a, 'template>,
}

pub(super) struct EventHandlerExprContext<'a> {
    pub(super) template_source: Option<&'a str>,
    pub(super) expressions_by_scope: &'a FxHashMap<u32, Vec<&'a vize_semantic::TemplateExpression>>,
    pub(super) diagnostic_ownership:
        Option<&'a crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector>,
    pub(super) data: &'a EventHandlerScopeData,
    /// Whether handler assignability and payload types should be checked.
    /// When disabled, authored handler bodies are still emitted as statements
    /// so template-binding checks remain valid and parseable.
    pub(super) check_emits: bool,
    pub(super) event_type: &'a str,
    pub(super) event_handler_type: Option<&'a str>,
    /// Resolver-owned unknown context; never inferred from an empty argument tuple.
    pub(super) event_handler_contextless: Option<&'a str>,
    /// For component `@event` handlers, the synthesized listener type
    /// (e.g. `__Child_1_test_listener`) that captures the full emit argument
    /// tuple (or the single `$event` fallback when the emit stays unresolved).
    /// Native DOM events leave this `None` and fall back to the single `$event`
    /// parameter typed by `event_type`.
    pub(super) event_listener_type: Option<&'a str>,
    /// Authored range of the `@event` / `v-on:event` attribute name, where
    /// vue-tsc anchors a wrongly-shaped handler (#3462). `None` when the
    /// directive text cannot be read back from the template.
    pub(super) event_name_src_range: Option<std::ops::Range<usize>>,
    /// The closure's value is checked against the listener type, so a lone
    /// expression statement is returned from it: `@click="count++"` yields
    /// the expression's type where `@click="(() => 1);"` yields `void`,
    /// exactly as an authored inline handler does under `vue-tsc`.
    pub(super) return_single_expression: bool,
    /// Guard already active around the generated listener declaration. Bare
    /// listener values may keep their render branch; callbacks receive only
    /// terms that narrow immutable `v-for` aliases across the closure boundary.
    pub(super) enclosing_vif_guard: Option<&'a str>,
    pub(super) template_binding_access: &'a TemplateBindingAccess<'a>,
    pub(super) template_offset: u32,
    pub(super) indent: &'a str,
}

#[derive(Clone, Copy)]
pub(super) struct ComponentPropsContext<'a, 'template> {
    pub(super) inference_prelude: Option<&'a RefCell<super::root_owner_packets::RootOwnerBuffer>>,
    pub(crate) diagnostic_ownership:
        Option<&'a crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector>,
    pub(super) summary: &'a Croquis,
    pub(super) template_ast: Option<&'a vize_ast::RootNode<'template>>,
    pub(super) template_source: Option<&'a str>,
    pub(super) model_modifiers: &'a crate::virtual_ts::expressions::ModelModifierBindings,
    pub(super) children_map: &'a FxHashMap<u32, Vec<ScopeId>>,
    pub(super) vfor_enclosing_guards: &'a FxHashMap<u32, String>,
    pub(super) template_binding_access: &'a TemplateBindingAccess<'a>,
    pub(super) syntactic_type_only_imported_names: &'a FxHashSet<CompactString>,
    pub(super) template_offset: u32,
    pub(super) options: &'a VirtualTsOptions,
    pub(super) hoist_shared_preamble: bool,
    pub(super) preserve_event_navigation: bool,
    pub(super) omit_navigation_references: bool,
    /// Slot-name checks without navigation are type-only statements: no
    /// declaration enters the template control flow every later reference
    /// walks. Only without type parameters in scope, where indexing and
    /// destructuring report the same diagnostic.
    pub(super) type_only_slot_references: bool,
    pub(super) check_unknown_events: bool,
    /// Read every listener name off the navigation record with element access:
    /// under `noPropertyAccessFromIndexSignature`, a dot read of an event the
    /// component does not declare hits the record's index signature (`TS4111`).
    pub(super) event_navigation_element_access: bool,
    /// The listeners a component passes to its root are known events of the
    /// component (`VirtualTsCheckOptions::infers_fallthrough_attributes`).
    pub(super) fallthrough_listener_events: bool,
    pub(super) strict_v_model: bool,
    /// The template's component types are closed (no generic setup scope and
    /// no Vue 2 factory), so strict models may take the emit gate.
    pub(super) gated_model_inference: bool,
    pub(super) component_binding_check: ComponentBindingCheck<'a>,
    pub(super) legacy_vue2: bool,
    pub(super) check_unknown_props: bool,
    pub(super) check_unknown_fallthrough_props: bool,
    /// Validate undeclared values against an inherited fallthrough surface.
    /// This follows the same opt-in boundary as named fallthrough values.
    pub(super) typed_fallthrough_values: bool,
    pub(super) strict_component_attrs: bool,
    pub(super) experimental_strict_slot_children: bool,
    /// Starts of the component usages that are this component's fallthrough
    /// roots under `checkRequiredFallthroughAttributes`: their required props
    /// become the parent's to supply, so the usage itself stops reporting them
    /// as missing.
    pub(super) relaxed_required_usage_starts: &'a FxHashSet<u32>,
    /// `@vue-generic` usages and the instantiated binding each resolves through.
    pub(super) explicit_generics: &'a ExplicitGenerics,
    pub(super) dynamic_aliases: &'a DynamicComponentAliases,
    pub(super) unchecked_prop_values: bool,
}

impl<'a> ComponentPropsContext<'a, '_> {
    pub(super) const fn source_context(&self) -> ComponentPropSource<'a> {
        let mut source = ComponentPropSource::new(
            self.template_source,
            self.template_offset,
            &self.summary.scopes,
        )
        .with_model_modifiers(self.model_modifiers)
        .with_diagnostic_ownership(self.diagnostic_ownership)
        .with_expected_packet(self.inference_prelude.is_some());
        source.unchecked_prop_values = self.unchecked_prop_values;
        source
    }
}

/// Existing emitters write normal mappings through the dereference. The
/// additional inference copy of component inputs serves diagnostics only.
pub(crate) struct ScopeMappings<'a> {
    pub(crate) navigation: &'a mut Vec<VizeMapping>,
    pub(crate) diagnostics: &'a mut Vec<VizeMapping>,
    pub(crate) semantic_links: &'a mut Vec<VizeSemanticLink>,
}

impl<'a> ScopeMappings<'a> {
    pub(crate) fn new(
        navigation: &'a mut Vec<VizeMapping>,
        diagnostics: &'a mut Vec<VizeMapping>,
        semantic_links: &'a mut Vec<VizeSemanticLink>,
    ) -> Self {
        Self {
            navigation,
            diagnostics,
            semantic_links,
        }
    }
}

impl Deref for ScopeMappings<'_> {
    type Target = Vec<VizeMapping>;
    fn deref(&self) -> &Self::Target {
        self.navigation
    }
}

impl DerefMut for ScopeMappings<'_> {
    fn deref_mut(&mut self) -> &mut Self::Target {
        self.navigation
    }
}
