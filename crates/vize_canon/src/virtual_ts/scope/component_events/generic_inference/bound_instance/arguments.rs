//! Inline the independently reviewed pair contract without new helper names.

use crate::virtual_ts::helpers::shared_types;
use vize_carton::{String, cstr};

pub(super) fn frame(
    usage_idx: usize,
    ctx: &super::super::EmitInferenceContext<'_, '_>,
) -> (String, String) {
    let is_any = shared_types::IS_ANY.select(ctx.hoist_shared_preamble);
    let listener = shared_types::LISTENER_ARGS.select(ctx.hoist_shared_preamble);
    let emit_props = shared_types::EMIT_PROPS.select(ctx.hoist_shared_preamble);
    let prop_key = if ctx.prop_key.starts_with('"') {
        String::from(ctx.prop_key)
    } else {
        let mut key = String::default();
        crate::virtual_ts::helpers::push_ts_string_literal(&mut key, ctx.prop_key);
        key
    };
    let raw = ctx.raw_prop_key;
    let library = ctx.library;
    let component = ctx.component_ref;
    let eligible = crate::virtual_ts::expressions::constructor_inference::eligible_type(
        library,
        component,
        ctx.hoist_shared_preamble,
    );
    let props = cstr!(
        "{is_any}<__I> extends true ? unknown[] : [__I] extends [never] ? unknown[] : __I extends {{ $props: infer __P }} ? {is_any}<__P> extends true ? unknown[] : unknown extends __P ? unknown[] : {listener}<__P, {prop_key}, {raw}> : unknown[]"
    );
    let emits = cstr!(
        "{is_any}<__I> extends true ? unknown[] : [__I] extends [never] ? unknown[] : __I extends {{ $emit: infer __E }} ? {is_any}<__E> extends true ? unknown[] : {listener}<{emit_props}<__E>, {prop_key}, {raw}> : unknown[]"
    );
    let explicit = "(__C extends { __vizeResolveEmitProps?: infer __F } ? __F extends (...args: any[]) => any ? true : false : __C extends { __vizeResolveProps?: infer __F } ? __F extends (...args: any[]) => any ? true : false : false)";
    let owns = cstr!(
        "({is_any}<__R> extends true ? true : unknown extends __R ? true : [__R] extends [never] ? true : [__R extends unknown ? [__WholeR] extends [__R] ? false : true : never] extends [false] ? [__R] extends [object] ? [{prop_key}] extends [keyof __R] ? true : [{raw}] extends [never] ? false : [{raw}] extends [keyof __R] ? true : false : true : true)"
    );
    (
        String::from("(["),
        cstr!(
            "] extends [infer __FArgs] ? [{eligible}] extends [true] ? [typeof __vize_emit_props_{usage_idx}.instance] extends [infer __I] ? [typeof __vize_emit_props_{usage_idx}.emitted, typeof __vize_emit_props_{usage_idx}.emitted] extends [infer __WholeR, infer __R] ? [typeof {component}] extends [infer __C] ? [({props})] extends [infer __PArgs] ? [({emits})] extends [infer __EArgs] ? [{library}] extends [true] ? __FArgs : unknown[] extends __PArgs ? {explicit} extends true ? {owns} extends true ? __FArgs : unknown[] extends __EArgs ? __FArgs : __EArgs : unknown[] extends __EArgs ? __FArgs : __EArgs : __PArgs : never : never : never : never : never : __FArgs : never)"
        ),
    )
}
