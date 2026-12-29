//! What a component `v-model` writes back (`strictVModel`).
//!
//! The binding is a prop going in and an `update:` listener coming out. The
//! prop check covers the first half; this assigns the listener's payload to
//! the bound expression, so `v-model:foo="count"` on a child that may emit
//! `undefined` is the `TS2322` the Vue toolchain reports for it.

use std::ops::Range;

use vize_carton::{String, append, camelize};
use vize_semantic::croquis::{ComponentUsage, PassedProp};

use crate::virtual_ts::helpers::{push_ts_string_literal, to_safe_identifier_fragment};
use crate::virtual_ts::types::{VizeMapping, VizeSubSpan};

/// Whether `prop` is the prop half of a `v-model` on `usage`.
pub(in crate::virtual_ts) fn is_model_prop(usage: &ComponentUsage, prop: &PassedProp) -> bool {
    !prop.name_is_dynamic
        && usage.events.iter().any(|event| {
            event.start == prop.start
                && event.end == prop.end
                && event
                    .name
                    .strip_prefix("update:")
                    .is_some_and(|name| name == prop.name.as_str())
        })
}

/// Check the write under the current guard. End that branch before it can
/// widen a narrowed target in later props sharing the same guard.
pub(super) fn append_model_update_check(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    (component_type_name, idx): (&str, usize),
    (usage, prop, template_binding_access, source_context): (
        &ComponentUsage,
        &PassedProp,
        &crate::virtual_ts::template_binding_access::TemplateBindingAccess,
        super::component_props::ComponentPropSource<'_>,
    ),
    target: &str,
    target_source: Range<usize>,
    (indent, hoist_shared_preamble, gated): (&str, bool, bool),
) {
    let safe_prop_name = to_safe_identifier_fragment(prop.name.as_str());
    let payload = vize_carton::cstr!("__{component_type_name}_{idx}_model_{safe_prop_name}");
    // A real call keeps generic parameters open until every authored prop is
    // available. A type-level ReturnType would select the default/constraint.
    let factory = model_emit_factory(hoist_shared_preamble, gated);
    append!(
        *ts,
        "{indent}// @ts-ignore Inference-only call; mapped prop checks own input diagnostics.\n{indent}const {payload}_props = (undefined as unknown as {factory}__{component_type_name}_Component_{idx}>)(undefined as unknown as __{component_type_name}_Component_{idx})(",
    );
    super::props_literal::append_inference_props_literal(
        ts,
        usage,
        template_binding_access,
        source_context.inert(),
        indent,
    );
    let static_listeners =
        crate::virtual_ts::helpers::shared_types::EMIT_LISTENERS.select(hoist_shared_preamble);
    // A props-only generic resolver cannot replace a fixed imported Emits
    // contract. Native constructors keep the factory's inferred listeners.
    append!(
        *ts,
        ");\n{indent}type {payload}_component = __{component_type_name}_Component_{idx};\n{indent}type {payload}_listeners = {payload}_component extends {{ __vizeResolveEmitProps?: (...args: any[]) => any }} ? typeof {payload}_props : {payload}_component extends {{ __vizeResolveProps?: (...args: any[]) => any }} ? {static_listeners}<{payload}_component> : typeof {payload}_props;\n{indent}type {payload} = {payload}_listeners extends {{ "
    );
    push_ts_string_literal(
        ts,
        &vize_carton::cstr!("onUpdate:{}", camelize(prop.name.as_str())),
    );
    crate::virtual_ts::generated_names::push_lib_text(
        ts,
        "?: infer __L } ? NonNullable<__L> extends (...args: infer __A) => any ? __A extends [infer __V, ...any[]] ? __V : any : any : any;\n",
    );

    // This block also contains the authored assignment target. Even a
    // usage-specific temporary can shadow an authored binding with that exact
    // spelling, so choose a name absent from the complete emitted target.
    let mut value_name = vize_carton::cstr!("{payload}_value");
    while target.contains(value_name.as_str()) {
        value_name.push('_');
    }
    let statement_start = ts.len();
    append!(
        *ts,
        "{indent}if (false as boolean) {{ const {value_name} = undefined as unknown as {payload}; "
    );
    let target_start = ts.len();
    // The template variable carries the narrowed read type. Assign through
    // the pre-guard capture so a ref keeps its declared write type and a
    // computed setter keeps its wider input and readonly computed properties
    // remain readonly. Whitespace around a bare binding is not part of its
    // identity.
    let binding = target.trim();
    let capture = template_binding_access
        .setup_ref_captures
        .iter()
        .any(|name| name == binding)
        && !super::props_literal::binding_read::bound_in_template(
            source_context.scopes,
            template_binding_access.scope_id(),
            binding,
        );
    let mut captured_name = None;
    if capture {
        // A readonly wrapper's branded ref may not extend mutable Ref<unknown>.
        // Preserve the original type, including the assignment restriction.
        let readonly = crate::virtual_ts::generated_names::lib("Readonly");
        let extract = crate::virtual_ts::generated_names::lib("Extract");
        append!(
            *ts,
            "(undefined as unknown as (__R_{binding} extends {readonly}<import(\"vue\").Ref<unknown>> ? __R_{binding} : __R_{binding} extends import(\"vue\").WritableComputedRef<unknown> ? __R_{binding} : __R_{binding} extends import(\"vue\").ComputedRef<unknown> ? __R_{binding} : __R_{binding} extends import(\"vue\").Ref<unknown> ? __R_{binding} : {extract}<__R_{binding}, {readonly}<import(\"vue\").Ref<unknown>>> | {{ value: typeof {binding}"
        );
        captured_name = Some(ts.len() - binding.len()..ts.len());
        ts.push_str(" })).value");
    } else {
        ts.push_str(target);
    }
    let target_end = ts.len();
    append!(*ts, " = {value_name}; throw 0; }}\n");
    source_context.record_model_write_back(usage, prop, target_start..target_end);
    let mut sub_spans = Vec::new();
    if let Some(name) = captured_name
        && let Some(authored) = prop.value.as_deref()
        && let Some(source) = bare_binding_source(authored, binding)
    {
        // Preserve the exact identifier even in diagnostics-only mode. Without
        // this verbatim boundary, a shorter read mapping such as "ro " can
        // absorb the token and displace the indivisible write-back mapping.
        let authored_name = target_source.start + source.start..target_source.start + source.end;
        sub_spans.push(VizeSubSpan {
            gen_range: name,
            src_range: authored_name.clone(),
        });
        // A readonly assignment diagnostic points at the synthetic `value`
        // property rather than the cast. Link it to the authored binding.
        sub_spans.push(VizeSubSpan {
            gen_range: (target_end - "value".len())..target_end,
            src_range: authored_name,
        });
    }
    sub_spans.push(VizeSubSpan {
        gen_range: target_start..target_end,
        src_range: target_source.clone(),
    });
    mappings.push(VizeMapping {
        gen_range: statement_start..ts.len(),
        src_range: target_source,
        sub_spans,
    });
}

/// Find the authored bytes of a bare captured binding, after comment elision.
fn bare_binding_source(authored: &str, binding: &str) -> Option<Range<usize>> {
    let (stripped, offsets) = vize_semantic::drawer::strip_js_comments_with_offsets(authored);
    if stripped.trim() != binding {
        return None;
    }
    let start = stripped.len() - stripped.trim_start().len();
    let end = start + binding.len();
    if let Some(offsets) = offsets {
        let first = *offsets.get(start)? as usize;
        let last = *offsets.get(end.checked_sub(1)?)? as usize;
        if authored.get(first..last.checked_add(1)?)? != binding {
            return None;
        }
        return Some(first..last + 1);
    }
    Some(start..end)
}

/// The callee type of the inference call, open before its component argument.
///
/// Where the template's component types are closed, the call goes through the
/// emit gate resolver with no library route. For a single non-generic Vize
/// SFC that is `(component: unknown) => (props: any) => __EmitProps<E>`: the
/// emit factory's own route for it returns the same `__EmitProps<E>` and never
/// reads its props, but it still infers its props input against the whole
/// literal. Every other component resolves to the emit factory itself.
fn model_emit_factory(hoisted: bool, gated: bool) -> String {
    use crate::virtual_ts::helpers::shared_types::{EMIT_GATE_RESOLVER, EMIT_PROPS_FACTORY};
    if gated {
        vize_carton::cstr!("{}<false, ", EMIT_GATE_RESOLVER.select(hoisted))
    } else {
        vize_carton::cstr!("{}<", EMIT_PROPS_FACTORY.select(hoisted))
    }
}

#[cfg(test)]
mod tests {
    use crate::virtual_ts::{
        generator::generate_virtual_ts_with_offsets_and_checks,
        types::{VirtualTsCheckOptions, VirtualTsGenerationOptions, VirtualTsOptions},
    };

    #[test]
    fn bare_binding_source_preserves_authored_token_after_comments() {
        for value in [
            "ro",
            "   ro ",
            "/* 雪 */ ro",
            "ro /* tail */",
            "/* ro */\n  ro",
        ] {
            let range = super::bare_binding_source(value, "ro").expect("bare binding");
            assert_eq!(&value[range.clone()], "ro");
            assert_eq!(range.start, value.rfind("ro").unwrap());
        }
        let unicode = "/* 雪 */  値";
        assert_eq!(
            &unicode[super::bare_binding_source(unicode, "値").expect("Unicode binding")],
            "値"
        );
        assert!(super::bare_binding_source("ro.value", "ro").is_none());
    }

    #[test]
    fn synthetic_value_diagnostics_span_the_entire_readonly_model_name() {
        let script = "import Child from './Child.vue'; import { computed } from 'vue'; const readonlyCounter = computed(() => 1); const 値値 = computed(() => 2)";
        for binding in ["readonlyCounter", "値値"] {
            let template =
                vize_carton::cstr!(r#"<Child v-model=" /* 雪 */ {binding} /* tail */" />"#);
            let allocator = vize_carton::Allocator::new();
            let (root, errors) = vize_parser::parse(&allocator, &template);
            assert!(errors.is_empty(), "{errors:?}");
            let mut analyzer =
                vize_semantic::Analyzer::with_options(vize_semantic::AnalyzerOptions::full());
            analyzer.analyze_script_setup(script);
            analyzer.analyze_template(&root);
            let output = generate_virtual_ts_with_offsets_and_checks(
                &analyzer.finish(),
                Some(script),
                Some(&root),
                0,
                0,
                &VirtualTsOptions::default(),
                VirtualTsGenerationOptions {
                    check_options: VirtualTsCheckOptions {
                        strict_v_model: true,
                        check_emits: true,
                        ..Default::default()
                    },
                    ..Default::default()
                },
            );
            let start = output
                .code
                .find(".value = __Child_0_model_modelValue_value;")
                .unwrap()
                + 1;
            let authored = template.find(binding).unwrap();
            assert_eq!(
                output
                    .mapping
                    .diagnostic_range_to_authored(start, start + "value".len()),
                Some((authored, authored + binding.len())),
                "{binding}"
            );
        }
    }

    fn model_projection(hoisted: bool, generic: Option<&str>) -> vize_carton::String {
        let script = "import Child from './Child.vue'; let value = 'a';";
        let allocator = vize_carton::Allocator::new();
        let (root, errors) = vize_parser::parse(&allocator, "<Child v-model=\"value\" />");
        assert_eq!(errors.len(), 0);
        let mut analyzer =
            vize_semantic::Analyzer::with_options(vize_semantic::AnalyzerOptions::full());
        analyzer.analyze_script_setup(script);
        analyzer.analyze_template(&root);
        let summary = analyzer.finish();
        let generic = generic.map(crate::virtual_ts::generic_parameters::GenericParameters::parse);
        generate_virtual_ts_with_offsets_and_checks(
            &summary,
            Some(script),
            Some(&root),
            0,
            0,
            &VirtualTsOptions::default(),
            VirtualTsGenerationOptions {
                check_options: VirtualTsCheckOptions {
                    strict_v_model: true,
                    check_emits: true,
                    ..Default::default()
                },
                hoist_shared_preamble: hoisted,
                generic_parameters: generic.as_ref(),
                ..Default::default()
            },
        )
        .code
    }

    fn model_calls(code: &str) -> Vec<&str> {
        code.lines()
            .filter(|line| {
                line.trim_start()
                    .starts_with("const __Child_0_model_modelValue_props =")
            })
            .collect()
    }

    #[test]
    fn strict_model_inference_has_inline_and_shared_factory_helpers() {
        for hoisted in [false, true] {
            let code = model_projection(hoisted, None);
            let factory = super::model_emit_factory(hoisted, true);
            let expected = vize_carton::cstr!(
                "  const __Child_0_model_modelValue_props = (undefined as unknown as {factory}__Child_Component_0>)(undefined as unknown as __Child_Component_0)({{"
            );
            assert_eq!(model_calls(&code), [expected.as_str()], "{code}");
            assert_eq!(
                code.matches("type $EmitPropsFactory<C>").count(),
                usize::from(!hoisted)
            );
            // A standalone module declares the gate resolver it calls.
            assert_eq!(
                code.matches("type __vize_emit_resolver<L, C>").count(),
                usize::from(!hoisted)
            );
            assert_eq!(
                code.matches("value = __Child_0_model_modelValue_value;")
                    .count(),
                1
            );
        }
    }

    #[test]
    fn strict_model_inference_in_generic_scope_calls_the_factory() {
        for hoisted in [false, true] {
            let code = model_projection(hoisted, Some("T"));
            let factory =
                crate::virtual_ts::helpers::shared_types::EMIT_PROPS_FACTORY.select(hoisted);
            let expected = vize_carton::cstr!(
                "  const __Child_0_model_modelValue_props = (undefined as unknown as {factory}<__Child_Component_0>)(undefined as unknown as __Child_Component_0)({{"
            );
            assert_eq!(model_calls(&code), [expected.as_str()], "{code}");
            assert_eq!(code.matches("type __vize_emit_resolver<L, C>").count(), 0);
        }
    }
}
