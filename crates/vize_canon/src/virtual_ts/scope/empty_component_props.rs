//! Required-prop checks for component usages without authored named values.

use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use vize_carton::CompactString;
use vize_carton::FxHashSet;
use vize_carton::append;
use vize_carton::cstr;
use vize_carton::profile;
use vize_croquis::Croquis;
use vize_croquis::croquis::ComponentUsage;

use crate::virtual_ts::component_reference::component_binding_reference;
use crate::virtual_ts::expressions::generate_component_prop_checks;
use crate::virtual_ts::expressions::{ComponentPropCheckContext, ComponentPropSource};
use crate::virtual_ts::types::{VirtualTsOptions, VizeMapping};

use super::component_event_navigation;
use super::component_prop_checker::has_inference_props;
use super::component_slots::{ComponentSlotCheckMeta, generate_component_slot_checks};
use super::context::{ComponentPropsContext, VForPropsContext};
use super::explicit_generics::ExplicitGenerics;

pub(super) fn is_empty_props_usage(usage: &ComponentUsage) -> bool {
    !has_inference_props(usage) && usage.spread_props.is_empty()
}

/// Keep empty and dynamic-name-only calls out of the template's control-flow
/// graph. Each uninvoked arrow is still type-checked and preserves the call's
/// TS2345 diagnostic and source mapping, while TypeScript analyzes every usage
/// in its own tiny control-flow graph instead of hitting TS2563 (#3527).
pub(super) fn generate_empty_root_checks(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &ComponentPropsContext<'_, '_>,
    usages: &[(usize, &ComponentUsage)],
    closure_scope_ids: &FxHashSet<u32>,
) {
    let root_usages: Vec<_> = usages
        .iter()
        .copied()
        .filter(|(_, usage)| {
            !closure_scope_ids.contains(&usage.scope_id.as_u32()) && is_empty_props_usage(usage)
        })
        .collect();
    if root_usages.is_empty() {
        return;
    }

    let mut empty_context = EmptyChecksContext {
        ts,
        mappings,
        summary: ctx.summary,
        options: ctx.options,
        template_ast: ctx.template_ast,
        syntactic_type_only_imported_names: ctx.syntactic_type_only_imported_names,
        template_binding_access: ctx.template_binding_access,
        source_context: ctx.source_context(),
        indent: "  ",
        typed_fallthrough_values: ctx.typed_fallthrough_values,
        hoist_shared_preamble: ctx.hoist_shared_preamble,
        experimental_strict_slot_children: ctx.experimental_strict_slot_children,
        explicit_generics: ctx.explicit_generics,
    };
    generate_empty_checks(&mut empty_context, &root_usages);
}

/// A closure usage moved to its expectation owner keeps the isolated arrow
/// its scope's replay gives it, alone.
pub(super) fn generate_moved_empty_checks(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &ComponentPropsContext<'_, '_>,
    usage: (usize, &ComponentUsage),
    indent: &str,
) {
    let mut empty_context = EmptyChecksContext {
        ts,
        mappings,
        summary: ctx.summary,
        options: ctx.options,
        template_ast: ctx.template_ast,
        syntactic_type_only_imported_names: ctx.syntactic_type_only_imported_names,
        template_binding_access: ctx.template_binding_access,
        source_context: ctx.source_context(),
        indent,
        typed_fallthrough_values: ctx.typed_fallthrough_values,
        hoist_shared_preamble: ctx.hoist_shared_preamble,
        experimental_strict_slot_children: ctx.experimental_strict_slot_children,
        explicit_generics: ctx.explicit_generics,
    };
    generate_empty_checks(&mut empty_context, &[usage]);
}

struct EmptyChecksContext<'a, 'template, 'b> {
    ts: &'b mut crate::virtual_ts::TextBuf,
    mappings: &'b mut Vec<VizeMapping>,
    summary: &'a Croquis,
    options: &'a VirtualTsOptions,
    template_ast: Option<&'a vize_relief::RootNode<'template>>,
    syntactic_type_only_imported_names: &'a FxHashSet<CompactString>,
    template_binding_access: &'a TemplateBindingAccess<'a>,
    source_context: ComponentPropSource<'a>,
    indent: &'b str,
    typed_fallthrough_values: bool,
    hoist_shared_preamble: bool,
    experimental_strict_slot_children: bool,
    explicit_generics: &'a ExplicitGenerics,
}

fn generate_empty_checks(
    ctx: &mut EmptyChecksContext<'_, '_, '_>,
    usages: &[(usize, &ComponentUsage)],
) {
    let ts = &mut *ctx.ts;
    let mappings = &mut *ctx.mappings;
    let indent = ctx.indent;
    let arrow_indent = cstr!("{indent}  ");
    let body_indent = cstr!("{indent}    ");
    append!(*ts, "{indent}void [\n");
    for &(idx, usage) in usages {
        let component_ref = ctx.explicit_generics.usage_reference(
            usage.start,
            component_binding_reference(
                ctx.summary,
                ctx.options,
                ctx.syntactic_type_only_imported_names,
                usage.name.as_str(),
            ),
        );
        append!(*ts, "{arrow_indent}() => {{\n");
        let mut check_context = ComponentPropCheckContext::new(
            ts,
            mappings,
            ctx.template_binding_access,
            ctx.source_context,
            body_indent.as_str(),
        )
        .typed_fallthrough_values(ctx.typed_fallthrough_values)
        .hoist_shared_preamble(ctx.hoist_shared_preamble);
        profile!(
            "canon.virtual_ts.empty_component_prop_checks",
            generate_component_prop_checks(&mut check_context, usage, idx, component_ref.as_str())
        );
        profile!(
            "canon.virtual_ts.empty_component_slot_checks",
            generate_component_slot_checks(
                &mut check_context,
                usage,
                idx,
                component_ref.as_str(),
                ComponentSlotCheckMeta {
                    summary: ctx.summary,
                    options: ctx.options,
                    syntactic_type_only_imported_names: ctx.syntactic_type_only_imported_names,
                    template_ast: ctx.template_ast,
                    experimental_strict_slot_children: ctx.experimental_strict_slot_children,
                },
            )
        );
        append!(*ts, "{arrow_indent}}},\n");
    }
    append!(*ts, "{indent}];\n");
}

/// Emit ordinary checks directly in their closure and isolate only the empty
/// checks that would otherwise inflate that closure's control-flow graph.
pub(super) fn generate_scope_checks(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &VForPropsContext<'_, '_>,
    scope_id: u32,
    indent: &str,
) {
    // Everything below, nested slot hosts included, may read these.
    ctx.dynamic_aliases
        .emit_scope(ts, scope_id, indent, |ts, start| {
            if let Some(source) = ctx.source_context.template {
                ctx.explicit_generics.emit_usage(
                    ts,
                    None,
                    (source, ctx.source_context.offset),
                    start,
                    vize_croquis::drawer::dynamic_component_alias(start).as_str(),
                    indent,
                );
            }
        });
    let Some(usages) = ctx.components_by_scope.get(&scope_id) else {
        return;
    };
    super::component_props::emit_scoped_usage_declarations(ts, mappings, ctx, usages);
    // Supplemental rows never gain an event/navigation/resolver arm. Keep
    // the ordinary path borrowed, with no filtering allocation.
    let navigation_rows;
    let navigation_usages = if let Some(supplemental) = ctx.legacy_scalar_callbacks {
        navigation_rows = usages
            .iter()
            .copied()
            .filter(|(_, usage)| !supplemental.contains_key(&usage.start))
            .collect::<Vec<_>>();
        &navigation_rows
    } else {
        usages
    };
    component_event_navigation::emit_scoped_event_references(
        ts,
        mappings,
        ctx,
        navigation_usages,
        indent,
    );
    for &(idx, usage) in usages {
        if is_empty_props_usage(usage) {
            continue;
        }
        if let Some(callbacks) = ctx
            .legacy_scalar_callbacks
            .and_then(|rows| rows.get(&usage.start))
        {
            let component_ref = ctx.explicit_generics.usage_reference(
                usage.start,
                component_binding_reference(
                    ctx.summary,
                    ctx.options,
                    ctx.syntactic_type_only_imported_names,
                    usage.name.as_str(),
                ),
            );
            let mut check_context = ComponentPropCheckContext::new(
                ts,
                mappings,
                ctx.template_binding_access,
                ctx.source_context,
                indent,
            )
            .hoist_shared_preamble(ctx.hoist_shared_preamble);
            check_context.legacy_scalar_callback_props = Some(callbacks);
            generate_component_prop_checks(&mut check_context, usage, idx, component_ref.as_str());
            continue;
        }
        profile!("canon.virtual_ts.component_prop_checks", {
            let component_ref = ctx.explicit_generics.usage_reference(
                usage.start,
                component_binding_reference(
                    ctx.summary,
                    ctx.options,
                    ctx.syntactic_type_only_imported_names,
                    usage.name.as_str(),
                ),
            );
            let mut check_context = ComponentPropCheckContext::new(
                ts,
                mappings,
                ctx.template_binding_access,
                ctx.source_context,
                indent,
            )
            .strict_v_model(ctx.strict_v_model)
            .gated_model_inference(ctx.gated_model_inference)
            .typed_fallthrough_values(ctx.typed_fallthrough_values)
            .hoist_shared_preamble(ctx.hoist_shared_preamble);
            generate_component_prop_checks(&mut check_context, usage, idx, component_ref.as_str());
            generate_component_slot_checks(
                &mut check_context,
                usage,
                idx,
                component_ref.as_str(),
                ComponentSlotCheckMeta {
                    summary: ctx.summary,
                    options: ctx.options,
                    syntactic_type_only_imported_names: ctx.syntactic_type_only_imported_names,
                    template_ast: ctx.template_ast,
                    experimental_strict_slot_children: ctx.experimental_strict_slot_children,
                },
            );
        });
    }
    let empty_usages: Vec<_> = usages
        .iter()
        .copied()
        .filter(|(_, usage)| is_empty_props_usage(usage))
        .collect();
    if !empty_usages.is_empty() {
        let mut empty_context = EmptyChecksContext {
            ts,
            mappings,
            summary: ctx.summary,
            options: ctx.options,
            template_ast: ctx.template_ast,
            syntactic_type_only_imported_names: ctx.syntactic_type_only_imported_names,
            template_binding_access: ctx.template_binding_access,
            source_context: ctx.source_context,
            indent,
            typed_fallthrough_values: ctx.typed_fallthrough_values,
            hoist_shared_preamble: ctx.hoist_shared_preamble,
            experimental_strict_slot_children: ctx.experimental_strict_slot_children,
            explicit_generics: ctx.explicit_generics,
        };
        generate_empty_checks(&mut empty_context, &empty_usages);
    }
}
