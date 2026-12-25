use davinci_test_support::script_block_project as project;

#[test]
fn native_spreads_require_objects_and_map_errors_to_the_operand() {
    let source = r#"<script setup lang="ts">
const attrs = { id: 'root' };
const nullable: object | null | undefined = attrs;
const invalid = 1;
</script>
<template>
  <div v-bind="attrs" />
  <div v-bind="nullable" />
  <div v-bind="invalid" />
</template>"#;
    assert_eq!(
        project::check(&[("src/App.vue", source)]),
        ["src/App.vue(9,16): error TS2698: Spread types may only be created from object types."]
    );
}

/// `vue-tsc` writes a later `.prop` binding and a later `:[name]` binding into
/// the same props literal as the spread, so both override the spread's keys
/// and `vue-tsc` reports nothing here.
#[test]
fn later_dom_property_and_dynamic_keys_override_a_native_spread() {
    let source = include_str!(
        "../../../../tests/_fixtures/differential/typechecker/native-element-vbind-spread-overrides/App.vue.txt"
    );
    let diagnostics = project::check(&[("src/App.vue", source)]);
    assert!(diagnostics.is_empty(), "{diagnostics:#?}");

    // Without the overriding bindings, both spreads are still checked.
    let unbound = source
        .replace(" :[name]=\"true\"", "")
        .replace(" :disabled.prop=\"true\"", "");
    let heads: Vec<_> = project::check(&[("src/App.vue", &unbound)])
        .iter()
        .map(|row| row.lines().next().unwrap_or_default().to_owned())
        .collect();
    assert_eq!(
        heads,
        [
            "src/App.vue(6,18): error TS2322: Type '{ disabled: string; }' is not assignable to type 'InputHTMLAttributes & ReservedProps & Record<string, unknown>'.",
            "src/App.vue(7,18): error TS2322: Type '{ disabled: \"yes\"; }' is not assignable to type 'InputHTMLAttributes & ReservedProps & Record<string, unknown>'.",
        ]
    );
}

/// TS2464 is anchored at the directive (`:`), where `vue-tsc` reports it.
#[test]
fn dynamic_directive_arguments_require_property_keys() {
    let source = "<script setup lang=\"ts\">const name = {};</script>\n<template>\n  <div :[name]=\"123\"></div>\n</template>";
    assert_eq!(
        project::check(&[("src/App.vue", source)]),
        [
            "src/App.vue(3,8): error TS2464: A computed property name must be of type 'string', 'number', 'symbol', or 'any'."
        ]
    );
}

#[test]
fn nullable_dynamic_listener_names_disable_events_without_key_errors() {
    let source = "<script setup lang=\"ts\">let event: string | null = null; const handler = () => {};</script><template><div @[event]=\"handler\" /></template>";
    assert!(project::check(&[("src/App.vue", source)]).is_empty());
    let invalid = source.replace("@[event]", "@[missing]");
    let diagnostics = project::check(&[("src/App.vue", &invalid)]);
    assert_eq!(
        diagnostics,
        [
            "src/App.vue(1,109): error TS2339: Property 'missing' does not exist on the component instance."
        ]
    );
}
