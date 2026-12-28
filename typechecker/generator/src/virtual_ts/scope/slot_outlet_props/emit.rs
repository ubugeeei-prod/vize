use crate::virtual_ts::generated_names::push_lib_text;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use vize_carton::{FxHashMap, String, append};

use crate::virtual_ts::{
    expressions::ComponentPropSource, helpers::to_camel_case, types::VizeMapping,
};

use super::super::context::{ScopeGenContext, ScopeMappings};
use super::super::vif_guard::append_ignored_vif_guard_open;
use super::SlotOutlet;
use super::literal::append_slot_outlet_literal;

struct SlotOutletCheckContext<'a> {
    slot_outlets_by_scope: &'a FxHashMap<u32, Vec<SlotOutlet>>,
    template_binding_access: &'a TemplateBindingAccess<'a>,
    source_context: ComponentPropSource<'a>,
    slots_type_ref: &'a str,
    slot_name_type: Option<&'a str>,
    indent: &'a str,
    infer: bool,
    generic: bool,
}

struct PayloadType {
    text: String,
}

/// Declare the outlet helper aliases a component references: the static and
/// dynamic payload resolvers, and the spread helper, each only when an outlet
/// needs it.
pub(super) fn emit_slot_outlet_helpers(
    ts: &mut crate::virtual_ts::TextBuf,
    slot_outlets_by_scope: &FxHashMap<u32, Vec<SlotOutlet>>,
    check_names: bool,
    name_helper: &str,
    name_bounds: &[(String, String)],
) {
    let mut has_outlet = false;
    let mut needs_static_spread = false;
    let mut needs_dynamic_spread = false;
    let mut needs_key = false;
    let mut needs_name_check = false;
    for outlet in slot_outlets_by_scope
        .values()
        .flat_map(|outlets| outlets.iter())
    {
        has_outlet = true;
        needs_name_check |= check_names && !outlet.name_is_dynamic;
        if !outlet.spread_props.is_empty() {
            if outlet.name_is_dynamic {
                needs_dynamic_spread = true;
            } else {
                needs_static_spread = true;
            }
        }
        if outlet
            .props
            .iter()
            .any(|prop| !prop.name_is_dynamic && to_camel_case(prop.name.as_str()) == "key")
        {
            needs_key = true;
        }
    }
    if !has_outlet {
        return;
    }
    let needs_spread = needs_static_spread || needs_dynamic_spread;

    // Match Vue's functional-slot normalization without erasing overloaded call signatures.
    push_lib_text(
        ts,
        "  function __vizeSlotOutlet<S>(slot: S): S extends () => infer R ? (props: {}) => R : NonNullable<S> { return slot as any; }\n",
    );
    if needs_name_check {
        // Structural bounds admit extra keys in their subtypes; scalar key
        // constraints retain their exact literal/union surface.
        ts.push_str("  type ");
        ts.push_str(name_helper);
        push_lib_text(
            ts,
            "<T> = unknown extends T ? any : T extends object ? T & Record<PropertyKey, unknown> : T;\n",
        );
        for (name, bound) in name_bounds {
            append!(*ts, "  type {name} = {name_helper}<{bound}>;\n");
        }
    }
    // Payload aliases provide contextual typing for v-bind spreads.
    if needs_spread {
        ts.push_str("  type $SlotOutletFn = (...args: any[]) => any;\n");
    }
    if needs_static_spread {
        push_lib_text(
            ts,
            "  type $SlotOutletTarget<__S, __K extends PropertyKey> = Extract<NonNullable<__S[__K & keyof __S]>, $SlotOutletFn>;\n",
        );
        push_lib_text(
            ts,
            "  type $SlotOutletArgs<__S, __K extends PropertyKey> = [$SlotOutletTarget<__S, __K>] extends [never] ? [] : Parameters<$SlotOutletTarget<__S, __K>>;\n",
        );
        push_lib_text(
            ts,
            "  type $SlotOutletPayload<__S, __K extends PropertyKey> = [$SlotOutletArgs<__S, __K>] extends [[]] ? unknown : $SlotOutletArgs<__S, __K>[0];\n",
        );
    }
    if needs_dynamic_spread {
        push_lib_text(
            ts,
            "  type $DynamicSlotOutletTarget<__S> = Extract<NonNullable<__S>, $SlotOutletFn>;\n",
        );
        push_lib_text(
            ts,
            "  type $DynamicSlotOutletArgs<__S> = [$DynamicSlotOutletTarget<__S>] extends [never] ? [] : Parameters<$DynamicSlotOutletTarget<__S>>;\n",
        );
        ts.push_str(
            "  type $DynamicSlotOutletPayload<__S> = [$DynamicSlotOutletArgs<__S>] extends [[]] ? unknown : $DynamicSlotOutletArgs<__S>[0];\n",
        );
    }
    if needs_key {
        // `{ [name]: value }` with `name: "key"` is `{ key: V }`, so a required
        // slot `key` is present. The spread at the call site is not a fresh
        // object literal, so an undeclared vnode `key` is not an excess property.
        ts.push_str(
            "  function __vizeSlotOutletKey<V>(name: \"key\", value: V): { key: V } { return { [name]: value }; }\n",
        );
    }
    if needs_spread {
        ts.push_str("  type $SlotOutletObject<__T> = __T extends object ? __T : never;\n");
        // Intersecting known payloads with the expected type hides incompatible
        // members as `never`. Keep their authored types, including generic
        // conditional payloads, and apply the fallback only to non-object values.
        push_lib_text(
            ts,
            "  type $SlotOutletSpreadPayload<__Expected, __T> = $SlotOutletObject<__T> | (__T extends object ? never : __Expected & Record<string, unknown>);\n",
        );
        ts.push_str(
            "  function __vizeSlotOutletSpread<__Expected>() { return function <__T>(value: __T): $SlotOutletSpreadPayload<__Expected, __T> { return value as any; }; }\n",
        );
    }
}

pub(in crate::virtual_ts::scope) fn generate_scope_slot_outlet_checks(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut ScopeMappings<'_>,
    scope_id: u32,
    ctx: &ScopeGenContext<'_, '_>,
    indent: &str,
) {
    if !ctx.check_options.check_props {
        return;
    }
    // A declared slot only checks the outlet; an undeclared one still infers
    // its payload from it.
    if !ctx.check_options.check_slot_outlet_props && !ctx.slot_outlets.infer {
        return;
    }
    generate_slot_outlet_checks(
        ts,
        mappings,
        scope_id,
        SlotOutletCheckContext {
            slot_outlets_by_scope: &ctx.slot_outlets.by_scope,
            template_binding_access: ctx.template_binding_access,
            source_context: ComponentPropSource::new(
                ctx.template_source,
                ctx.template_offset,
                &ctx.summary.scopes,
            ),
            slots_type_ref: ctx.slot_outlets.slots_type.as_str(),
            slot_name_type: ctx.slot_outlets.name_type.as_deref(),
            indent,
            infer: ctx.slot_outlets.infer,
            generic: ctx.generic_component,
        },
    );
}

/// Emit the outlets of one scope: the inferred payload variables when the
/// component declares no slots, or the checked outlet calls against the
/// declared slots type otherwise.
fn generate_slot_outlet_checks(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut ScopeMappings<'_>,
    scope_id: u32,
    ctx: SlotOutletCheckContext<'_>,
) {
    let SlotOutletCheckContext {
        slot_outlets_by_scope,
        template_binding_access,
        source_context,
        slots_type_ref,
        slot_name_type,
        indent,
        infer,
        generic,
    } = ctx;
    let Some(outlets) = slot_outlets_by_scope.get(&scope_id) else {
        return;
    };

    for outlet in outlets {
        if let Some(ref guard) = outlet.vif_guard {
            append_ignored_vif_guard_open(ts, indent, guard, "Inference-only guard");
        }
        let expr_indent = if outlet.vif_guard.is_some() {
            let mut nested = String::from(indent);
            nested.push_str("  ");
            nested
        } else {
            String::from(indent)
        };
        if infer {
            append!(
                *ts,
                "{expr_indent}var __vize_slot_payload_{} = ",
                outlet.start
            );
            append_slot_outlet_literal(
                ts,
                mappings,
                outlet,
                "unknown",
                template_binding_access,
                source_context,
                expr_indent.as_str(),
            );
            ts.push_str(";\n");
            if outlet.name_is_dynamic {
                append!(
                    *ts,
                    "{expr_indent}var __vize_slot_name_{} = __vizeSlotName({});\n",
                    outlet.start,
                    outlet.name
                );
            }
            if outlet.vif_guard.is_some() {
                append!(*ts, "{indent}}}\n");
            }
            continue;
        }
        let name_check_mapping = slot_name_type.and_then(|slots| {
            append_static_slot_name_check(ts, outlet, source_context, slots, &expr_indent)
        });
        let dynamic_spread = begin_outlet_target(ts, outlet, &expr_indent, slots_type_ref, generic);
        let payload_type = outlet_payload_type(outlet, slots_type_ref);
        let payload_type_gen_start = ts.len();
        if outlet.name_is_dynamic {
            ts.push_str(outlet.name.as_str());
        } else {
            crate::virtual_ts::helpers::push_ts_string_literal(ts, outlet.name.as_str());
        }
        let name_gen_end = ts.len();
        if dynamic_spread {
            append!(
                *ts,
                "];\n{expr_indent}__vizeSlotOutlet(__vize_slot_target_{})(",
                outlet.start
            );
        } else {
            ts.push_str("])(");
        }
        if !outlet.name_is_dynamic
            && let Some(src_range) = outlet.name_source_range.clone()
        {
            let source_name = (source_context.offset + src_range.start) as usize
                ..(source_context.offset + src_range.end) as usize;
            mappings.push(VizeMapping {
                gen_range: payload_type_gen_start + 1..name_gen_end - 1,
                src_range: source_name,
                sub_spans: Vec::new(),
            });
        }
        mappings.diagnostics.extend(name_check_mapping);
        let literal_range = append_slot_outlet_literal(
            ts,
            mappings,
            outlet,
            payload_type.text.as_str(),
            template_binding_access,
            source_context,
            expr_indent.as_str(),
        );
        ts.push_str(");\n");

        let tag_src_start = (source_context.offset + outlet.start + 1) as usize;
        mappings.push(VizeMapping {
            // The payload members have their own mappings. A whole-literal atom
            // overlaps them and is discarded by the mapper normalizer, hiding
            // missing-property diagnostics that TypeScript anchors at `{`.
            gen_range: literal_range.start..literal_range.start + 1,
            src_range: tag_src_start..tag_src_start + "slot".len(),
            sub_spans: Vec::new(),
        });
        if outlet.vif_guard.is_some() {
            append!(*ts, "{indent}}}\n");
        }
    }
}

/// Capture dynamic spread targets once so the call and its fallback share
/// the same resolved slot name's template-literal type.
fn begin_outlet_target(
    ts: &mut crate::virtual_ts::TextBuf,
    outlet: &SlotOutlet,
    expr_indent: &str,
    slots_type_ref: &str,
    generic: bool,
) -> bool {
    let dynamic_spread = outlet.name_is_dynamic && !outlet.spread_props.is_empty();
    if dynamic_spread {
        append!(
            *ts,
            "{expr_indent}const __vize_slot_target_{} = ",
            outlet.start
        );
    } else {
        append!(*ts, "{expr_indent}__vizeSlotOutlet(");
    }
    append_outlet_target_type(ts, slots_type_ref, generic, outlet.name_is_dynamic);
    dynamic_spread
}

/// The exact checked slot record, before indexing the selected outlet name.
fn append_outlet_target_type(
    ts: &mut crate::virtual_ts::TextBuf,
    slots_type_ref: &str,
    generic: bool,
    name_is_dynamic: bool,
) {
    // Vue's defineSlots return is Readonly<S> & S. Keep that surface for
    // deferred generic contracts: a raw intersection can collapse its
    // overloads to the first named slot instead of the applicable one.
    if generic {
        ts.push_str("(undefined as unknown as ");
        push_lib_text(ts, "Readonly<");
        append!(*ts, "{slots_type_ref}> & {slots_type_ref}");
    } else {
        append!(*ts, "(undefined as unknown as {slots_type_ref}");
    }
    if !name_is_dynamic {
        // Name validation owns missing keys. Keep existing slot functions
        // exact while avoiding a second numeric-index error at this read.
        push_lib_text(ts, " & Record<string, unknown>");
    }
    ts.push_str(")[");
}

/// The declared payload type an outlet literal is checked against.
fn outlet_payload_type(outlet: &SlotOutlet, slots_type_ref: &str) -> PayloadType {
    if outlet.name_is_dynamic {
        return PayloadType {
            text: vize_carton::cstr!(
                "$DynamicSlotOutletPayload<typeof __vize_slot_target_{}>",
                outlet.start
            ),
        };
    }

    let mut text = crate::virtual_ts::TextBuf::from_text("$SlotOutletPayload<");
    text.push_str(slots_type_ref);
    text.push_str(", ");
    crate::virtual_ts::helpers::push_ts_string_literal(&mut text, outlet.name.as_str());
    text.push('>');
    PayloadType {
        text: text.into_compact(),
    }
}

/// Validate static names against the exported contract's generic constraints.
/// The payload still reads the exact invocation's slots: a mapped generic key
/// must not be rejected merely because its parameter is not instantiated yet.
fn append_static_slot_name_check(
    ts: &mut crate::virtual_ts::TextBuf,
    outlet: &SlotOutlet,
    source_context: ComponentPropSource<'_>,
    slots: &str,
    indent: &str,
) -> Option<VizeMapping> {
    if outlet.name_is_dynamic {
        return None;
    }
    let source_name = outlet
        .name_source_range
        .clone()
        .unwrap_or(outlet.start + 1..outlet.start + 5);
    // A type index stays checked with noImplicitAny disabled and delegates
    // numeric string keys to TypeScript's own canonical index rules.
    append!(
        *ts,
        "{indent}void (undefined as unknown as {{ [K in keyof {slots}]: unknown }}[/*__vizeSlotNameCheck__*/"
    );
    let name_start = ts.len();
    crate::virtual_ts::helpers::push_ts_string_literal(ts, &outlet.name);
    let name_end = ts.len();
    ts.push_str("]);\n");
    Some(VizeMapping {
        // Keep the complete type-index owner. The diagnostics carrier excludes
        // it from native carets, while the protocol retains an atomic range.
        gen_range: name_start..name_end,
        src_range: (source_context.offset + source_name.start) as usize
            ..(source_context.offset + source_name.end) as usize,
        sub_spans: Vec::new(),
    })
}
