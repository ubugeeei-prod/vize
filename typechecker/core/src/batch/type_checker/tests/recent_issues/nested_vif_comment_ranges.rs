//! Native diagnostics in folded v-if conditions, which still retain comments.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};

#[test]
fn commented_nested_vif_conditions_keep_native_diagnostic_ranges() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let fixtures = [
        (
            "src/App.vue",
            include_str!(
                "../../../../../../../tests/_fixtures/differential/typechecker/commented-nested-vif-ranges/App.vue.txt"
            ),
            [(6, 33), (7, 52), (9, 12)],
        ),
        (
            "src/Chain.vue",
            include_str!(
                "../../../../../../../tests/_fixtures/differential/typechecker/commented-nested-vif-ranges/Chain.vue.txt"
            ),
            [(6, 33), (7, 57), (12, 12)],
        ),
        (
            "src/ChainVapor.vue",
            include_str!(
                "../../../../../../../tests/_fixtures/differential/typechecker/commented-nested-vif-ranges/ChainVapor.vue.txt"
            ),
            [(6, 33), (7, 57), (12, 12)],
        ),
        (
            "src/Vapor.vue",
            include_str!(
                "../../../../../../../tests/_fixtures/differential/typechecker/commented-nested-vif-ranges/Vapor.vue.txt"
            ),
            [(6, 33), (7, 52), (9, 12)],
        ),
    ];
    let root = super::real_vue::create_project_case(
        "commented-nested-vif-ranges",
        &[(
            "tsconfig.json",
            include_str!(
                "../../../../../../../tests/_fixtures/differential/typechecker/commented-nested-vif-ranges/tsconfig.json.txt"
            ),
        )],
    );
    std::fs::create_dir_all(root.join("src")).unwrap();
    for (file, source, _) in fixtures {
        std::fs::write(root.join(file), source.replace("user.title", "user.name")).unwrap();
    }
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    for (file, source, _) in fixtures {
        std::fs::write(root.join(file), source).unwrap();
    }
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    for (file, source, _) in fixtures {
        std::fs::write(root.join(file), source.replace("user.title", "user.name")).unwrap();
    }
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::remove_dir_all(root).unwrap();

    let mut expected = fixtures.into_iter().flat_map(|(file, _, positions)| {
        positions.into_iter().map(move |(line, column)| (
            vize_carton::String::from(file),
            Some(2339),
            vize_carton::cstr!(
                "{line}:{column}:error Property 'title' does not exist on type '{{ name: string; }}'."
            ),
        ))
    }).collect::<Vec<_>>();
    expected.sort();
    assert_eq!(diagnostics, expected);
}
