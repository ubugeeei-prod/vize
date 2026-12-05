//! Runtime prop declarations for function-mode script assembly.
use super::prop_types::{prop_types_from_context, resolve_prop_type};
use crate::compile_script::props::{
    WithDefaultsValues, add_null_to_runtime_type,
    normalize_destructure_default_value_with_factory as normalize_default, runtime_prop_key,
};
use crate::script::{PropsDestructuredBindings, ScriptCompileContext};
use vize_carton::string_builder::TextBuf;
use vize_carton::{String, ToCompactString};

/// Emit props definition to the output buffer.
///
/// Handles regular defineProps, destructured props with defaults, and type-based props.
pub(super) fn emit_props_definition(
    output: &mut TextBuf,
    ctx: &ScriptCompileContext,
    has_props_destructure: bool,
    needs_prop_type: bool,
    is_ts: bool,
    with_defaults: Option<&WithDefaultsValues>,
) {
    if let Some(defaults) = with_defaults {
        if let Some(decl) = crate::compile_script::inline::build_user_props_decl(
            ctx,
            is_ts,
            needs_prop_type,
            defaults.runtime_expression.is_some(),
            Some(defaults),
            false,
        ) {
            output.push_str("  props: ");
            output.push_str(&decl);
            output.push_str(",\n");
        }
        return;
    }
    if let (true, Some(destructure)) =
        (has_props_destructure, ctx.macros.props_destructure.as_ref())
    {
        // Check if there are any defaults
        let has_defaults = destructure.bindings.values().any(|b| b.default.is_some());

        if has_defaults {
            // Use mergeDefaults format: _mergeDefaults(runtimeProps, { prop2: default })
            // Get the original props argument from defineProps (or generate from type args)
            let original_props: String = if let Some(ref props_macro) = ctx.macros.define_props {
                if let Some(ref type_args) = props_macro.type_args {
                    let prop_types = prop_types_from_context(ctx, type_args);
                    if prop_types.is_empty() {
                        if let Some(ref destructure) = ctx.macros.props_destructure {
                            destructured_props_runtime_decl(destructure)
                        } else {
                            "{}".to_compact_string()
                        }
                    } else {
                        let mut names: Vec<_> =
                            prop_types.iter().map(|(n, _)| n.as_str()).collect();
                        names.sort();
                        let mut s = String::from("{ ");
                        for (i, name) in names.iter().enumerate() {
                            if i > 0 {
                                s.push_str(", ");
                            }
                            let key = runtime_prop_key(name);
                            s.push_str(key.as_str());
                            s.push_str(": {}");
                        }
                        s.push_str(" }");
                        s
                    }
                } else if !props_macro.args.is_empty() {
                    String::from(props_macro.args.as_str())
                } else {
                    "[]".to_compact_string()
                }
            } else {
                "[]".to_compact_string()
            };

            output.push_str("  props: /*@__PURE__*/_mergeDefaults(");
            output.push_str(&original_props);
            output.push_str(", {\n");

            for (key, binding) in &destructure.bindings {
                if let Some(ref default_val) = binding.default {
                    output.push_str("  ");
                    output.push_str(key);
                    output.push_str(": ");
                    let default_val = normalize_default(default_val, binding.default_needs_factory);
                    output.push_str(&default_val);
                    output.push('\n');
                }
            }
            output.push_str("}),\n");
        } else {
            // No defaults - just use the original props array
            if let Some(ref props_macro) = ctx.macros.define_props
                && !props_macro.args.is_empty()
            {
                output.push_str("  props: ");
                output.push_str(&props_macro.args);
                output.push_str(",\n");
            } else if let Some(ref props_macro) = ctx.macros.define_props
                && props_macro.type_args.is_some()
            {
                let prop_types = props_macro
                    .type_args
                    .as_ref()
                    .map(|type_args| prop_types_from_context(ctx, type_args))
                    .unwrap_or_default();
                if prop_types.is_empty() {
                    output.push_str("  props: ");
                    output.push_str(&destructured_props_runtime_decl(destructure));
                    output.push_str(",\n");
                } else {
                    output.push_str("  props: {\n");
                    let mut names: Vec<_> = prop_types.iter().map(|(n, _)| n.as_str()).collect();
                    names.sort();
                    for name in names {
                        output.push_str("    ");
                        let key = runtime_prop_key(name);
                        output.push_str(&key);
                        output.push_str(": {},\n");
                    }
                    output.push_str("  },\n");
                }
            }
        }
    } else if let Some(ref props_macro) = ctx.macros.define_props {
        if let Some(ref type_args) = props_macro.type_args {
            // For type-based props, extract full prop definitions
            let prop_types = prop_types_from_context(ctx, type_args);
            if !prop_types.is_empty() {
                output.push_str("  props: {\n");
                // Sort props for deterministic output
                let mut sorted_props: Vec<_> = prop_types.iter().collect();
                sorted_props.sort_by(|a, b| a.0.cmp(&b.0));
                for (name, prop_type) in sorted_props {
                    let resolved_js_type = resolve_prop_type(prop_type, ctx);
                    let runtime_js_type =
                        add_null_to_runtime_type(&resolved_js_type, prop_type.nullable);
                    output.push_str("    ");
                    let key = runtime_prop_key(name);
                    output.push_str(&key);
                    output.push_str(": { type: ");
                    output.push_str(&runtime_js_type);
                    if needs_prop_type && let Some(ref ts_type) = prop_type.ts_type {
                        if resolved_js_type == "null" {
                            output.push_str(" as unknown as PropType<");
                        } else {
                            output.push_str(" as PropType<");
                        }
                        // Normalize multi-line types to single line
                        let normalized: String =
                            String::from(ts_type.split_whitespace().collect::<Vec<_>>().join(" "));
                        output.push_str(&normalized);
                        output.push('>');
                    }
                    if prop_type.optional {
                        output.push_str(", required: false");
                    }
                    if prop_type.skip_check {
                        output.push_str(", skipCheck: true");
                    }
                    output.push_str(" },\n");
                }
                output.push_str("  },\n");
            }
        } else if !props_macro.args.is_empty() {
            output.push_str("  props: ");
            output.push_str(&props_macro.args);
            output.push_str(",\n");
        }
    }
}

fn destructured_props_runtime_decl(destructure: &PropsDestructuredBindings) -> String {
    let mut decl = String::from("{ ");
    for (i, key) in destructure.keys.iter().enumerate() {
        if i > 0 {
            decl.push_str(", ");
        }
        decl.push_str(key.as_str());
        decl.push_str(": {}");
    }
    decl.push_str(" }");
    decl
}
