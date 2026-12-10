//! Execution switches and resolved Vue compiler options.

use vize_carton::config::VueVersion;

/// `resolveStyleClassNames`: which `<style>` blocks contribute class names to
/// the `__VLS_StyleScopedClasses` type a template may reference. Vue Language
/// Tools defaults to the scoped blocks; `true` takes every block.
#[cfg(feature = "native")]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ResolveStyleClassNames {
    None,
    Scoped,
    All,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct VirtualTsCheckOptions {
    pub(crate) check_props: bool,
    /// `checkSlotOutletProps`: a `<slot>` outlet's bound props are checked
    /// against the slot the component declares (`defineSlots`, `slots`). On by
    /// default; `false` keeps only the outlet inference an undeclared slot
    /// needs, for a project that matches `vue-tsc`, which misses the check in
    /// some generic components.
    pub(crate) check_slot_outlet_props: bool,
    pub(crate) check_template_bindings: bool,
    pub(crate) check_emits: bool,
    pub(crate) check_unknown_props: bool,
    /// Resolved `vueCompilerOptions.target`. `None` means the option was omitted.
    /// Vue 3 leaves intrinsic attribute names unchecked; an omitted target still
    /// excess-checks them instead of assigning the name to `never`.
    pub(crate) vue_compiler_target: Option<VueVersion>,
    /// Unknown props are checked by configuration (`checkUnknownProps`, or
    /// `strictTemplates`), not by the fallback for unreadable options: a
    /// component's fallthrough tail then holds only the keys its root declares.
    pub(crate) check_unknown_fallthrough_props: bool,
    /// Opt in to declared/public attrs and explicitly inferred fallthrough only.
    pub(crate) strict_component_attrs: bool,
    pub(crate) check_unknown_components: bool,
    pub(crate) check_unknown_events: bool,
    /// `checkUnknownDirectives`: an unregistered custom directive is `TS2339`.
    pub(crate) check_unknown_directives: bool,
    /// Check the value a component `v-model` writes back (`strictVModel`).
    pub(crate) strict_v_model: bool,
    /// The component is compiled in Vapor mode (`vapor`).
    pub(crate) vapor: bool,
    pub(crate) infer_component_dollar_el: bool,
    pub(crate) infer_template_dollar_el: bool,
    /// `inferComponentDollarRefs`: the public instance holds the template's refs.
    pub(crate) infer_component_dollar_refs: bool,
    /// `inferTemplateDollarRefs`: the template's own `$refs` holds them.
    pub(crate) infer_template_dollar_refs: bool,
    pub(crate) infer_template_dollar_slots: bool,
    pub(crate) infer_template_dollar_attrs: bool,
    pub(crate) fallthrough_attributes: bool,
    /// The config named `fallthroughAttributes`, including an explicit `false`.
    /// Omitted, strict component attrs may still resolve a single root.
    pub(crate) fallthrough_attributes_specified: bool,
    /// `checkRequiredFallthroughAttributes`: a root's required props that the
    /// component does not bind itself become required props of the component,
    /// and the root usage stops reporting them as missing.
    pub(crate) check_required_fallthrough_attributes: bool,
    #[cfg(feature = "native")]
    pub(crate) resolve_style_class_names: ResolveStyleClassNames,
    /// `resolveStyleImports`: a CSS module's `src` and `@import` targets
    /// contribute their default export's class names to the module type.
    #[cfg(feature = "native")]
    pub(crate) resolve_style_imports: bool,
    pub(crate) jsx_slots: bool,
    #[cfg(feature = "native")]
    pub(crate) strict_css_modules: bool,
    /// The host reports every mapped diagnostic (Content Mapper): add
    /// companion checks for values the whole-props literal leaves unchecked.
    pub(crate) unchecked_prop_values: bool,
    /// The program's `noPropertyAccessFromIndexSignature`: a dot read that
    /// resolves to an index signature is `TS4111`.
    pub(crate) no_property_access_from_index_signature: bool,
    /// The program emits declarations: name each authored component type for
    /// its declaration consumers. Checking alone keeps the cheaper anonymous
    /// type.
    pub(crate) component_declaration_names: bool,
    /// The program's `exactOptionalPropertyTypes`: an optional key is absent
    /// or holds its declared type, never an explicit `undefined`.
    pub(crate) exact_optional_property_types: bool,
}

impl VirtualTsCheckOptions {
    pub(crate) fn strict_component_attrs(self) -> bool {
        self.strict_component_attrs && self.check_unknown_props
    }

    /// The attributes a component passes to its root are part of its known
    /// attributes: `fallthroughAttributes`, or strict component attrs with the
    /// option omitted. Both the unknown-prop and the unknown-event checks read
    /// the root's keys under this rule.
    pub(crate) fn infers_fallthrough_attributes(self) -> bool {
        self.fallthrough_attributes
            || (self.strict_component_attrs() && !self.fallthrough_attributes_specified)
    }

    /// Vue 3's compiler target accepts intrinsic names absent from `NativeElements`.
    pub(crate) fn accepts_vue3_intrinsic_attrs(self) -> bool {
        self.vue_compiler_target == Some(VueVersion::V3)
    }

    pub(crate) fn any_enabled(self) -> bool {
        self.check_props || self.check_template_bindings || self.check_emits
    }

    pub(crate) fn check_event_handlers(self) -> bool {
        self.check_emits || self.check_template_bindings
    }

    /// Content Mapper treats an omitted Vue 3 option as permission to infer
    /// only a directly recorded native-root listener payload. Explicit values
    /// and Vue 2 targets retain their existing contracts.
    pub(crate) fn infers_omitted_native_fallthrough_listeners(self, legacy_vue2: bool) -> bool {
        !legacy_vue2
            && !matches!(
                self.vue_compiler_target,
                Some(VueVersion::V2 | VueVersion::V2_7)
            )
            && !self.fallthrough_attributes_specified
    }
}

impl Default for VirtualTsCheckOptions {
    fn default() -> Self {
        Self {
            check_props: true,
            check_slot_outlet_props: true,
            check_template_bindings: true,
            check_emits: true,
            check_unknown_props: true,
            vue_compiler_target: None,
            check_unknown_fallthrough_props: false,
            strict_component_attrs: false,
            check_unknown_components: false,
            check_unknown_events: false,
            check_unknown_directives: false,
            strict_v_model: false,
            vapor: false,
            infer_component_dollar_el: false,
            infer_template_dollar_el: false,
            infer_component_dollar_refs: false,
            infer_template_dollar_refs: false,
            infer_template_dollar_slots: false,
            infer_template_dollar_attrs: false,
            fallthrough_attributes: false,
            fallthrough_attributes_specified: false,
            check_required_fallthrough_attributes: false,
            #[cfg(feature = "native")]
            resolve_style_class_names: ResolveStyleClassNames::Scoped,
            #[cfg(feature = "native")]
            resolve_style_imports: false,
            jsx_slots: false,
            #[cfg(feature = "native")]
            strict_css_modules: false,
            unchecked_prop_values: false,
            no_property_access_from_index_signature: false,
            component_declaration_names: false,
            exact_optional_property_types: false,
        }
    }
}
