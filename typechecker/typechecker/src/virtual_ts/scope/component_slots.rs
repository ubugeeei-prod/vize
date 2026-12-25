//! Required-slot checks for component usages.

mod child_types;
mod contract_share;
mod slot_syntax;
mod strict_children;

pub(crate) use contract_share::{flush as flush_slot_contracts, reset as reset_slot_contracts};

use vize_ast::RootNode;
use vize_carton::{CompactString, FxHashSet, String};
use vize_semantic::{Croquis, analysis::ComponentUsage};
use vize_shared_lib::ts;

use crate::virtual_ts::expressions::ComponentPropCheckContext;
use crate::virtual_ts::generated_names::push_lib_text;
use crate::virtual_ts::types::{VirtualTsOptions, VizeMapping};

use self::strict_children::generate_strict_slot_child_checks;
use super::vif_guard_chain::{append_chained_vif_guard_close, append_chained_vif_guard_open};

#[derive(Clone, Copy)]
pub(super) struct ComponentSlotCheckMeta<'a, 'template> {
    pub(super) summary: &'a Croquis,
    pub(super) options: &'a VirtualTsOptions,
    pub(super) syntactic_type_only_imported_names: &'a FxHashSet<CompactString>,
    pub(super) template_ast: Option<&'a RootNode<'template>>,
    pub(super) experimental_strict_slot_children: bool,
}

pub(super) fn append_component_slot_check_helpers(
    ts: &mut crate::virtual_ts::TextBuf,
    strict_children: bool,
    hoist_shared_preamble: bool,
) {
    if hoist_shared_preamble {
        return;
    }
    // `$slots` declarations in third-party component libraries frequently
    // describe callable slot names, not whether the parent must provide them.
    // Required-slot checks therefore trust only Vize's own explicit marker.
    push_lib_text(
        ts,
        "  type $StructuralSlots<C> = C extends { readonly __vizeSlots?: infer __S } ? NonNullable<__S> : any;\n",
    );
    // Navigation checks a known external constructor's actual slots. This does
    // not make a third-party callable slot mandatory: required-slot checks
    // continue to use only the explicit structural marker above.
    // Vue's declared options retain their slots parameter even when `data: any`
    // collapses the public instance. Unknown constructors carry no such contract.
    push_lib_text(
        ts,
        "  type $EmptyVueNavigationSlots<C> = ('__isFragment' | '__isTeleport' | '__isSuspense' | 'slots') extends keyof C ? $IsAny<C[Extract<'__isFragment' | '__isTeleport' | '__isSuspense', keyof C>]> extends true ? any : [NonNullable<C[Extract<'__isFragment' | '__isTeleport' | '__isSuspense', keyof C>]>] extends [never] ? C extends { slots?: infer __S } ? $IsAny<__S> extends true ? any : unknown extends __S ? any : [keyof NonNullable<__S>] extends [never] ? C extends { setup?: (props: infer __P, ...args: any[]) => any } ? string extends keyof __P ? any : {} : {} : any : any : any : any;\n",
    );
    push_lib_text(
        ts,
        "  type $NativeNavigationSlots<C> = C extends new (...args: any[]) => { $slots: any } ? $IsAny<InstanceType<C>> extends true ? $EmptyVueNavigationSlots<C> : $IsAny<InstanceType<C>['$slots']> extends true ? any : unknown extends InstanceType<C>['$slots'] ? any : InstanceType<C>['$slots'] : any;\n",
    );
    // A generic component carries its slots only through the resolver its
    // parent calls with the use-site props. Read their names under both the
    // constraint instantiation the resolver erases to and the open `any`
    // instantiation, so a name either one declares is accepted and only a
    // name neither declares is reported.
    push_lib_text(
        ts,
        "  type $NavigationSlots<C> = $IsAny<C> extends true ? any : C extends { readonly __vizeSlots?: infer __S } ? $IsAny<__S> extends true ? __S : unknown extends __S ? [keyof NonNullable<__S>] extends [never] ? $NativeNavigationSlots<C> : NonNullable<__S> : NonNullable<__S> : C extends { readonly __vizeResolveSlots?: (...args: any[]) => infer __S; readonly __vizeOpenSlots?: infer __O } ? $IsAny<__S> extends true ? any : unknown extends __S ? any : ((__S extends unknown ? keyof __S : never) | (NonNullable<__O> extends infer __N ? __N extends unknown ? keyof __N : never : never)) extends infer __K ? [__K] extends [never] ? $NativeNavigationSlots<C> : [Exclude<__K, keyof __S>] extends [never] ? __S : __S & { readonly [__P in Exclude<__K, keyof __S> & PropertyKey]?: any } : never : $NativeNavigationSlots<C>;\n",
    );
    push_lib_text(
        ts,
        "  type $RequiredSlotKeys<__S> = { [__K in keyof __S]-?: undefined extends __S[__K] ? never : __K }[keyof __S];\n",
    );
    push_lib_text(
        ts,
        "  type $MissingRequiredSlots<__S, __P> = Exclude<$RequiredSlotKeys<__S>, keyof __P>;\n",
    );
    push_lib_text(
        ts,
        "  type $RequiredSlots<__S, __P> = $IsAny<__S> extends true ? {} : string extends keyof __S ? {} : [keyof __S] extends [never] ? {} : [$MissingRequiredSlots<__S, __P>] extends [never] ? {} : { readonly __vizeMissingSlots: $MissingRequiredSlots<__S, __P> };\n",
    );
    if strict_children {
        push_lib_text(
            ts,
            "  type $SlotChildren<__S, __K extends PropertyKey> = $IsAny<__S> extends true ? any : string extends keyof __S ? any : __K extends keyof __S ? ReturnType<Extract<NonNullable<__S[__K]>, (...args: any[]) => any>> : any;\n",
        );
        push_lib_text(
            ts,
            "  type $ProvidedSlotChildren<__T extends unknown[]> = __T extends [infer __Only] ? __Only | __T : __T;\n",
        );
    }
}

pub(super) fn generate_component_slot_checks(
    ctx: &mut ComponentPropCheckContext<'_, '_>,
    usage: &ComponentUsage,
    idx: usize,
    component_ref: &str,
    meta: ComponentSlotCheckMeta<'_, '_>,
) {
    let indent = ctx.indent;
    let expr_indent = if usage.vif_guard.is_some() {
        vize_carton::cstr!("{indent}  ")
    } else {
        String::from(indent)
    };
    if let Some(ref guard) = usage.vif_guard {
        append_chained_vif_guard_open(ctx.ts, indent, guard, "Inference-only guard");
    }

    let contract_name = vize_carton::cstr!("$SlotContract_{idx}");
    {
        let ts = &mut *ctx.ts;
        let mappings = &mut *ctx.mappings;
        let rhs = contract_share::rhs(
            usage,
            component_ref,
            meta.template_ast,
            ctx.hoist_shared_preamble,
        );
        vize_shared_lib::emit_ts!(ts, "{expr_indent}type {contract_name} = {rhs};\n");

        let provided_slots = provided_slots_type(usage);
        let check_name = vize_carton::cstr!("__vize_required_slots_{idx}");
        let gen_start = ts.len();
        if ctx.hoist_shared_preamble {
            let required_slots =
                crate::virtual_ts::helpers::shared_types::REQUIRED_SLOTS.select(true);
            vize_shared_lib::emit_ts!(
                ts,
                "{expr_indent}const {check_name}: {required_slots}<{contract_name}, {provided_slots}> = {{}};\n"
            );
        } else {
            vize_shared_lib::emit_ts!(
                ts,
                "{expr_indent}const {check_name}: $RequiredSlots<{contract_name}, {provided_slots}> = {{}};\n"
            );
        }
        vize_shared_lib::emit_ts!(ts, "{expr_indent}void {check_name};\n");
        let gen_end = ts.len();
        if let Some(src_range) = crate::virtual_ts::component_tag::source_range(
            ctx.source_context.template,
            ctx.source_context.offset,
            usage,
        ) {
            mappings.push(VizeMapping {
                gen_range: gen_start..gen_end,
                src_range,
                sub_spans: Vec::new(),
            });
        }
    }

    if meta.experimental_strict_slot_children {
        generate_strict_slot_child_checks(ctx, usage, idx, contract_name.as_str(), meta);
    }

    // Slot-name diagnostics belong to the authored child template, after the
    // opening tag's props/required-slot packet. They must not cut its EXPECT
    // interval before the required-slot check. The captured var stays in this
    // same usage closure across the separately replayed props and slots guards.
    crate::virtual_ts::expressions::append_native_slot_name_checks(
        ctx,
        usage,
        idx,
        component_ref,
        expr_indent.as_str(),
    );

    if usage.vif_guard.is_some() {
        append_chained_vif_guard_close(ctx.ts, indent);
    }
}

fn provided_slots_type(usage: &ComponentUsage) -> String {
    if usage.slots.iter().any(|slot| slot.name_is_dynamic) {
        return vize_carton::cstr!(
            "{}<string, true>",
            crate::virtual_ts::generated_names::lib("Record")
        );
    }
    if usage.slots.is_empty() {
        return String::from("{}");
    }

    let mut seen = FxHashSet::default();
    let mut output = String::default();
    ts! { &mut output =>
        {
            #{
                for slot in &usage.slots {
                    if !seen.insert(slot.name.clone()) {
                        continue;
                    }
                    __ts.push_str(" readonly ");
                    push_ts_string_literal(__ts, slot.name.as_str());
                    __ts.push_str(": true;");
                }
            }
            #(" ")
        }
    }
    output
}

pub(super) fn push_ts_string_literal(output: &mut impl crate::virtual_ts::TsText, value: &str) {
    output.push('"');
    for character in value.chars() {
        match character {
            '\\' => output.push_str("\\\\"),
            '"' => output.push_str("\\\""),
            '\n' => output.push_str("\\n"),
            '\r' => output.push_str("\\r"),
            '\t' => output.push_str("\\t"),
            _ => output.push(character),
        }
    }
    output.push('"');
}
