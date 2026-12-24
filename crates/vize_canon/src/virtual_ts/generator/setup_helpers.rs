//! Setup-scope compiler macro helper emission.
//!
//! Generic SFCs need a narrower `defineProps<T>()` boolean-prop model than the
//! shared helper can express safely. The shared conditional boolean-key helper
//! is intentionally left in place for non-generic SFCs, while this module uses
//! the parsed OXC type AST to pass only concrete local boolean keys for generic
//! setup scopes.

use vize_carton::{String, append};
use vize_croquis::Croquis;
use vize_relief::RootNode;

mod boolean_keys;
mod declarations;
mod emit_navigation;
pub use emit_navigation::owned_emit_navigation_source_ranges;
mod macro_results;
mod runtime_null_props;
pub(super) use runtime_null_props::{
    nullable_keys as nullable_prop_keys, nullable_shape as nullable_prop_shape,
};
mod script_jsx_refs;
pub(super) use declarations::SetupHelperPlan;
mod template_ref_registry;

use boolean_keys::{DefinePropsBooleanKeys, collect_define_props_boolean_keys};
pub(super) use template_ref_registry::registers_template_refs;
use template_ref_registry::{script_jsx_ref_registry, template_ref_registry};

pub(super) struct SetupHelperComponentContext<'a> {
    pub(super) helpers: &'a SetupHelperPlan,
    pub(super) scope: &'a super::fallthrough::FallthroughComponentScope<'a>,
    pub(super) template_record: &'a super::template_record::TemplateRecord,
}

pub(super) fn define_emits_runtime_args(summary: &Croquis) -> Option<&String> {
    let emits = summary.macros.define_emits()?;
    emits
        .type_args
        .is_none()
        .then_some(emits.runtime_args.as_ref())
        .flatten()
}

pub(super) fn emit_return_artifacts(
    ts: &mut crate::virtual_ts::TextBuf,
    summary: &Croquis,
    fields: &mut Vec<String>,
    preserve_authored_component: bool,
) {
    crate::virtual_ts::model_types::emit_defaults_artifact(ts, summary, fields);
    if preserve_authored_component && !fields.iter().any(|field| field == "__default__") {
        fields.push("__default__".into());
    }
    if super::setup_scope::define_slots_type_requires_setup_scope(summary)
        && let Some(type_args) = summary
            .macros
            .define_slots()
            .and_then(|call| call.type_args.as_deref())
    {
        let inner = super::emits::inner_type_of(type_args);
        append!(
            *ts,
            "\n  const __vize_typed_slots = undefined as unknown as {inner};\n"
        );
        fields.push("__vize_typed_slots".into());
    }
    if let Some(expose) = summary.macros.define_expose()
        && expose.type_args.is_none()
        && let Some(runtime_args) = expose.runtime_args.as_ref()
    {
        append!(*ts, "\n  const __vize_exposed = ({runtime_args});\n");
        fields.push("__vize_exposed".into());
    } else if super::setup_scope::define_expose_type_requires_setup_scope(summary)
        && let Some(type_args) = summary
            .macros
            .define_expose()
            .and_then(|call| call.type_args.as_deref())
    {
        let inner = super::emits::inner_type_of(type_args);
        append!(
            *ts,
            "\n  const __vize_typed_exposed = undefined as unknown as {inner};\n"
        );
        fields.push("__vize_typed_exposed".into());
    }
    if let Some(runtime_args) = define_emits_runtime_args(summary) {
        append!(
            *ts,
            "\n  const __vize_emit_options = ({runtime_args});\n  const __vize_emits = defineEmits({runtime_args});\n"
        );
        fields.push("__vize_emit_options".into());
        fields.push("__vize_emits".into());
    } else if super::setup_scope::define_emits_type_requires_setup_scope(summary)
        && let Some(type_args) = summary
            .macros
            .define_emits()
            .and_then(|call| call.type_args.as_deref())
    {
        // Keep local type aliases instantiated by this setup invocation. A
        // module-scope copy would use their fallback type arguments instead.
        let inner = super::emits::inner_type_of(type_args);
        append!(
            *ts,
            "\n  const __vize_typed_emits = undefined as unknown as {inner};\n"
        );
        fields.push("__vize_typed_emits".into());
    }
}

pub(super) fn emit_setup_helpers(
    parses: Option<&vize_croquis::script_parser::ScriptParses<'_>>,
    ts: &mut crate::virtual_ts::TextBuf,
    component_context: SetupHelperComponentContext<'_>,
    script_content: Option<&str>,
    generic_param: Option<&crate::virtual_ts::generic_parameters::GenericParameters>,
    hoist_shared_preamble: bool,
    template_ast: Option<&RootNode<'_>>,
) -> bool {
    // Static `ref="name"` attributes on plain elements, keyed for
    // `useTemplateRef` (#3896): the registry exists only to retype this
    // scope's shim, so it is collected here rather than by the caller.
    let scope = component_context.scope;
    let record = component_context.template_record;
    let infer_template_refs = component_context.helpers.template_refs.needs_registry();
    let registry =
        if template_ast.is_none() && !component_context.helpers.script_jsx_refs.is_empty() {
            script_jsx_ref_registry(
                infer_template_refs,
                record,
                &component_context.helpers.script_jsx_refs,
            )
        } else {
            template_ref_registry(
                scope.summary,
                scope.options,
                infer_template_refs,
                template_ast,
                scope.syntactic_type_only_imported_names,
                (scope.checks, record),
            )
        };
    let template_refs = registry.as_ref().map(|registry| registry.body.as_str());
    if let Some(registry) = registry.as_ref() {
        // Hoisted batch and content-mapper modules name the shared SDK
        // declarations instead, so each target is evaluated once per program.
        let local = !record.shares_refs();
        let dom_ref_helper = if local && registry.includes_dom_element {
            "  type $DomElement<_Tag extends string, _Svg extends boolean = false> = _Svg extends true ? (_Tag extends keyof SVGElementTagNameMap ? SVGElementTagNameMap[_Tag] : Element) : (_Tag extends keyof HTMLElementTagNameMap ? HTMLElementTagNameMap[_Tag] : Element);\n"
        } else {
            ""
        };
        let component_ref_helper = if local && registry.includes_component {
            "  type $TemplateComponentRef<_C> = _C extends string ? (_C extends keyof HTMLElementTagNameMap ? HTMLElementTagNameMap[_C] : _C extends keyof SVGElementTagNameMap ? SVGElementTagNameMap[_C] : Element) : _C extends abstract new (...args: any[]) => infer _I ? _I : _C extends (props: any, ctx: any, expose: (exposed: infer _E) => any, ...args: any[]) => any ? NonNullable<_E> : any;\n"
        } else {
            ""
        };
        // `NativeElements` maps tags to their *props* for template checking;
        // a template ref holds the mounted DOM node, so the registry resolves
        // through the DOM tag-name maps instead (#3896).
        //
        // `_Svg` selects the map, and neither branch falls back to the other.
        // The two overlap on `a`, `script`, `style` and `title`, so an
        // HTML-first lookup would pin `<svg><a ref="link" /></svg>` to
        // `HTMLAnchorElement`, whose `href` is a `string` where `SVGAElement`
        // has an `SVGAnimatedString`; symmetrically, an SVG-map fallback in the
        // HTML branch would hand an element the parser placed in the HTML
        // namespace an SVG interface it cannot have (a custom renderer forces
        // HTML even for SVG tag names). A tag missing from its own map stops at
        // `Element`, which is what a custom element resolves to.
        let registry_body = registry.body.as_str();
        let instance_helpers = if local && registry.includes_instantiated {
            crate::virtual_ts::scope::REF_INSTANCE_HELPERS
        } else {
            ""
        };
        for helper in [dom_ref_helper, component_ref_helper, instance_helpers] {
            crate::virtual_ts::generated_names::push_lib_text(ts, helper);
        }
        if component_context.helpers.template_refs.needs_registry() {
            append!(*ts, "  type $TemplateRefs = {{{registry_body}}};\n");
            crate::virtual_ts::generated_names::push_lib_text(
                ts,
                "  type $UseTemplateRef = { <_K extends keyof $TemplateRefs>(_key: _K): Readonly<import('vue').ShallowRef<$TemplateRefs[_K] | null>>; <_T = unknown>(_key: string): Readonly<import('vue').ShallowRef<_T | null>>; };\n",
            );
        }
    }
    if record.types_dollar_refs() {
        let dollar_body = registry
            .as_ref()
            .map_or("", |registry| registry.dollar_body.as_str());
        append!(*ts, "  type $DollarRefs = {{{dollar_body}}};\n");
        if record.has_instance_refs() {
            ts.push_str("  const __vize_refs = undefined as unknown as $DollarRefs;\n");
        }
    }
    let boolean_keys = generic_param.and_then(|_| {
        script_content.and_then(|script| collect_define_props_boolean_keys(parses, script))
    });
    if let Some(keys) = boolean_keys.as_ref() {
        emit_define_props_boolean_keys_type(ts, keys);
    }
    declarations::emit(
        ts,
        component_context.helpers,
        hoist_shared_preamble,
        boolean_keys.is_some(),
        template_refs.is_some() && component_context.helpers.template_refs.needs_registry(),
        component_context.helpers.with_defaults_docs,
    );
    // Whether the template's ref registry is declared in this scope.
    template_refs.is_some()
}

fn emit_define_props_boolean_keys_type(
    ts: &mut crate::virtual_ts::TextBuf,
    collection: &DefinePropsBooleanKeys,
) {
    if collection.keys.is_empty() && !collection.has_unresolved_references {
        ts.push_str("  type $DefinePropsBooleanKeys<_T> = never;\n");
        return;
    }

    ts.push_str("  type $DefinePropsBooleanKeys<_T> =\n");
    if collection.has_unresolved_references {
        ts.push_str("    $BooleanKey<_T>\n");
    }
    for (index, key) in collection.keys.iter().enumerate() {
        let separator = if index == 0 && !collection.has_unresolved_references {
            "    "
        } else {
            "  | "
        };
        let mut key_literal = crate::virtual_ts::TextBuf::default();
        push_ts_string_literal(&mut key_literal, key.as_str());
        append!(
            *ts,
            "{separator}(_T extends {{ {key_literal}?: boolean | undefined }} ? {key_literal} : never)\n"
        );
    }
    ts.push_str("  ;\n");
}

fn push_ts_string_literal(out: &mut impl crate::virtual_ts::TsText, value: &str) {
    out.push('"');
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            _ => out.push(ch),
        }
    }
    out.push('"');
}
