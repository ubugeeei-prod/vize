//! `v-slot` scope emission and the slot-payload type the scope's parameter is
//! annotated with.
//!
//! A scoped slot's payload is a function of the child's *instantiated* generic
//! parameters, so it can only be derived from a call that passes the authored
//! props. `vue-tsc` calls the child's functional component with the props
//! object and reads `slots` off the result; probing the child's construct
//! signature at the type level instead erases every type parameter to its
//! constraint even when the props determine it. This module emits the
//! equivalent call — see [`crate::virtual_ts::expressions::generate_slot_host_binding`]
//! — and annotates the slot function from its result.

use crate::virtual_ts::scope::ScopeMappings;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use vize_carton::FxHashSet;
use vize_carton::String;
use vize_carton::append;
use vize_carton::cstr;
use vize_carton::profile;
use vize_semantic::{Croquis, Scope, ScopeKind, VSlotScopeData};

use crate::virtual_ts::expressions::{
    ComponentPropSource, ExpressionListEmitContext, generate_expressions,
    generate_slot_host_binding,
};
use crate::virtual_ts::helpers::to_safe_identifier_fragment;
use crate::virtual_ts::types::{VirtualTsOptions, VizeMapping};

use super::children::generate_child_scopes;
use super::context::{ScopeGenContext, VForPropsContext};
use super::explicit_generics::ExplicitGenerics;
use crate::virtual_ts::component_reference::component_binding_reference_with_provider;

use super::emit::{
    emit_slot_annotation_check, emit_slot_function_open, slot_parameter,
    split_slot_pattern_annotation,
};
use super::slot_outlet_props::generate_scope_slot_outlet_checks;

mod keyed;
mod mapping;
mod payload;

use mapping::map_slot_props_pattern;
pub(crate) use payload::emit_slot_payload_helpers;
use payload::find_slot_host;

/// Everything the payload type needs that differs between the two emitters.
struct SlotPayloadContext<'a> {
    component_binding_check: super::context::ComponentBindingCheck<'a>,
    summary: &'a Croquis,
    options: &'a VirtualTsOptions,
    syntactic_type_only_imported_names: &'a FxHashSet<vize_carton::CompactString>,
    template_binding_access: &'a TemplateBindingAccess<'a>,
    source_context: ComponentPropSource<'a>,
    /// Name prefix of the host binding. The two emitters share a block scope:
    /// the props pass reads the template pass's host wherever that host is
    /// visible, and declares its own only where it is not.
    binding_prefix: &'a str,
    /// The host binding (and a dynamic slot name's binding) already exist
    /// under `binding_prefix` in this block: annotate from them, emit nothing.
    reuse_host: bool,
    indent: &'a str,
    hoist_shared_preamble: bool,
    explicit_generics: &'a ExplicitGenerics,
}

/// The slot a `v-slot` scope binds: the payload its parameter is annotated
/// with, and the declared member an authored annotation is checked against.
struct SlotTypes {
    payload: String,
    member: String,
}

impl SlotTypes {
    fn unresolved() -> Self {
        Self {
            payload: "any".into(),
            member: "any".into(),
        }
    }
}

/// The non-nullable slot member `name` (a type) selects from the host
/// `binding`, under the payload helper's rules for `any` hosts and
/// `string`-typed names; a missing member is `any`, as the payload is.
fn slot_member_type(binding: &str, name: &str) -> String {
    let non_nullable = crate::virtual_ts::generated_names::lib("NonNullable");
    let member = cstr!(
        "({{ [__K in keyof __H & {name}]-?: {non_nullable}<__H[__K]> }}[keyof __H & {name}] extends infer __M ? [__M] extends [never] ? any : __M : any)"
    );
    cstr!(
        "typeof {binding} extends infer __H ? 0 extends (1 & __H) ? any : string extends {name} ? (string extends keyof __H ? {member} : any) : {member} : never"
    )
}

/// Emit the host binding when the slot sits on a resolvable child, and return
/// the slot types its scope reads.
fn slot_payload_type(
    ts: &mut crate::virtual_ts::TextBuf,
    ctx: &SlotPayloadContext<'_>,
    scope: &Scope,
    data: &VSlotScopeData,
) -> SlotTypes {
    let summary = ctx.summary;
    let name_is_static = summary.scopes.is_v_slot_name_static(scope.id);
    let Some(component) = data.component.as_deref() else {
        return SlotTypes::unresolved();
    };
    let host = find_slot_host(summary, scope, component);
    let (resolved, has_provider_value) = component_binding_reference_with_provider(
        summary,
        ctx.options,
        ctx.syntactic_type_only_imported_names,
        component,
    );
    let component_ref = match &host {
        Some(usage) => ctx.explicit_generics.usage_reference(usage.start, resolved),
        None => resolved,
    };
    let binding = cstr!("{}{}", ctx.binding_prefix, scope.id.as_u32());
    if data.props_pattern.is_none() && !ctx.reuse_host {
        let (binding, component) = (binding.as_str(), component_ref.as_str());
        return payload::unread_slot_types(ts, ctx, scope, host.as_ref(), binding, component);
    }
    if ctx.reuse_host {
        // Declared by the template pass in this block.
    } else if let Some(usage) = &host {
        generate_slot_host_binding(
            ts,
            usage,
            binding.as_str(),
            component_ref.as_str(),
            ctx.template_binding_access,
            ctx.indent,
            (ctx.source_context, ctx.hoist_shared_preamble),
        );
    } else {
        let slot_host_slots = crate::virtual_ts::helpers::shared_types::SLOT_HOST_SLOTS
            .select(ctx.hoist_shared_preamble);
        append!(
            *ts,
            "{}const {binding} = undefined as unknown as {slot_host_slots}<typeof {component_ref}>;\n",
            ctx.indent
        );
    }

    let slot_payload =
        crate::virtual_ts::helpers::shared_types::SLOT_PAYLOAD.select(ctx.hoist_shared_preamble);

    // A real value binding can be declared `any` or be a compiler error type
    // from an unresolved import. Pass that exact type through the payload
    // helper; inventing an error type for both hides authored slot diagnostics.
    // Registry owners retain the exact declared entry; absent keys keep the
    // existing missing-provider policy.
    let provider = if has_provider_value {
        cstr!(", typeof {component_ref}")
    } else if let Some(keys) = host.as_ref().and_then(|usage| {
        ctx.component_binding_check
            .registry_slot_provider(usage.start)
    }) {
        let registered = crate::virtual_ts::helpers::shared_types::REGISTERED_SLOT_PROVIDER
            .select(ctx.hoist_shared_preamble);
        let mut provider = cstr!(", {registered}<import(\"vue\").GlobalComponents");
        for key in keys {
            provider.push_str(", ");
            crate::virtual_ts::helpers::push_ts_string_literal(&mut provider, key);
        }
        provider.push('>');
        provider
    } else {
        String::default()
    };
    let name_type = if name_is_static {
        cstr!("\"{}\"", data.name.as_str())
    } else {
        let name_binding = cstr!("{binding}_name");
        if !ctx.reuse_host {
            let name = crate::virtual_ts::expressions::rewrite_reserved_template_binding(
                data.name.as_str(),
                ctx.template_binding_access,
            )
            .unwrap_or_else(|| data.name.clone());
            ts.push_str(
                dynamic_slot_name_binding(ctx.indent, name_binding.as_str(), name.as_str())
                    .as_str(),
            );
        }
        cstr!("typeof {name_binding}.name")
    };
    // A type-level index into intersected generic mapped slots can pick
    // the last callback even for an explicitly declared property. A value
    // read preserves that property's own signature. Keep the original host
    // when only the optional lookup guard supplies the member.
    let payload_host = if name_is_static && summary.scopes.iter().any(|scope| {
        matches!(scope.data(), vize_semantic::ScopeData::ScriptSetup(setup) if setup.generic.is_some())
    }) {
        let selected = cstr!("{binding}_selected");
        if !ctx.reuse_host {
            append!(
                *ts,
                "{}const {selected} = {{ [{name_type}]: ({binding} as typeof {binding} & {{ [{name_type}]?: unknown }})[{name_type}] }};\n",
                ctx.indent
            );
        }
        cstr!("unknown extends typeof {selected}[{name_type}] ? typeof {binding} : typeof {selected}")
    } else {
        cstr!("typeof {binding}")
    };
    let types = SlotTypes {
        payload: cstr!("{slot_payload}<{payload_host}, {name_type}{provider}>"),
        member: slot_member_type(binding.as_str(), name_type.as_str()),
    };
    if !name_is_static && let Some(usage) = &host && summary.scopes.iter().any(|scope| {
        matches!(scope.data(), vize_semantic::ScopeData::ScriptSetup(setup) if setup.generic.is_some())
    }) {
        keyed::resolve(ts, ctx, usage, (&binding, &component_ref), types)
    } else { types }
}

fn dynamic_slot_name_binding(indent: &str, binding: &str, name: &str) -> String {
    let isolated_name = crate::virtual_ts::expressions::isolate_incomplete_expression(name);
    let name = isolated_name.as_str();
    cstr!("{indent}const {binding} = {{ name: ({name}) }} as const;\n")
}

/// Generate a `v-slot` scope's closure: the host binding, the slot function,
/// the expressions authored inside it and its nested scopes.
pub(super) fn generate_v_slot_scope(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut ScopeMappings<'_>,
    ctx: &ScopeGenContext<'_, '_>,
    scope: &Scope,
    data: &VSlotScopeData,
    indent: &str,
    inner_indent: &str,
) {
    let scope_id = scope.id.as_u32();
    append!(*ts, "\n{indent}// v-slot scope: #{}\n", data.name);
    let props_pattern = slot_props_pattern(data, scope_id);
    let binding_pattern = slot_parameter(props_pattern.as_str()).pattern.text;
    let safe_slot_name = to_safe_identifier_fragment(data.name.as_str());
    let slot_types = slot_payload_type(
        ts,
        &SlotPayloadContext {
            component_binding_check: ctx.component_binding_check,
            summary: ctx.summary,
            options: ctx.virtual_ts_options,
            syntactic_type_only_imported_names: ctx.syntactic_type_only_imported_names,
            template_binding_access: ctx.template_binding_access,
            source_context: ComponentPropSource::new(
                ctx.template_source,
                ctx.template_offset,
                &ctx.summary.scopes,
            )
            .with_model_modifiers(ctx.checks.model_modifiers)
            .with_diagnostic_ownership(ctx.checks.diagnostic_ownership),
            binding_prefix: TEMPLATE_HOST_PREFIX,
            reuse_host: false,
            indent,
            hoist_shared_preamble: ctx.hoist_shared_preamble,
            explicit_generics: ctx.explicit_generics,
        },
        scope,
        data,
    );
    let capture_slots = ctx.slot_outlets.captures_scope(ctx.summary, scope.id);
    let function_name = if capture_slots {
        cstr!("__vize_slot_scope_{scope_id}")
    } else {
        cstr!("_slot_{safe_slot_name}_{scope_id}")
    };
    let pattern_offset = ctx.summary.scopes.v_slot_pattern_offset(scope.id);
    emit_slot_function_open(
        ts,
        indent,
        function_name.as_str(),
        props_pattern.as_str(),
        &slot_types.payload,
        capture_slots,
        |ts, generated_parts| {
            map_slot_props_pattern(
                mappings,
                scope,
                pattern_offset,
                ctx.template_offset,
                props_pattern.as_str(),
                ts,
                generated_parts,
            );
            // Only this pass checks the annotation; the props pass replays
            // the same scope and would report it twice.
            if let Some((_, annotation)) = split_slot_pattern_annotation(props_pattern.as_str())
                && let Some(pattern_offset) = pattern_offset
            {
                emit_slot_annotation_check(
                    ts,
                    mappings.diagnostics,
                    inner_indent,
                    slot_types.member.as_str(),
                    annotation,
                    (ctx.template_offset + pattern_offset) as usize,
                );
            }
            if data.prop_names.is_empty() {
                // A retained complex pattern can have no extracted names when
                // its defaults exceed the binding extractor. Re-emitting that
                // pattern as an expression would turn destructuring defaults
                // into an invalid object literal.
                if oxc_syntax::identifier::is_identifier_name(binding_pattern) {
                    vize_shared_lib::emit_ts!(ts, "{inner_indent}void {binding_pattern};\n");
                }
            } else {
                // Destructured: void each extracted prop name
                for prop_name in data.prop_names.iter() {
                    vize_shared_lib::emit_ts!(ts, "{inner_indent}void {prop_name};\n");
                }
            }
            super::node::emit_scope_usage_bindings(ts, mappings, ctx, scope_id, inner_indent);

            if ctx.expect_splices.has_scope(scope_id) {
                ctx.expect_splices.generate_expressions(
                    ts,
                    mappings,
                    ctx,
                    scope_id,
                    inner_indent,
                    None,
                );
            } else if let Some(exprs) = ctx.expressions_by_scope.get(&scope_id)
                && ctx.check_options.check_template_bindings
            {
                generate_expressions(
                    ts,
                    mappings,
                    exprs,
                    ctx.template_binding_access,
                    &ExpressionListEmitContext::new(
                        ctx.skipped_expression_ranges,
                        ctx.template_offset,
                        inner_indent,
                        ctx.checks,
                    ),
                );
            }
            generate_scope_slot_outlet_checks(ts, mappings, scope_id, ctx, inner_indent);

            // Recursively generate child scopes inside this closure
            profile!(
                "canon.virtual_ts.child_scopes",
                generate_child_scopes(ts, mappings, ctx, scope_id, inner_indent)
            );
            if capture_slots {
                ctx.slot_outlets
                    .emit_result(ts, ctx.summary, Some(scope.id), inner_indent);
            }
        },
    );
}

/// Generate the component prop checks that live inside a `v-slot` scope.
pub(super) fn generate_v_slot_props_scope(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &VForPropsContext<'_, '_>,
    scope: &Scope,
    data: &VSlotScopeData,
    indent: &str,
    inner_indent: &str,
) {
    let scope_id = scope.id.as_u32();
    let props_pattern = slot_props_pattern(data, scope_id);
    let binding_pattern = slot_parameter(props_pattern.as_str()).pattern.text;
    let safe_slot_name = to_safe_identifier_fragment(data.name.as_str());
    append!(
        *ts,
        "\n{indent}// Component props in v-slot scope: #{}\n",
        data.name
    );
    // Without a slot binding nothing reads the payload, so skip the host
    // inference; the template-scope pass keeps the host other checks use.
    let props_type = if data.props_pattern.is_none() {
        String::from("unknown")
    } else {
        // The template pass declared this slot's host in the block both
        // passes share, unless a closure scope between the slot and the
        // template root put it inside that closure's own replay. Reading it
        // spares a second inference call against the child's constructor.
        let reuse_host = host_shares_template_block(ctx.summary, scope);
        slot_payload_type(
            ts,
            &SlotPayloadContext {
                component_binding_check: ctx.component_binding_check,
                summary: ctx.summary,
                options: ctx.options,
                syntactic_type_only_imported_names: ctx.syntactic_type_only_imported_names,
                template_binding_access: ctx.template_binding_access,
                source_context: ctx.source_context,
                binding_prefix: if reuse_host {
                    TEMPLATE_HOST_PREFIX
                } else {
                    "__vize_slot_props_host_"
                },
                reuse_host,
                indent,
                hoist_shared_preamble: ctx.hoist_shared_preamble,
                explicit_generics: ctx.explicit_generics,
            },
            scope,
            data,
        )
        .payload
    };
    // The pattern stays unmapped: the template pass maps the same pattern,
    // and a second mapped copy would report each of its diagnostics twice.
    emit_slot_function_open(
        ts,
        indent,
        cstr!("_slot_props_{safe_slot_name}_{scope_id}").as_str(),
        props_pattern.as_str(),
        &props_type,
        false,
        |ts, _| {
            // Mark slot prop variables as used
            if data.prop_names.is_empty() {
                if oxc_syntax::identifier::is_identifier_name(binding_pattern) {
                    vize_shared_lib::emit_ts!(ts, "{inner_indent}void {binding_pattern};\n");
                }
            } else {
                for prop_name in data.prop_names.iter() {
                    vize_shared_lib::emit_ts!(ts, "{inner_indent}void {prop_name};\n");
                }
            }
            super::empty_component_props::generate_scope_checks(
                ts,
                mappings,
                ctx,
                scope_id,
                inner_indent,
            );
            super::component_props::recurse_child_closure_scopes(
                ts,
                mappings,
                ctx,
                scope_id,
                inner_indent,
            );
        },
    );
}

/// Host binding prefix of the template pass, `__vize_slot_host_<scope>`.
const TEMPLATE_HOST_PREFIX: &str = "__vize_slot_host_";

/// Whether the template pass declared this slot's host in the block the props
/// pass also writes to. Each pass replays a `v-for`, `v-slot`, `v-match` or
/// `v-when` ancestor as its own closure, so a host declared inside one is out
/// of the other's scope; every other ancestor leaves both passes in the
/// template's block.
fn host_shares_template_block(summary: &Croquis, scope: &Scope) -> bool {
    let mut parent = scope.parent();
    while let Some(parent_id) = parent {
        let Some(ancestor) = summary.scopes.get_scope(parent_id) else {
            return false;
        };
        if matches!(
            ancestor.kind,
            ScopeKind::VFor | ScopeKind::VSlot | ScopeKind::VMatch | ScopeKind::VWhen
        ) {
            return false;
        }
        parent = ancestor.parent();
    }
    true
}

fn slot_props_pattern(data: &VSlotScopeData, scope_id: u32) -> String {
    data.props_pattern
        .as_ref()
        .map(|pattern| pattern.as_str().into())
        .unwrap_or_else(|| cstr!("__vize_slot_props_{scope_id}"))
}

#[cfg(test)]
mod tests {
    use super::dynamic_slot_name_binding;

    #[test]
    fn incomplete_dynamic_slot_name_keeps_payload_lookup_parseable() {
        assert_eq!(
            dynamic_slot_name_binding("  ", "__slot_name", "names.").as_str(),
            "  const __slot_name = { name: (((names. x) as any)) } as const;\n"
        );
    }
}
