use super::*;
const SOURCE: &str = include_str!(
    "../../../../../tests/_fixtures/differential/linter/plugin-binding-initializers-14657/QueryTabs.vue.txt"
);

#[test]
fn setup_initializers_are_lexical_and_do_not_change_the_existing_binding_packet() {
    let document = PluginDocument::build(SOURCE, "QueryTabs.vue").unwrap();
    let original = project(&document, &["bindings".to_owned()]).unwrap();
    assert!(document.production.croquis.get().is_some());
    assert!(document.production.initializer_croquis.get().is_none());
    let combined = project(
        &document,
        &["bindings".to_owned(), "binding-initializers".to_owned()],
    )
    .unwrap();
    assert_eq!(combined["bindings"], original["bindings"]);
    assert_eq!(
        combined["binding-initializers"],
        json!([
            ["count", {"callee":"ref", "span":[70,76]}],
            ["tab", {"callee":"useQueryRef", "span":[37,55]}]
        ])
    );
    assert_eq!(
        project(&document, &["binding-initializers".to_owned()]).unwrap()["binding-initializers"],
        combined["binding-initializers"]
    );
}

#[test]
fn initializers_exclude_nested_destructured_member_optional_and_non_call_values() {
    let source = "<script setup>const direct = factory(); const alias = direct; const { x } = other(); const member = api.factory(); const optional = factory?.(); function f() { const nested = useQueryRef(); } { const blocked = useTableView(); }</script><template>{{ direct }}</template>";
    let document = PluginDocument::build(source, "Scopes.vue").unwrap();
    assert_eq!(
        project(&document, &["binding-initializers".to_owned()]).unwrap(),
        Map::from_iter([(
            "binding-initializers".to_owned(),
            json!([["direct", {"callee":"factory", "span":[29,38]}]])
        )])
    );
}

#[test]
fn split_and_plain_programs_do_not_claim_one_setup_initializer_owner() {
    for source in [
        "<script>const plain = factory()</script><template>ok</template>",
        "<script>const plain = factory()</script><script setup>const setup = useQueryRef()</script><template>ok</template>",
        "<script setup>const setup = useQueryRef()</script><script>const plain = factory()</script><template>ok</template>",
    ] {
        let document = PluginDocument::build(source, "Split.vue").unwrap();
        assert_eq!(
            project(&document, &["binding-initializers".to_owned()]).unwrap(),
            Map::from_iter([("binding-initializers".to_owned(), json!([]))])
        );
    }
}

#[test]
fn initializer_first_and_interface_only_requests_keep_their_demand_profiles() {
    let rich = PluginDocument::build(SOURCE, "QueryTabs.vue").unwrap();
    let initializers = project(&rich, &["binding-initializers".to_owned()]).unwrap();
    let bindings = project(&rich, &["bindings".to_owned()]).unwrap();
    assert!(rich.production.croquis.get().is_none());
    assert!(rich.production.initializer_croquis.get().is_some());
    let ordinary = PluginDocument::build(SOURCE, "QueryTabs.vue").unwrap();
    project(&ordinary, &[Facet::Signature.group().to_owned()]).unwrap();
    assert!(ordinary.production.croquis.get().is_some());
    assert!(ordinary.production.initializer_croquis.get().is_none());
    assert_eq!(
        project(&ordinary, &["bindings".to_owned()]).unwrap(),
        bindings
    );
    assert_eq!(
        project(&ordinary, &["binding-initializers".to_owned()]).unwrap(),
        initializers
    );
}
