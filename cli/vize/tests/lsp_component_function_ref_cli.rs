#![cfg(test)]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
//! The editor types a function `ref` on a component as `vize check` does: the
//! `VNodeRef` parameter type is accepted, an incompatible one reports once.
use crate::support::lsp_vue_project::Fixture;
use serde_json::json;

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            "../../../tests/_fixtures/differential/typechecker/component-function-ref-contract/",
            $name,
            ".txt"
        ))
    };
}

const CONTRACT: &str = fixture!("Contract.vue");
const PRECISE: &str = fixture!("Precise.vue");
const INVALID: &str = fixture!("Invalid.vue");

#[test]
fn component_function_refs_accept_the_vnode_ref_contract_in_the_editor() {
    let mut fixture = Fixture::new_with_vue_options_api_component_project(
        CONTRACT,
        "src/Contract.vue",
        &[
            ("tsconfig.json", fixture!("tsconfig.json")),
            ("src/Emits.vue", fixture!("Emits.vue")),
            ("src/Plain.vue", fixture!("Plain.vue")),
            ("src/Generic.vue", fixture!("Generic.vue")),
            ("src/Options.vue", fixture!("Options.vue")),
            ("src/components.ts", fixture!("components.ts")),
            ("src/Precise.vue", PRECISE),
            ("src/Invalid.vue", INVALID),
        ],
    );
    assert_eq!(fixture.open(CONTRACT), json!([]));
    let precise = fixture.write_file("src/Precise.vue", PRECISE);
    assert_eq!(fixture.open_file(&precise, PRECISE), json!([]));

    let invalid = fixture.write_file("src/Invalid.vue", INVALID);
    let diagnostics = fixture.open_file(&invalid, INVALID);
    let mut reported: Vec<_> = diagnostics
        .as_array()
        .unwrap()
        .iter()
        .map(|diagnostic| {
            (
                diagnostic["range"]["start"]["line"].as_u64().unwrap(),
                diagnostic["range"]["start"]["character"].as_u64().unwrap(),
                diagnostic["code"].as_i64().unwrap(),
            )
        })
        .collect();
    reported.sort_unstable();
    assert_eq!(
        reported,
        [
            (11, 10, 2322),
            (12, 10, 2322),
            (13, 10, 2322),
            (14, 10, 2322),
            (15, 33, 2345),
            (16, 29, 2339),
            (17, 35, 2345),
            (18, 41, 2339),
            (19, 22, 2322),
            (20, 41, 2339),
        ],
        "{diagnostics:#}"
    );
    fixture.shutdown();
}
