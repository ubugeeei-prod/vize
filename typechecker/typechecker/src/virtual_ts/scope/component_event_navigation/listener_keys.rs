//! The listener-key relation each component usage under
//! `checkUnknownEvents` is checked against.

/// The type each listener-key check reads, declared once per template scope.
pub(super) const CHECKED_LISTENER_KEYS: &str = "$CheckedListenerKeys";

/// Declare [`CHECKED_LISTENER_KEYS`]: the event surface `E` of component `C`,
/// open to augmented `ComponentCustomProps`. An empty surface has no known
/// names to check a listener against and stays open, except on an SFC child
/// that declares no events in its script setup or has no script: its props
/// are still closed, so, as in vue-tsc, a listener is checked against Vue's
/// public props alone (vnode hooks and `ComponentCustomProps`). Each member
/// of a union counts on its own, so a union stays open while one member
/// declares events. An authored normal-script default export, whose options
/// may declare the events, a root that forwards open attributes, and any
/// component Vize did not generate stay open. Each usage is one reference to
/// it, cached per surface and component, instead of its own conditional
/// types.
pub(in crate::virtual_ts::scope) fn append_checked_listener_keys(
    ts: &mut crate::virtual_ts::TextBuf,
    hoist_shared_preamble: bool,
    fallthrough_listener_events: bool,
) {
    vize_shared_lib::emit_ts!(
        ts,
        "  type {CHECKED_LISTENER_KEYS}<E, C> = keyof E extends never ? [C extends {{ readonly __vizeComponentMarker: true; readonly __vizeAuthoredOptions?: never; readonly __vizeNormalScriptEmits?: never }} ? "
    );
    if fallthrough_listener_events {
        // A root whose own attributes are open (a component root without a
        // closed surface) accepts any listener, though it names none.
        let fallthrough_props = fallthrough_props(hoist_shared_preamble);
        vize_shared_lib::emit_ts!(ts, "string extends keyof {fallthrough_props}<C> ? 0 : ");
    }
    ts.push_str("keyof (");
    push_event_surface(ts, hoist_shared_preamble, fallthrough_listener_events, "C");
    ts.push_str(
        ") : 0] extends [never] ? $VueVNodeProps & $VueAllowedComponentProps & $VueComponentCustomProps : unknown : keyof import('vue').ComponentCustomProps extends never ? E : E & { [K in keyof import('vue').ComponentCustomProps]?: unknown };\n",
    );
}

/// The listener keys `component` accepts: its events and, when the root's
/// attributes are inferred, the listeners of that root, read from the same
/// surface the prop check reads.
pub(super) fn push_event_surface(
    ts: &mut crate::virtual_ts::TextBuf,
    hoist_shared_preamble: bool,
    fallthrough_listener_events: bool,
    component: &str,
) {
    let listener_keys = crate::virtual_ts::helpers::shared_types::COMPONENT_LISTENER_KEYS
        .select(hoist_shared_preamble);
    vize_shared_lib::emit_ts!(ts, "{listener_keys}<{component}>");
    if fallthrough_listener_events {
        let fallthrough_props = fallthrough_props(hoist_shared_preamble);
        vize_shared_lib::emit_ts!(
            ts,
            " & {{ [K in keyof {fallthrough_props}<{component}> & string as K extends `on${{string}}` ? $ComponentAttrCamel<K> : never]?: unknown }}"
        );
    }
}

fn fallthrough_props(hoist_shared_preamble: bool) -> &'static str {
    if hoist_shared_preamble {
        "__vize_shared.$FallthroughProps"
    } else {
        "$FallthroughProps"
    }
}
