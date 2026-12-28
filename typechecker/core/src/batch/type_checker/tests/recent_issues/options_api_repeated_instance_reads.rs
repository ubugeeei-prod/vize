//! A missing Options API member reports at every authored read, not once per name.

use super::super::{BatchTypeChecker, relative_path, resolve_test_tsgo_binary};
use crate::batch::TypeChecker;
use std::path::Path;
use vize_carton::{String, cstr};

#[test]
fn options_api_missing_instance_members_report_each_authored_read() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let broken = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/options-api-repeated-instance-reads/App.vue.txt"
    );
    let repaired = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/options-api-repeated-instance-reads/Repaired.vue.txt"
    );
    let root = super::real_vue::create_project_case(
        "options-api-repeated-instance-reads",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/options-api-repeated-instance-reads/tsconfig.json.txt"
                ),
            ),
            ("src/App.vue", repaired),
        ],
    );
    assert_eq!(snapshot(&root), []);
    std::fs::write(root.join("src/App.vue"), broken).unwrap();
    let diagnostics = snapshot(&root);
    std::fs::write(root.join("src/App.vue"), repaired).unwrap();
    assert_eq!(snapshot(&root), []);
    std::fs::remove_dir_all(root).unwrap();

    let mut positions = diagnostics
        .iter()
        .map(|(file, code, rendered)| {
            assert_eq!(file.as_str(), "src/App.vue");
            assert_eq!(*code, Some(2339));
            let (position, message) = rendered.split_once(":error ").unwrap();
            assert_eq!(
                portable_instance_wording(message),
                "Property 'missing' does not exist on type '<authored instance>'."
            );
            let (line, column) = position.split_once(':').unwrap();
            (line.parse::<u32>().unwrap(), column.parse::<u32>().unwrap())
        })
        .collect::<Vec<_>>();
    positions.sort_unstable();
    assert_eq!(
        positions,
        [
            (6, 10),
            (6, 20),
            (6, 32),
            (6, 53),
            (6, 62),
            (6, 87),
            (7, 15),
            (7, 26),
            (8, 19),
            (11, 23),
            (11, 46)
        ]
    );
}

fn snapshot(root: &Path) -> Vec<(String, Option<u32>, String)> {
    let mut checker = BatchTypeChecker::new(root).expect("batch checker");
    checker.enable_options_api();
    checker.scan_project().expect("project scan");
    checker
        .check_project()
        .expect("native diagnostics")
        .diagnostics
        .into_iter()
        .map(|diagnostic| {
            assert_eq!(diagnostic.severity, 1);
            (
                relative_path(root, &diagnostic.file),
                diagnostic.code,
                cstr!(
                    "{}:{}:error {}",
                    diagnostic.line + 1,
                    diagnostic.column + 1,
                    diagnostic.message
                ),
            )
        })
        .collect()
}

/// Vue's actual instance alias varies by installed version. Preserve the
/// diagnostic wording and reject any other receiver, including a loose stub.
fn portable_instance_wording(message: &str) -> &str {
    const PREFIX: &str = "Property 'missing' does not exist on type '";
    match message.strip_prefix(PREFIX) {
        Some(instance)
            if instance.starts_with("CreateComponentPublicInstance")
                && instance.ends_with("'.") =>
        {
            "Property 'missing' does not exist on type '<authored instance>'."
        }
        _ => message,
    }
}

#[test]
fn options_api_recovered_positions_use_only_authored_value_tokens() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = super::real_vue::create_project_case(
        "options-api-repeated-instance-roles",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/options-api-repeated-instance-reads/tsconfig.json.txt"
                ),
            ),
            (
                "src/App.vue",
                r#"<script lang="ts">
import { defineComponent } from 'vue'
export default defineComponent({data(){return {count:1}}})
</script>
<template>
  <p>{{[missing,(missing=0),(0 as missing)]}}</p>
  <p v-for="value in [missing &amp;&amp; missing]">{{value}}</p>
  <p v-for="value in [miss\u0069ng, miss\u0069ng]">{{value}}</p>
  <p v-for="value in [missing, missing.]">{{value}}</p>
</template>"#,
            ),
        ],
    );
    let diagnostics = snapshot(&root);
    std::fs::remove_dir_all(root).unwrap();
    let positions = diagnostics
        .iter()
        .filter(|(_, code, _)| *code == Some(2339))
        .map(|(_, _, text)| text.split_once(":error ").unwrap().0)
        .collect::<Vec<_>>();
    assert_eq!(
        positions,
        ["6:9", "6:18", "7:23", "7:42", "8:23", "8:37", "9:23"],
        "{diagnostics:?}"
    );
}

#[test]
fn options_api_entity_loop_sources_use_authored_offsets() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let broken = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/options-api-entity-loop-sources/App.vue.txt"
    );
    let repaired = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/options-api-entity-loop-sources/Repaired.vue.txt"
    );
    let root = super::real_vue::create_project_case(
        "options-api-entity-loop-sources",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/options-api-entity-loop-sources/tsconfig.json.txt"
                ),
            ),
            ("src/App.vue", repaired),
        ],
    );
    assert_eq!(snapshot(&root), []);
    std::fs::write(root.join("src/App.vue"), broken).unwrap();
    let diagnostics = snapshot(&root);
    std::fs::write(root.join("src/App.vue"), repaired).unwrap();
    assert_eq!(snapshot(&root), []);
    std::fs::remove_dir_all(root).unwrap();

    // The existing unrelated type-only diagnostic is a lexical type error,
    // not a new public-instance read. Keep its preexisting behavior explicit.
    let other_codes = diagnostics
        .iter()
        .filter(|(_, code, _)| *code != Some(2339))
        .map(|(_, code, _)| *code)
        .collect::<Vec<_>>();
    assert_eq!(other_codes, [Some(2749)], "{diagnostics:?}");

    // Positions refer to the authored HTML bytes, not to the shorter entity-
    // decoded JS expression. The oracle currently reports decoded coordinates.
    let mut positions = diagnostics
        .iter()
        .filter(|(_, code, _)| *code == Some(2339))
        .map(|(_, _, rendered)| {
            let (position, message) = rendered.split_once(":error ").unwrap();
            assert_eq!(
                portable_instance_wording(message),
                "Property 'missing' does not exist on type '<authored instance>'."
            );
            let (line, col) = position.split_once(':').unwrap();
            (line.parse::<u32>().unwrap(), col.parse::<u32>().unwrap())
        })
        .collect::<Vec<_>>();
    positions.sort_unstable();
    assert_eq!(
        positions,
        [
            (6, 36),
            (6, 45),
            (7, 25),
            (7, 44),
            (8, 60),
            (8, 101),
            (9, 36),
            (9, 45)
        ],
        "{diagnostics:?}"
    );
}
