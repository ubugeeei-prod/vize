use super::{configured, expected, finding, packet, tsx};
macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/linter/standalone-props-mutations/",
            $name
        ))
    };
}

#[test]
fn nested_exported_and_satisfies_wrapped_factories_keep_exact_module_packets() {
    for (source, name) in [
        (fixture!("ReviewNested.tsx.txt"), "Nested.tsx"),
        (fixture!("ReviewConst.tsx.txt"), "Const.tsx"),
        (fixture!("ReviewWrapped.tsx.txt"), "Wrapped.tsx"),
    ] {
        assert_eq!(
            packet(&tsx(&configured(false), source, name)),
            expected(
                name,
                vec![finding(source, "props.open = false", "props.open")]
            )
        );
    }
}

#[test]
fn typed_factory_callees_share_the_same_constant_options_diagnostic_once() {
    let source = fixture!("ReviewTyped.tsx.txt");
    assert_eq!(
        packet(&tsx(&configured(false), source, "Typed.tsx")),
        expected(
            "Typed.tsx",
            vec![finding(source, "props.open = false", "props.open")]
        )
    );
}

#[test]
fn reassigned_options_cannot_grant_the_initializer_component_provenance() {
    let source = fixture!("ReviewChanged.tsx.txt");
    assert_eq!(
        packet(&tsx(&configured(false), source, "Changed.tsx")),
        expected("Changed.tsx", vec![])
    );
}

#[test]
fn wrapped_literal_sfc_options_keep_escaped_key_admission_and_real_context() {
    let source = fixture!("ReviewSfcWrapped.vue.txt");
    let mut diagnostic = finding(source, "p.open = false", "p.open");
    diagnostic["message"] = serde_json::json!("Unexpected mutation of prop 'p.open' in <script>");
    assert_eq!(
        packet(&configured(false).lint_sfc(source, "Wrapped.vue")),
        expected("Wrapped.vue", vec![diagnostic])
    );
}
