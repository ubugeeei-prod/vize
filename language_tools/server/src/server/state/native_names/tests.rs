use super::{NativeLinkedNamesRoute, NativeNamesConfigurationError, ServerState};
use serde_json::json;
use vize_shared_lib::config::VueDialect;

#[test]
fn ordinary_legacy_and_disabled_routes_allocate_no_generation_identities() {
    let state = ServerState::new();
    assert!(matches!(
        state.capture_native_linked_route(),
        NativeLinkedNamesRoute::Legacy
    ));
    state.apply_lsp_initialization_options(Some(&json!({"rename":false})));
    assert!(matches!(
        state.capture_native_linked_route(),
        NativeLinkedNamesRoute::Disabled
    ));
    let gate = state.native_names.read();
    assert!(gate.parser.get().is_none());
    assert!(gate.linked.get().is_none());
}

#[test]
fn lazily_captured_parser_identity_still_rejects_actual_configuration_aba() {
    let state = ServerState::new();
    let ticket = state.capture_native_names_parser();
    assert_eq!(
        state.with_current_native_names_parser(&ticket, |_| ()),
        Ok(())
    );
    assert!(state.native_names.read().linked.get().is_none());
    state.set_dialect_config(Some(VueDialect::PetiteVue));
    state.set_dialect_config(None);
    assert!(state.native_names.read().parser.get().is_none());
    assert_eq!(
        state.with_current_native_names_parser(&ticket, |_| ()),
        Err(NativeNamesConfigurationError::ParserChanged)
    );
    let fresh = state.capture_native_names_parser();
    assert_eq!(
        state.with_current_native_names_parser(&fresh, |_| ()),
        Ok(())
    );
    assert_eq!(
        state.with_current_native_names_parser(&ticket, |_| ()),
        Err(NativeNamesConfigurationError::ParserChanged)
    );
}

#[test]
fn lazily_captured_route_identity_preserves_no_op_and_rejects_actual_route_aba() {
    let state = ServerState::new();
    let enabled = json!({"nativeLinkedEditing":true});
    state.apply_lsp_initialization_options(Some(&enabled));
    let NativeLinkedNamesRoute::Native(ticket) = state.capture_native_linked_route() else {
        panic!("native route expected")
    };
    state.apply_lsp_initialization_options(Some(&enabled));
    assert_eq!(
        state.with_current_native_linked_names(&ticket, |_| ()),
        Ok(())
    );
    state.apply_lsp_initialization_options(Some(&json!({"nativeLinkedEditing":false})));
    state.apply_lsp_initialization_options(Some(&enabled));
    assert!(state.native_names.read().linked.get().is_none());
    assert_eq!(
        state.with_current_native_linked_names(&ticket, |_| ()),
        Err(NativeNamesConfigurationError::RouteChanged)
    );
    let NativeLinkedNamesRoute::Native(fresh) = state.capture_native_linked_route() else {
        panic!("native route expected")
    };
    assert_eq!(
        state.with_current_native_linked_names(&fresh, |_| ()),
        Ok(())
    );
    assert_eq!(
        state.with_current_native_linked_names(&ticket, |_| ()),
        Err(NativeNamesConfigurationError::RouteChanged)
    );
}
