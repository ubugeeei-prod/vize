//! Under `strictComponentAttrs`, a component with `inheritAttrs: false` that
//! passes `$attrs` to Vue's `mergeProps` forwards every attribute, as Vue's
//! runtime does: `mergeProps` copies every key of every argument. A function
//! of the same name from another module may drop keys, so it forwards none.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};

type Diagnostic = (vize_carton::String, Option<u32>, vize_carton::String);

macro_rules! reported {
    ($file:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/strict-attrs-merge-props/",
            $file
        ))
    };
}

fn check(name: &str, foo: &str, app: &str) -> Vec<Diagnostic> {
    let root = super::real_vue::create_project_case(
        vize_carton::cstr!("strict-attrs-merge-props-{name}").as_str(),
        &[
            ("tsconfig.json", reported!("tsconfig.json.txt")),
            ("merge.ts", reported!("merge.ts.txt")),
            ("Bar.vue", reported!("Bar.vue.txt")),
            ("Foo.vue", foo),
            ("App.vue", app),
        ],
    );
    let snapshot = snapshot_project_diagnostics(&root);
    let _ = std::fs::remove_dir_all(&root);
    snapshot.unwrap()
}

/// The attributes `Foo` forwards from `Bar`'s `<button>` root, as the strict
/// attribute check prints them.
const BUTTON_ROOT_ATTRS: &str = "$PublicComponentAttrs & { about?: unknown; accesskey?: unknown; \"aria-activedescendant\"?: unknown; \"aria-atomic\"?: unknown; \"aria-autocomplete\"?: unknown; \"aria-busy\"?: unknown; \"aria-checked\"?: unknown; \"aria-colcount\"?: unknown; ... 187 more ...; vocab?: unknown; }";

/// What a component that forwards nothing accepts beyond its props.
const NO_FORWARDED_ATTRS: &str = "$PublicComponentAttrs";

fn undeclared(name: &str, attrs: &str) -> Vec<Diagnostic> {
    vec![(
        "App.vue".into(),
        Some(2353),
        vize_carton::cstr!(
            "6:8:error Object literal may only specify known properties, and '\"{name}\"' does not exist in type '$ComponentCheckProps<Props, {attrs}>'."
        ),
    )]
}

/// The reported project and its variants, byte for byte: `Bar`'s prop is a
/// known attribute of `Foo` through a direct or aliased Vue `mergeProps`,
/// while a name `Bar` does not declare, and every attribute given to a
/// foreign `mergeProps`, stay unknown.
#[test]
fn attrs_merged_by_vue_merge_props_are_forwarded() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let merge_props = reported!("MergeProps.vue.txt");
    let attribute = reported!("Attribute.vue.txt");
    for (name, foo, app, expected) in [
        ("merge-props", merge_props, attribute, Vec::new()),
        (
            "unknown-attribute",
            merge_props,
            reported!("UnknownAttribute.vue.txt"),
            undeclared("nope", BUTTON_ROOT_ATTRS),
        ),
        (
            "aliased-merge-props",
            reported!("AliasedMergeProps.vue.txt"),
            attribute,
            Vec::new(),
        ),
        (
            "foreign-merge-props",
            reported!("ForeignMergeProps.vue.txt"),
            attribute,
            undeclared("disabled", NO_FORWARDED_ATTRS),
        ),
    ] {
        let expected: Vec<Diagnostic> = expected;
        assert_eq!(check(name, foo, app), expected, "{name}");
    }
}
