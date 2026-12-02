//! The per-file binding tables that decide whether a template expression is
//! emitted as a typed check or as a bare `void (...)`.

use super::component_ref_callbacks::{
    ComponentRefCallbackBindings, collect_component_ref_callback_bindings,
};
use super::directive_values::{DirectiveValueBindings, collect_directive_value_bindings};
use super::model_modifiers::{ModelModifierBindings, collect_model_modifier_bindings};
use super::native_props::{NativePropBindings, collect_native_prop_bindings};
use crate::virtual_ts::scope::ScopeGenerationOptions;
use vize_croquis::Croquis;

pub(super) const NATIVE_LITERAL_ISOLATION_THRESHOLD: usize = 512;

/// The per-file binding tables that turn a plain template expression into a
/// typed check rather than a bare `void (...)`: native element props and custom
/// directive values. Both are keyed by the expression's authored range, and an
/// expression present in neither is emitted unchecked.
///
/// Owned by [`TemplateValueCheckTables`] for one call to scope-closure
/// generation and borrowed from there down the emit tree.
#[derive(Clone, Copy)]
pub(crate) struct TemplateValueChecks<'a> {
    pub(crate) diagnostic_ownership:
        Option<&'a crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector>,
    pub(crate) prop_expression_owners: Option<
        &'a vize_carton::FxHashMap<
            (u32, u32, u32),
            crate::virtual_ts::diagnostic_ownership::InputOwner,
        >,
    >,
    pub(crate) native_props: &'a NativePropBindings,
    /// File-wide hygiene is inspected once, before scope-specific list emission.
    pub(crate) native_literal_isolation_safe: bool,
    /// Isolated literal bodies need a read marker, without a redundant `void` node.
    pub(crate) compact_native_reads: bool,
    /// Explicit DOM target reused only inside an admitted scalar-literal body.
    pub(crate) native_literal_target: Option<u32>,
    pub(crate) share_dom_prop_types: bool,
    pub(crate) directive_values: &'a DirectiveValueBindings,
    pub(crate) component_ref_callbacks: &'a ComponentRefCallbackBindings,
    pub(crate) model_modifiers: &'a ModelModifierBindings,
    /// The template text the tables were collected from, for the few
    /// mappings that need bytes an expression record does not carry (a
    /// dynamic argument's directive prefix).
    pub(crate) template_source: Option<&'a str>,
    /// `checkUnknownDirectives` for this file. Setup-local directives stay
    /// ordinary bindings; only a registry lookup can be `TS2339`.
    pub(crate) check_unknown_directives: bool,
    /// Declared slots each `v-if` condition tests and its branch renders.
    pub(crate) slot_condition_reads: Option<&'a super::SlotConditionReads>,
}

impl<'a> TemplateValueChecks<'a> {
    pub(crate) fn with_diagnostic_ownership(
        mut self,
        collector: Option<
            &'a crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector,
        >,
        owners: &'a vize_carton::FxHashMap<
            (u32, u32, u32),
            crate::virtual_ts::diagnostic_ownership::InputOwner,
        >,
    ) -> Self {
        self.diagnostic_ownership = collector;
        self.prop_expression_owners = collector.map(|_| owners);
        self
    }

    pub(crate) fn with_slot_condition_reads(
        mut self,
        reads: &'a super::SlotConditionReads,
    ) -> Self {
        self.slot_condition_reads = (!reads.is_empty()).then_some(reads);
        self
    }
}

/// Owning form of [`TemplateValueChecks`], collected once per file.
///
/// The two tables are gathered together because the conditions that enable them
/// belong next to the checks they gate rather than at the call site: native prop
/// checks follow `check_props`, directive value checks follow
/// `check_template_bindings`, and neither runs under legacy Vue 2 output, whose
/// generated modules do not carry the Vue 3 types either check resolves through.
pub(crate) struct TemplateValueCheckTables {
    share_dom_prop_types: bool,
    native_props: NativePropBindings,
    needs_key_vnode_import: bool,
    directive_values: DirectiveValueBindings,
    component_ref_callbacks: ComponentRefCallbackBindings,
    model_modifiers: ModelModifierBindings,
    check_unknown_directives: bool,
}

impl TemplateValueCheckTables {
    pub(crate) fn collect(summary: &Croquis, options: &ScopeGenerationOptions<'_, '_>) -> Self {
        let legacy_vue2 = options.legacy_vue2;
        // Preserve collector order; VNode name hygiene is prepared after model
        // modifiers, just as it was when the map was initialized inline below.
        let share_dom_prop_types =
            !crate::virtual_ts::helpers::hygiene::authored_binding(summary, "$DomElementProp");
        let model_modifiers = collect_model_modifier_bindings(
            options.template_ast,
            options.check_options.check_props && !legacy_vue2,
        );
        let (native_props, needs_key_vnode_import) = collect_native_prop_bindings(
            options.template_ast,
            summary,
            options.check_options.check_props && !legacy_vue2,
        );
        Self {
            share_dom_prop_types,
            model_modifiers,
            native_props,
            needs_key_vnode_import,
            directive_values: crate::virtual_ts::script_facts::with_bindings(summary, |bindings| {
                collect_directive_value_bindings(
                    options.template_ast,
                    bindings,
                    (options.has_default_alias, options.check_options.vapor),
                    (
                        options.check_options.check_template_bindings && !legacy_vue2,
                        options.check_options.check_unknown_directives,
                    ),
                )
            }),
            component_ref_callbacks: collect_component_ref_callback_bindings(
                options.template_ast,
                options.check_options.check_template_bindings && !legacy_vue2,
            ),
            check_unknown_directives: options.check_options.check_unknown_directives
                && options.check_options.check_template_bindings
                && !legacy_vue2,
        }
    }

    pub(crate) fn needs_key_vnode_import(&self) -> bool {
        self.needs_key_vnode_import
    }

    pub(crate) fn emit_valueless_directives(
        &self,
        ts: &mut crate::virtual_ts::TextBuf,
        mappings: &mut Vec<crate::virtual_ts::VizeMapping>,
        offset: u32,
    ) {
        super::directive_values::generate_valueless_directive_presence(
            ts,
            mappings,
            &self.directive_values,
            offset,
            self.check_unknown_directives,
        );
    }

    pub(crate) fn as_checks<'a>(
        &'a self,
        template_source: Option<&'a str>,
    ) -> TemplateValueChecks<'a> {
        TemplateValueChecks {
            diagnostic_ownership: None,
            prop_expression_owners: None,
            native_props: &self.native_props,
            native_literal_isolation_safe: self.native_props.len()
                >= NATIVE_LITERAL_ISOLATION_THRESHOLD
                && template_source.is_some_and(|source| {
                    !source.contains("__vize_native_prop_check_") && !source.contains(['\\', '&'])
                }),
            compact_native_reads: false,
            native_literal_target: None,
            share_dom_prop_types: self.share_dom_prop_types,
            directive_values: &self.directive_values,
            component_ref_callbacks: &self.component_ref_callbacks,
            model_modifiers: &self.model_modifiers,
            template_source,
            check_unknown_directives: self.check_unknown_directives,
            slot_condition_reads: None,
        }
    }
}
