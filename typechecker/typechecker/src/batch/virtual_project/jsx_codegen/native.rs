//! Check a native element's prop value against Vue's own element table.

use super::nested::RenderContext;
use super::render::push_mapped_expr;
use super::{JSX_HELPERS_NAMESPACE_PREFIX, JsxExpr};
use crate::virtual_ts::VizeMapping;
use vize_carton::String as CompactString;

/// How a file names Vue's `NativeElements`. Every form resolves Vue from the
/// JSX file itself, not from the governing config's shared declaration.
#[derive(Clone, Copy)]
pub(super) enum NativeProps<'a> {
    /// A type import in the call itself.
    Inline,
    /// A type alias in the namespace this names.
    Scoped(&'a str),
    /// A JSDoc import of this name, in a file that cannot hold type syntax.
    JavaScript(&'a str),
}

/// The JavaScript form's checker. The table arrives as a cast value, because
/// JavaScript has no type arguments.
pub(super) const HELPER: &str = "declare function __vize_jsx_native_table__(): any;\n\
declare function __vize_jsx_native_prop__<M, T extends string, P extends string>(table: M, tag: T, name: P, value: [M] extends [{ [K in T]: infer E }] ? P extends keyof E ? E[P] : unknown : unknown): void;\n";

pub(super) fn render(
    out: &mut CompactString,
    mappings: &mut Vec<VizeMapping>,
    (tag, name, value): (&CompactString, &CompactString, &JsxExpr),
    context: &RenderContext<'_>,
) {
    let tag = serde_json::to_string(tag.as_str()).unwrap_or_default();
    let name = serde_json::to_string(name.as_str()).unwrap_or_default();
    if let NativeProps::JavaScript(table) = context.native_props {
        for part in [
            JSX_HELPERS_NAMESPACE_PREFIX,
            "__vize_jsx_native_prop__(/** @type {",
            table,
            "} */ (",
            JSX_HELPERS_NAMESPACE_PREFIX,
            "__vize_jsx_native_table__()), ",
            &tag,
            ", ",
            &name,
            ", ",
        ] {
            out.push_str(part);
        }
        push_mapped_expr(out, mappings, value, context);
        out.push(')');
        return;
    }
    // Keep the lookup inline: adding a file-level alias would otherwise leak
    // into the global scope of scripts.
    out.push_str("(null as unknown as <M, T extends string, P extends string>(value: [M] extends [{ [K in T]: infer E }] ? P extends keyof E ? E[P] : unknown : unknown) => void)<");
    let scoped = if let NativeProps::Scoped(scope) = context.native_props {
        out.push_str(scope);
        out.push_str(".Table, ");
        true
    } else {
        out.push_str("\n// @ts-ignore Older or absent Vue has no NativeElements.\n");
        out.push_str("import('vue').NativeElements, ");
        false
    };
    out.push_str(&tag);
    out.push_str(", ");
    out.push_str(&name);
    if !scoped {
        out.push('\n');
    }
    out.push_str(">(");
    push_mapped_expr(out, mappings, value, context);
    out.push(')');
}
