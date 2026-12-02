//! A VNode used as `<component :is>` is already constructed. Its incidental
//! `key` binding is not a fresh component-prop assignment in vue-tsc.

use super::{create_project_case, resolve_test_tsgo_binary, snapshot_project_diagnostics};

#[test]
fn vnode_dynamic_targets_do_not_add_component_key_errors() {
    if resolve_test_tsgo_binary().is_none() {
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
    assert_eq!(diagnostics.len(), 3, "{diagnostics:#?}");
    assert_eq!(
        diagnostics.iter().map(|row| row.1).collect::<Vec<_>>(),
        [Some(2322), Some(2322), Some(2339)],
        "ordinary component keys and VNode key expressions remain checked"
    );
    assert!(
        diagnostics[0].2.starts_with("16:11:error "),
        "{diagnostics:#?}"
    );
    assert!(
        diagnostics[1].2.starts_with("17:27:error "),
        "{diagnostics:#?}"
    );
    assert!(
        diagnostics[2].2.contains("Property 'missing'"),
        "{diagnostics:#?}"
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
