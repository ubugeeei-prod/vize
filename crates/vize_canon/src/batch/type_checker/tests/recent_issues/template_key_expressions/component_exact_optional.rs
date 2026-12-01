//! A component's `:key` under `exactOptionalPropertyTypes`.
//!
//! Vue types a component's `key` through `VNodeProps` (`key?: PropertyKey`),
//! so with the option on a key that may be `undefined` is rejected. Native
//! elements and fragment templates resolve `key` through `ReservedProps`,
//! which declares `PropertyKey | undefined` and stays silent.
//!
//! `vue-tsc 3.3.14` (`typescript` 6.0.3, `vue` 3.5.43) on the pinned fixture:
//!
//! ```text
//! src/List.vue(10,4): error TS2379: Argument of type '{ key: string | number | undefined; name: string; }' is not assignable to parameter of type '{ readonly name: string; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<string, unknown>' with 'exactOptionalPropertyTypes: true'. Consider adding 'undefined' to the types of the target's properties.
//!     Types of property 'key' are incompatible.
//!       Type 'string | number | undefined' is not assignable to type 'PropertyKey'.
//! src/List.vue(11,4): error TS2379: Argument of type '{ key: undefined; name: string; }' is not assignable to parameter of type '{ readonly name: string; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<string, unknown>' with 'exactOptionalPropertyTypes: true'. Consider adding 'undefined' to the types of the target's properties.
//!     Types of property 'key' are incompatible.
//!       Type 'undefined' is not assignable to type 'PropertyKey'.
//! src/List.vue(15,41): error TS2339: Property 'missing' does not exist on type '{ id?: string | number; name?: string; }'.
//! ```
//!
//! Without the option `vue-tsc` reports only the `TS2339` row. The native
//! TypeScript 7 runtime reports the key mismatch as `TS2322` against the same
//! `PropertyKey` target, anchored on the component's tag like the baseline.

use super::super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::create_key_project;
use vize_l0::String;

const CARD: &str = include_str!(
    "../../../../../../../../tests/_fixtures/differential/typechecker/component-key-exact-optional/Card.vue.txt"
);
const LIST: &str = include_str!(
    "../../../../../../../../tests/_fixtures/differential/typechecker/component-key-exact-optional/List.vue.txt"
);
const TSCONFIG: &str = include_str!(
    "../../../../../../../../tests/_fixtures/differential/typechecker/component-key-exact-optional/tsconfig.json.txt"
);

fn diagnostics(name: &str, exact_optional: bool) -> Vec<(String, Option<u32>, String)> {
    let project_root = create_key_project(name, &[("src/Card.vue", CARD), ("src/List.vue", LIST)]);
    let exact_on = "\"exactOptionalPropertyTypes\": true";
    assert!(
        TSCONFIG.contains(exact_on),
        "the pinned tsconfig enables the option"
    );
    let tsconfig = if exact_optional {
        std::borrow::Cow::Borrowed(TSCONFIG)
    } else {
        std::borrow::Cow::Owned(TSCONFIG.replace(exact_on, "\"exactOptionalPropertyTypes\": false"))
    };
    std::fs::write(project_root.join("tsconfig.json"), tsconfig.as_bytes())
        .expect("write the pinned tsconfig");
    let snapshot = snapshot_project_diagnostics(&project_root);
    let _ = std::fs::remove_dir_all(&project_root);
    snapshot.expect("type-check the component key project")
}

#[test]
fn component_keys_reject_undefined_under_exact_optional_property_types() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    assert_eq!(
        diagnostics("component-key-exact-optional", true),
        vec![
            (
                String::from("src/List.vue"),
                Some(2322),
                String::from(
                    "10:4:error Type 'string | number | undefined' is not assignable to type 'PropertyKey'.\nType 'undefined' is not assignable to type 'PropertyKey'."
                ),
            ),
            (
                String::from("src/List.vue"),
                Some(2322),
                String::from(
                    "11:4:error Type 'undefined' is not assignable to type 'PropertyKey'."
                ),
            ),
            (
                String::from("src/List.vue"),
                Some(2339),
                String::from(
                    "15:41:error Property 'missing' does not exist on type '{ id?: string | number; name?: string; }'."
                ),
            ),
        ]
    );
}

#[test]
fn component_keys_accept_undefined_without_exact_optional_property_types() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    assert_eq!(
        diagnostics("component-key-loose-optional", false),
        vec![(
            String::from("src/List.vue"),
            Some(2339),
            String::from(
                "15:41:error Property 'missing' does not exist on type '{ id?: string | number | undefined; name?: string | undefined; }'."
            ),
        )]
    );
}
