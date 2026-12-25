//! The handler type of an untyped component listener.
//!
//! vue-tsc checks a component listener as a key of the child's props object
//! literal. A key that the child's props lack has no contextual type there, so
//! an authored `(e) => ...` callback is implicitly `any` (TS7006). A declared
//! key, an `any` props box, an unresolved component, a library export and a
//! loose inferred listener keep the `(...args: any[]) => any` handler. A
//! component's props already carry its declared emits as `on*` keys, and a
//! native root that declares the key already types the payload, so neither
//! box is consulted.
//!
//! The relation is generic and guarded by the payload, so a typed listener
//! never reads the component's keys. The shared contract declares it once in
//! the SDK. The alias chain declares one local copy in the template function,
//! written after the template like the hoisted emit resolvers; every listener
//! block below that function sees it.

use std::cell::Cell;

use vize_carton::{String, cstr};

const RELATION: &str = include_str!("../../helpers/declarations/listener-untyped.d.ts.txt");
const LOCAL_RELATION: &str = "__vize_listener_untyped";
const LOCAL_OWNER: &str = "__vize_listener_owner";

thread_local! {
    static PENDING: Cell<bool> = const { Cell::new(false) };
}

pub(crate) fn reset() {
    PENDING.with(|pending| pending.set(false));
}

/// Declare the local relation once, when a listener of this template used it.
pub(crate) fn flush(ts: &mut crate::virtual_ts::TextBuf) {
    if !PENDING.with(|pending| pending.replace(false)) {
        return;
    }
    let declarations = RELATION
        .replace("$ListenerUntypedHandler", LOCAL_RELATION)
        .replace("$ListenerOwner", LOCAL_OWNER);
    for line in declarations.lines() {
        ts.push_str("  ");
        ts.push_str(line);
        ts.push('\n');
    }
}

pub(super) struct Owner<'a> {
    pub(super) args: &'a str,
    /// The child's own listener-prop arguments: `any` there marks an owned key.
    pub(super) prop_args: &'a str,
    pub(super) library: &'a str,
    pub(super) loose: &'a str,
    pub(super) props_box: &'a str,
    pub(super) listener_key: &'a str,
    pub(super) raw_listener_key: &'a str,
}

/// The handler of a listener when its payload is untyped, and `never`
/// otherwise; the caller selects it only for an untyped payload.
pub(super) fn untyped_handler(owner: &Owner<'_>) -> String {
    PENDING.with(|pending| pending.set(true));
    let Owner {
        args,
        prop_args,
        library,
        loose,
        props_box,
        listener_key,
        raw_listener_key,
    } = owner;
    let keys = if *raw_listener_key == "never" {
        String::from(*listener_key)
    } else {
        cstr!("{listener_key} | {raw_listener_key}")
    };
    cstr!("{LOCAL_RELATION}<{args}, {prop_args}, {library}, {loose}, {props_box}, {keys}>")
}

#[cfg(test)]
mod tests {
    use super::RELATION;

    /// The alias chain's local copy is the shared contract's relation, line
    /// for line, so both helper modes type an untyped listener alike.
    #[test]
    fn local_relation_is_the_shared_relation() {
        let shared = include_str!("../../helpers/declarations/shared-listener-args.d.ts.txt");
        for line in RELATION.lines() {
            let indented = vize_carton::cstr!("\n  {line}\n");
            assert_eq!(shared.matches(indented.as_str()).count(), 1, "{line}");
        }
        assert_eq!(RELATION.lines().count(), 2);
    }
}
