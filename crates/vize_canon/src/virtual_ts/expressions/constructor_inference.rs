//! Separate actual-constructor results from untouched resolver functions.

use crate::virtual_ts::helpers::shared_types;
use vize_carton::{String, cstr};

/// Keep the original constructor signature at the value-level inference site.
/// An inline conditional constructor cast erases generic return inference.
pub(crate) fn constructor_type(component: &str) -> String {
    cstr!("typeof {component}")
}

/// Refuse unqualified authority after construction, without changing its input.
pub(crate) fn eligible_type(library: &str, component: &str, hoisted: bool) -> String {
    let is_any = shared_types::IS_ANY.select(hoisted);
    cstr!(
        "([{library}] extends [true] ? false : [{library}] extends [false] ? [typeof {component}] extends [never] ? false : {is_any}<typeof {component}> extends true ? false : [typeof {component}, typeof {component}] extends [infer __Whole, infer __Member] ? [__Member extends unknown ? [__Whole] extends [__Member] ? false : true : never] extends [false] ? [typeof {component}] extends [{{ readonly __vizeComponentMarker: true }}] ? false : [typeof {component}] extends [new (...args: any[]) => any] ? true : false : false : false : false)"
    )
}

pub(crate) const PAIR: &str = "(undefined as unknown as <__E, __I>(emitted: __E, instance: __I) => { readonly emitted: __E; readonly instance: __I })";

/// The canonical callback resolver keeps explicit hooks and generated metadata.
/// A plain constructor can instead supply its actual, instantiated public props.
pub(crate) fn canonical_props(component: &str, hoisted: bool) -> String {
    let is_any = shared_types::IS_ANY.select(hoisted);
    let library = shared_types::IS_LIBRARY_GENERIC_EXPORT.select(hoisted);
    let eligible = eligible_type(&cstr!("{library}<typeof {component}>"), component, hoisted);
    cstr!(
        "<__R, __I>(resolved: __R, instance: __I) => \"__vizeResolveProps\" extends keyof typeof {component} ? __R : \"__vizeRawProps\" extends keyof typeof {component} ? __R : \"__vizeCheck\" extends keyof typeof {component} ? __R : [{eligible}] extends [true] ? {is_any}<__I> extends true ? __R : [__I] extends [never] ? __R : __I extends {{ $props: infer __P }} ? {is_any}<__P> extends true ? __R : unknown extends __P ? __R : __P : __R : __R"
    )
}

/// An incompatible callback must not choose its own mapped prop contract.
/// Retain the actual sibling argument even when it fails the resolved props.
/// Without hooks, the SDK resolver returns `{}`; a known nonempty resolved
/// object therefore comes from the native instance. Every other route keeps
/// the original selector, including opaque and empty native props.
pub(crate) fn canonical_selector(component: &str, resolved: &str, hoisted: bool) -> String {
    let is_any = shared_types::IS_ANY.select(hoisted);
    let library = shared_types::IS_LIBRARY_GENERIC_EXPORT.select(hoisted);
    let props_selector = shared_types::PROPS_SELECTOR.select(hoisted);
    let old = cstr!("{props_selector}<typeof {resolved}>");
    let eligible = eligible_type(&cstr!("{library}<typeof {component}>"), component, hoisted);
    cstr!(
        "(\"__vizeResolveProps\" extends keyof typeof {component} ? {old} : \"__vizeRawProps\" extends keyof typeof {component} ? {old} : \"__vizeCheck\" extends keyof typeof {component} ? {old} : [{eligible}] extends [true] ? [typeof {resolved}] extends [infer __R] ? {is_any}<__R> extends true ? {old} : [__R] extends [never] ? {old} : unknown extends __R ? {old} : [__R] extends [object] ? [keyof __R] extends [never] ? {old} : <__A>(props: __A & {{ [__K in keyof __R]?: __R[__K] }}) => __A : {old} : {old} : {old})"
    )
}
