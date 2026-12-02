//! A VNode used as `<component :is>` is already constructed. Its incidental
//! `key` binding is not a fresh component-prop assignment in vue-tsc.

use super::super::{create_project_case_without_node_modules, write_test_vue_stub};
use super::real_vue::create_project_case;
use super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};

#[test]
fn vnode_dynamic_targets_do_not_add_component_key_errors() {
    if resolve_test_tsgo_binary().is_none() {
        assert!(
            std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none(),
            "required native checker must execute this regression"
        );
        return;
    }
    let project = create_project_case(
        "component-key-vnode-targets",
        &[("src/Child.vue", CHILD), ("src/App.vue", APP)],
    );
    std::fs::write(
        project.join("tsconfig.json"),
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/component-key-vnode-targets-20261202/tsconfig.json.txt"
        )),
    ).expect("write the pinned key-check configuration");
    let diagnostics = snapshot_project_diagnostics(&project).expect("check VNode key targets");
    let _ = std::fs::remove_dir_all(&project);
    assert_eq!(
        diagnostics
            .iter()
            .map(|(file, code, message)| (file.as_str(), *code, message.as_str()))
            .collect::<Vec<_>>(),
        [
            (
                "src/App.vue",
                Some(2322),
                "19:11:error Type 'bigint' is not assignable to type 'PropertyKey | undefined'."
            ),
            (
                "src/App.vue",
                Some(2322),
                "20:27:error Type '{ id: number; }' is not assignable to type 'PropertyKey | undefined'."
            ),
            (
                "src/App.vue",
                Some(2339),
                "21:41:error Property 'missing' does not exist on type '{ id: number; }'."
            ),
        ],
        "VNode targets stay clean; ordinary constructor keys and authored expressions stay checked"
    );
}

const CHILD: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/component-key-vnode-targets-20261202/Child.vue.txt"
));

const APP: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/component-key-vnode-targets-20261202/App.vue.txt"
));

#[test]
fn missing_vnode_type_keeps_dynamic_constructor_key_checks() {
    if resolve_test_tsgo_binary().is_none() {
        assert!(
            std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none(),
            "required native checker must execute this regression"
        );
        return;
    }
    for exact in [false, true] {
        let project = create_project_case_without_node_modules(
            &format!("missing-vnode-constructor-keys-{exact}"),
            &[(
                "src/Shim.vue",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/component-key-vnode-targets-20261202/Shim.vue.txt"
                )),
            )],
        );
        write_test_vue_stub(&project.join("node_modules")).expect("write supported Vue shim");
        std::fs::write(project.join("node_modules/@vue/runtime-dom/index.d.ts"), include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/component-key-vnode-targets-20261202/VueWithoutVNode.d.ts.txt"
        ))).expect("omit only the optional public VNode type");
        let config_path = project.join("tsconfig.json");
        let mut config: serde_json::Value = serde_json::from_slice(
            &std::fs::read(&config_path).expect("read checker configuration"),
        )
        .expect("parse checker configuration");
        config["compilerOptions"]["exactOptionalPropertyTypes"] = exact.into();
        std::fs::write(config_path, serde_json::to_vec(&config).unwrap()).unwrap();
        let diagnostics =
            snapshot_project_diagnostics(&project).expect("check shim constructor keys");
        let _ = std::fs::remove_dir_all(&project);
        let expected = if exact {
            vec![
                (
                    "src/Shim.vue",
                    Some(2322),
                    "8:10:error Type 'bigint' is not assignable to type 'PropertyKey'.",
                ),
                (
                    "src/Shim.vue",
                    Some(2322),
                    "9:26:error Type 'bigint' is not assignable to type 'PropertyKey'.",
                ),
                (
                    "src/Shim.vue",
                    Some(2339),
                    "12:38:error Property 'missing' does not exist on type '{ id: number; }'.",
                ),
                (
                    "src/Shim.vue",
                    Some(2379),
                    "10:10:error Argument of type '{ key: undefined; }' is not assignable to parameter of type 'Pick<$PublicComponentInputProps, \"key\">' with 'exactOptionalPropertyTypes: true'. Consider adding 'undefined' to the types of the target's properties.\nTypes of property 'key' are incompatible.\nType 'undefined' is not assignable to type 'PropertyKey'.",
                ),
                (
                    "src/Shim.vue",
                    Some(2379),
                    "11:26:error Argument of type '{ key: undefined; }' is not assignable to parameter of type 'Pick<$PublicComponentInputProps, \"key\">' with 'exactOptionalPropertyTypes: true'. Consider adding 'undefined' to the types of the target's properties.\nTypes of property 'key' are incompatible.\nType 'undefined' is not assignable to type 'PropertyKey'.",
                ),
            ]
        } else {
            vec![
                (
                    "src/Shim.vue",
                    Some(2322),
                    "8:10:error Type 'bigint' is not assignable to type 'PropertyKey | undefined'.",
                ),
                (
                    "src/Shim.vue",
                    Some(2322),
                    "9:26:error Type 'bigint' is not assignable to type 'PropertyKey | undefined'.",
                ),
                (
                    "src/Shim.vue",
                    Some(2339),
                    "12:38:error Property 'missing' does not exist on type '{ id: number; }'.",
                ),
            ]
        };
        assert_eq!(
            diagnostics
                .iter()
                .map(|(file, code, message)| (file.as_str(), *code, message.as_str()))
                .collect::<Vec<_>>(),
            expected,
            "exact={exact}"
        );
    }
}

#[test]
fn vnode_shaped_callable_and_constructor_targets_keep_key_checks() {
    if resolve_test_tsgo_binary().is_none() {
        assert!(
            std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none(),
            "required native checker must execute this regression"
        );
        return;
    }
    let project = create_project_case(
        "vnode-shaped-definite-components",
        &[
            (
                "src/Hybrid.vue",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/component-key-vnode-targets-20261202/Hybrid.vue.txt"
                )),
            ),
            (
                "tsconfig.json",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/component-key-vnode-targets-20261202/tsconfig.json.txt"
                )),
            ),
        ],
    );
    let diagnostics =
        snapshot_project_diagnostics(&project).expect("check definite component keys");
    let _ = std::fs::remove_dir_all(&project);
    assert_eq!(
        diagnostics
            .iter()
            .map(|(file, code, message)| (file.as_str(), *code, message.as_str()))
            .collect::<Vec<_>>(),
        [
            (
                "src/Hybrid.vue",
                Some(2322),
                "10:28:error Type 'bigint' is not assignable to type 'PropertyKey | undefined'."
            ),
            (
                "src/Hybrid.vue",
                Some(2322),
                "11:30:error Type 'bigint' is not assignable to type 'PropertyKey | undefined'."
            ),
            (
                "src/Hybrid.vue",
                Some(2322),
                "12:12:error Type 'bigint' is not assignable to type 'PropertyKey | undefined'."
            ),
            (
                "src/Hybrid.vue",
                Some(2322),
                "13:26:error Type 'bigint' is not assignable to type 'PropertyKey | undefined'."
            ),
        ]
    );
}
