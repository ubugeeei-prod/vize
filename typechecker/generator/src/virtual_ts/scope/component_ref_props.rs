use vize_semantic::croquis::{ComponentUsage, PassedProp};

use super::inline_callback_classifier::is_direct_inline_function_prop_value;
use crate::virtual_ts::helpers::shared_types::{COMPONENT_REF_CALLBACK, TEMPLATE_COMPONENT_REF};
use vize_carton::{String, cstr};

pub(crate) fn is_inline_ref_callback_prop(prop: &PassedProp) -> bool {
    !prop.name_is_dynamic
        && prop.name.as_str() == "ref"
        && prop.is_dynamic
        && prop
            .value
            .as_ref()
            .is_some_and(|value| is_direct_inline_function_prop_value(value.as_str()))
}

/// Declare the helper type the function `ref` aliases of `usages` read.
///
/// Vue passes a function `ref` the instance a template ref of the same
/// component holds, the one `$TemplateComponentRef` gives `useTemplateRef`, or
/// `null` on unmount. Vue's `VNodeRef` contract types that value as `Element |
/// ComponentPublicInstance | null`, so it must also reach a callback written
/// against the contract. An instance that is assignable to the contract keeps
/// its exact type. The others are widened:
///
/// - a child with `emits` is not assignable because its `$emit` takes only the
///   declared events. `$ComponentRefEmit` adds the contract's overload: a
///   `string` event selects it, a literal one that the child does not declare
///   does not, so `el.$emit('unknown')` stays an error;
/// - any other instance, such as the exposed object of a generic child, is
///   intersected with `ComponentPublicInstance`, which Vue's proxy provides;
/// - a functional component has no instance and passes its root element, so
///   its value is unchecked.
pub(super) fn append_ref_callback_helper(
    ts: &mut crate::virtual_ts::TextBuf,
    usages: &[(usize, &ComponentUsage)],
    hoisted: bool,
) {
    if !usages
        .iter()
        .any(|(_, usage)| usage.props.iter().any(is_inline_ref_callback_prop))
    {
        return;
    }
    // Compare the built-in instance contract without instantiating unused
    // recursive global augmentations. The returned instance still retains
    // every ComponentCustomProperties member and checks authored reads. Keys
    // are filtered one by one rather than with `Omit`: a custom index
    // signature such as `[key: `$${string}`]` would otherwise absorb and erase
    // every built-in `$` member.
    crate::virtual_ts::generated_names::push_lib_text(
        ts,
        "  // @ts-ignore TS2694/TS2307: a `vue` without `ComponentPublicInstance` must degrade to the bare instance, never error.\n  type $ComponentRefContract = import('vue').ComponentPublicInstance;\n  // @ts-ignore TS2694/TS2307: older Vue declarations may omit ComponentCustomProperties.\n  type $ComponentRefCustom = import('vue').ComponentCustomProperties;\n  type $ComponentRefCustomKeys = keyof { [_K in keyof $ComponentRefCustom as {} extends { [_P in _K]: 0 } ? never : _K]: 0 };\n  type $ComponentRefCompatibility = { [_K in keyof $ComponentRefContract as {} extends { [_P in _K]: 0 } ? never : _K extends $ComponentRefCustomKeys ? never : _K]: $ComponentRefContract[_K] };\n  type $ComponentRefEmit = { $emit: <_S extends string>(event: _S & (string extends _S ? unknown : never), ...args: any[]) => void };\n  type $ComponentRefValue<_C> = ",
    );
    if hoisted {
        ts.push_str(TEMPLATE_COMPONENT_REF.select(true));
        ts.push_str("<_C>");
    } else {
        ts.push_str(
            "(_C extends abstract new (...args: any[]) => infer _I ? _I : _C extends (props: any, ctx: any, expose: (exposed: infer _E) => any, ...args: any[]) => any ? NonNullable<_E> : any)",
        );
    }
    ts.push_str(
        " extends infer _I ? _I extends $ComponentRefCompatibility | Element ? _I : _C extends (props: any, ctx: any, expose: (exposed: infer _E) => any, ...args: any[]) => any ? unknown extends _E ? any : _I & $ComponentRefContract : _I & $ComponentRefEmit extends $ComponentRefCompatibility ? _I & $ComponentRefEmit : _I & $ComponentRefContract : never;\n",
    );
    if !hoisted {
        ts.push_str(
            "  type $ComponentRefCallback<_C> = (ref: $ComponentRefValue<_C> | null, refs: Record<string, any>) => void;\n",
        );
    }
}

/// The type of a function `ref` on component usage `idx`, read from the helper
/// [`append_ref_callback_helper`] declares in the same scope.
pub(super) fn component_ref_callback_type(
    component_type_name: &str,
    idx: usize,
    hoisted: bool,
) -> String {
    if !hoisted {
        let callback = COMPONENT_REF_CALLBACK.select(false);
        return cstr!("{callback}<__{component_type_name}_Component_{idx}>");
    }
    let record = crate::virtual_ts::generated_names::lib("Record");
    cstr!(
        "(ref: $ComponentRefValue<__{component_type_name}_Component_{idx}> | null, refs: {record}<string, any>) => void"
    )
}
