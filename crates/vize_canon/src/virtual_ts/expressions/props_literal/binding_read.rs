//! A props-literal value that reads a script binding by name.
//!
//! vue-tsc reads a setup binding in the template through a generic call,
//! `__VLS_unwrap(name, ref)`. That call is not only a ref unwrap: when the
//! binding is a generic function, the call is what instantiates its type
//! parameters before the component's own inference sees the value. A hook
//! `useThings<TData = Paged>()` passed as `:list-hook="useThings"` reaches the
//! child as `() => { data: Ref<Paged | undefined> }`, so a generic child infers
//! its `TRow` from `Paged`. A bare identifier instead lets TypeScript
//! instantiate the hook against the child's still-uninferred signature, which
//! binds `TData` to the child's own parameter and leaves `TRow` at its
//! constraint.
//!
//! Vize already unwraps refs where it declares the template binding, so the
//! literal only needs the generic call: `(<__V,>(__v: __V) => __v)(name)`.
//! The parameter is not `const`: `__V` is the whole return type, so a
//! `const width = 320` binding keeps its widening literal type and a mismatch
//! still reads `Type 'number' is not assignable ...`, exactly as the bare read
//! did. A `const` parameter would report `'320'` instead. Template locals
//! (`v-for`, `v-slot`, handler and callback parameters) are read directly by
//! vue-tsc too, so they stay bare here.

use crate::virtual_ts::TextBuf;
use vize_croquis::{ScopeChain, ScopeId, ScopeKind};

const OPEN: &str = "(<__V,>(__v: __V) => __v)(";

/// Names that are a value literal or a keyword, never a script binding.
const NOT_BINDINGS: &[&str] = &[
    "true",
    "false",
    "null",
    "undefined",
    "this",
    "NaN",
    "Infinity",
    "arguments",
];

/// Whether `value` is a script binding read that vue-tsc routes through its
/// generic unwrap call.
pub(super) fn reads_script_binding(value: &str, scopes: &ScopeChain, scope: ScopeId) -> bool {
    is_plain_identifier(value)
        && !NOT_BINDINGS.contains(&value)
        && !bound_in_template(scopes, scope, value)
}

pub(super) fn open(ts: &mut TextBuf) {
    ts.push_str(OPEN);
}

pub(super) fn close(ts: &mut TextBuf) {
    ts.push(')');
}

/// `$`-prefixed names are Vue instance globals (`$attrs`, `$slots`, ...),
/// which vue-tsc reads from its context object rather than as bindings.
fn is_plain_identifier(value: &str) -> bool {
    let mut chars = value.chars();
    chars
        .next()
        .is_some_and(|first| first == '_' || first.is_alphabetic())
        && chars.all(|ch| ch == '_' || ch == '$' || ch.is_alphanumeric())
}

fn bound_in_template(scopes: &ScopeChain, start: ScopeId, name: &str) -> bool {
    let mut current = Some(start);
    while let Some(id) = current {
        let Some(scope) = scopes.get_scope(id) else {
            return false;
        };
        if scope.has_binding(name) {
            return matches!(
                scope.kind,
                ScopeKind::VFor
                    | ScopeKind::VSlot
                    | ScopeKind::EventHandler
                    | ScopeKind::Callback
                    | ScopeKind::Closure
                    | ScopeKind::Block
            );
        }
        current = scope.parent();
    }
    false
}

#[cfg(test)]
mod tests {
    use super::{is_plain_identifier, reads_script_binding};
    use vize_croquis::{ScopeChain, ScopeId};

    #[test]
    fn only_bare_binding_names_are_routed_through_the_generic_read() {
        let scopes = ScopeChain::new();
        let root = ScopeId::ROOT;
        for value in ["useThings", "_private", "item2", "café"] {
            assert!(reads_script_binding(value, &scopes, root), "{value}");
        }
        for value in [
            "useThings<Paged>",
            "store.load",
            "load()",
            "'name'",
            "42",
            "$attrs",
            "true",
            "undefined",
            "",
        ] {
            assert!(!reads_script_binding(value, &scopes, root), "{value}");
        }
        assert!(!is_plain_identifier("a b"));
    }
}
