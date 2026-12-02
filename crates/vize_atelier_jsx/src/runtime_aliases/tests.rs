use super::RuntimeAliases;
use crate::{JsxLang, parse};
use oxc_semantic::{Scoping, SemanticBuilder};

#[test]
fn canonical_requests_cover_only_supported_writes_and_actual_probe_names_agree() {
    let candidates = super::CANONICAL_CANDIDATES;
    assert_eq!(
        candidates[..4].to_vec(),
        vize_l4::targets::dom::artifact::supported_dom_helper_aliases().collect::<Vec<_>>()
    );
    let scopes = scoping(
        "const _isVNode = 0; function nested(_isSlot, _createVNode) { return _createVNode; }",
    );
    let aliases = RuntimeAliases::allocate(&scopes, candidates);
    let helpers = aliases.helper_overrides();
    let actual = aliases.emit_aliases(&helpers);
    let probe = actual.slot_probe.unwrap();
    assert_eq!(probe.is_slot, "_isSlot$1");
    assert_eq!(probe.is_vnode, "_isVNode$1");
    assert_eq!(
        helpers
            .iter()
            .find(|helper| helper.export == "isVNode")
            .unwrap()
            .alias,
        probe.is_vnode
    );
    assert!(helpers.iter().all(|helper| !helper.export.starts_with('@')));
    assert!(aliases.iter().all(|(_, name)| {
        !vize_l4::targets::dom::artifact::canonical_dom_helpers().any(|(_, fixed)| fixed == name)
    }));
}

pub(super) const CANDIDATES: &[(&str, &str)] = &[
    ("createVNode", "_createVNode"),
    ("resolveComponent", "_resolveComponent"),
    ("Fragment", "_Fragment"),
    ("isVNode", "_isVNode"),
];

fn scoping(source: &str) -> Scoping {
    let allocator = oxc_allocator::Allocator::default();
    let parsed = parse::parse_module(&allocator, source, JsxLang::Tsx);
    assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
    let semantic = SemanticBuilder::new().build(&parsed.program);
    assert!(
        semantic.diagnostics.is_empty(),
        "{:?}",
        semantic.diagnostics
    );
    semantic.semantic.into_scoping()
}

#[test]
fn decoded_symbols_all_nested_bindings_and_unresolved_globals_are_reserved() {
    let scopes = scoping(
        r#"
        const \u005fcreateVNode = "authored";
        function nested({ _resolveComponent }) {
            return function _Fragment() { return \u005fisVNode; };
        }
    "#,
    );
    let aliases = RuntimeAliases::allocate(&scopes, CANDIDATES);
    assert_eq!(aliases.lookup("createVNode"), Some("_createVNode$1"));
    assert_eq!(
        aliases.lookup("resolveComponent"),
        Some("_resolveComponent$1")
    );
    assert_eq!(aliases.lookup("Fragment"), Some("_Fragment$1"));
    assert_eq!(aliases.lookup("isVNode"), Some("_isVNode$1"));
    assert_eq!(aliases.iter().count(), 4);
    assert!(!aliases.is_empty());
}

#[test]
fn future_canonical_candidates_and_prior_generated_names_are_reserved() {
    let scopes = scoping("const _helper = null;");
    let aliases = RuntimeAliases::allocate(
        &scopes,
        &[
            ("first", "_helper"),
            ("future", "_helper$1"),
            ("duplicateLocal", "_helper"),
        ],
    );
    assert_eq!(aliases.lookup("first"), Some("_helper$2"));
    assert_eq!(aliases.lookup("future"), None);
    assert_eq!(aliases.lookup("duplicateLocal"), Some("_helper$3"));
    assert_eq!(aliases.lookup("absent"), None);
    assert_eq!(
        aliases.iter().collect::<Vec<_>>(),
        [("first", "_helper$2"), ("duplicateLocal", "_helper$3"),]
    );
}

#[test]
fn nonbinding_properties_comments_and_strings_do_not_reserve_aliases() {
    let scopes = scoping(
        r#"
        const authored = { _createVNode: "_resolveComponent", _Fragment: "_isVNode" };
        // _createVNode _resolveComponent _Fragment _isVNode
        authored._createVNode;
    "#,
    );
    let aliases = RuntimeAliases::allocate(&scopes, CANDIDATES);
    assert!(aliases.is_empty());
    assert_eq!(aliases.overrides.capacity(), 0);
    assert_eq!(aliases.lookup("createVNode"), None);
}

#[test]
fn empty_request_retains_no_scope_copy_or_override_storage() {
    let scopes = scoping("const _createVNode = () => _isVNode;");
    let aliases = RuntimeAliases::allocate(&scopes, &[]);
    assert!(aliases.is_empty());
    assert_eq!(aliases.overrides.capacity(), 0);
}

#[test]
fn private_internal_keys_share_the_same_hygiene_without_export_classification() {
    let scopes = scoping("function nested(_isSlot) { return _isSlot; }");
    let aliases = RuntimeAliases::allocate(&scopes, &[("@private-slot-probe", "_isSlot")]);
    assert_eq!(aliases.lookup("@private-slot-probe"), Some("_isSlot$1"));
    assert_eq!(aliases.lookup("isVNode"), None);
}
