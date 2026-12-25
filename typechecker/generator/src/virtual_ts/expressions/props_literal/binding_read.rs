//! A props-literal value that reads a script binding by name.
//!
//! A generic function passed to a generic component's prop needs one of two
//! instantiations, and the two cases are spelled the same in the template.
//!
//! - Its type parameters come from its own parameters:
//!   `sortByName<T extends Named>(items: T[], ...)` passed as
//!   `:custom-sort="sortByName"` for `(items: Item[], ...) => Item[]`.
//!   TypeScript must instantiate it from the prop's contextual signature
//!   (`T = Item`), as it does for a bare identifier. Instantiated any earlier,
//!   `T` collapses to `Named` and so does the component's `Item`.
//! - Its type parameters appear only in its return type:
//!   `useThings<TData = Paged>()` passed as `:list-hook="useThings"`. A bare
//!   identifier waits for that contextual instantiation, but a `NoInfer` prop
//!   (`columns: { key: keyof NoInfer<TRow> }[]`) has fixed `TRow` at its
//!   constraint by then. A generic call instantiates the hook from its
//!   default before the component's own inference, so `TRow` comes from
//!   `Paged`.
//!
//! The read is therefore an overloaded call that dispatches on the value's
//! type. A callable that takes no arguments goes through the plain generic
//! call. Any other callable comes back through a deferred indexed access,
//! which TypeScript cannot infer through from the contextual type, so the
//! function is still generic where the component instantiates it, exactly
//! like the bare identifier. vue-tsc reads every function binding through
//! such a deferred access (`[T][T extends any ? 0 : never]`); that is why it
//! accepts the first case and rejects the second. Every other value goes
//! through the plain generic call: its parameter is the whole return type, so
//! a `const width = 320` binding keeps its widening literal type and a
//! mismatch still reads `Type 'number' is not assignable ...`, exactly as the
//! bare read does. Template locals (`v-for`, `v-slot`, handler and callback
//! parameters) stay bare, as vue-tsc reads them directly too.
//!
//! Every read in one template function goes through one alias of that
//! overload set, declared once at the end of the function. A type literal
//! written at each read is a fresh type with three fresh signatures, so the
//! checker resolved and instantiated every copy on its own; the alias gives
//! every read the same signatures, so an instantiation for one value type is
//! made once. The overloads and the function scope they sit in are
//! unchanged. A read outside a template function keeps the inline literal.

use std::cell::Cell;

use crate::virtual_ts::TextBuf;
use vize_semantic::{ScopeChain, ScopeId, ScopeKind};

/// The overload set, spelled once per template function.
const READ_TYPE: &str = concat!(
    "{ ",
    "<__V extends () => unknown>(__v: __V): __V; ",
    "<__V extends (...__a: never[]) => unknown>(__v: __V): ",
    "[__V][__V extends unknown ? 0 : never]; ",
    "<__V>(__v: __V): __V ",
    "}"
);
const READ_ALIAS: &str = "__vize_binding_read";

#[derive(Clone, Copy, PartialEq, Eq)]
enum AliasState {
    /// No template function is open; a read spells the overloads inline.
    Closed,
    /// A template function is open and no read has used the alias yet.
    Open,
    /// The open template function owes the alias declaration.
    Used,
}

thread_local! {
    static ALIAS: Cell<AliasState> = const { Cell::new(AliasState::Closed) };
}

/// Opens a template function whose reads share one alias.
pub(crate) fn reset() {
    ALIAS.with(|state| state.set(AliasState::Open));
}

/// Declares the alias at the end of the template function when a read used it.
pub(crate) fn flush(ts: &mut TextBuf) {
    let used = ALIAS.with(|state| state.replace(AliasState::Closed)) == AliasState::Used;
    if used {
        ts.push_str("  type ");
        ts.push_str(READ_ALIAS);
        ts.push_str(" = ");
        ts.push_str(READ_TYPE);
        ts.push_str(";\n");
    }
}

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
/// unwrap call, and so gets the overloaded read here.
pub(super) fn reads_script_binding(value: &str, scopes: &ScopeChain, scope: ScopeId) -> bool {
    is_plain_identifier(value)
        && !NOT_BINDINGS.contains(&value)
        && !bound_in_template(scopes, scope, value)
}

pub(super) fn open(ts: &mut TextBuf) {
    ts.push_str("(undefined as unknown as ");
    let shared = ALIAS.with(|state| {
        let open = state.get() != AliasState::Closed;
        if open {
            state.set(AliasState::Used);
        }
        open
    });
    ts.push_str(if shared { READ_ALIAS } else { READ_TYPE });
    ts.push_str(")(");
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

pub(in crate::virtual_ts::expressions) fn bound_in_template(
    scopes: &ScopeChain,
    start: ScopeId,
    name: &str,
) -> bool {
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
    use vize_semantic::{ScopeChain, ScopeId};

    #[test]
    fn reads_in_a_template_function_share_one_declared_alias() {
        const OVERLOADS: &str = "{ <__V extends () => unknown>(__v: __V): __V; <__V extends (...__a: never[]) => unknown>(__v: __V): [__V][__V extends unknown ? 0 : never]; <__V>(__v: __V): __V }";
        let mut ts = crate::virtual_ts::TextBuf::with_capacity(0);
        super::open(&mut ts);
        super::close(&mut ts);
        assert_eq!(
            ts.as_str(),
            vize_carton::cstr!("(undefined as unknown as {OVERLOADS})()").as_str()
        );
        let mut ts = crate::virtual_ts::TextBuf::with_capacity(0);
        super::reset();
        super::open(&mut ts);
        super::close(&mut ts);
        super::open(&mut ts);
        super::close(&mut ts);
        super::flush(&mut ts);
        assert_eq!(
            ts.as_str(),
            vize_carton::cstr!(
                "(undefined as unknown as __vize_binding_read)()(undefined as unknown as __vize_binding_read)()  type __vize_binding_read = {OVERLOADS};\n"
            )
            .as_str()
        );
        let mut ts = crate::virtual_ts::TextBuf::with_capacity(0);
        super::reset();
        super::flush(&mut ts);
        assert_eq!(ts.as_str(), "");
    }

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
