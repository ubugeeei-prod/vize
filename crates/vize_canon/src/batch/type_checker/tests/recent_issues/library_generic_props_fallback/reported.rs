//! The reported #13021 project, pinned in the differential pack, through the
//! production batch checker. The pack's `reported-*` cases are executed here,
//! so their pinned inputs and complete diagnostic packets stay authenticated.

use super::super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::super::real_vue::create_project_case;
use super::Diagnostics;
use std::path::{Path, PathBuf};
use vize_carton::{String, cstr};

fn pack_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/typechecker/library-generic-props-fallback-13021")
}

fn pinned_case(id: &str) -> serde_json::Value {
    let pack: serde_json::Value =
        serde_json::from_slice(&std::fs::read(pack_root().join("cases.json")).unwrap()).unwrap();
    pack["cases"]
        .as_array()
        .unwrap()
        .iter()
        .find(|case| case["id"] == id)
        .unwrap_or_else(|| panic!("the pack pins case {id}"))
        .clone()
}

fn run_case(id: &str) -> (Diagnostics, Diagnostics) {
    let case = pinned_case(id);
    let expected_case = if id == "reported-strict" {
        // Keep the four-row history exact. The independent pinned vue-tsc
        // successor also rejects both attributes on the plain VNode function.
        let current: serde_json::Value = serde_json::from_slice(
            &std::fs::read(pack_root().join("strict-functional-props-current.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(
            current["sourceRevision"],
            "e8283d82e53a2f038c8fc780035c83a572152012"
        );
        let selected = &current["cases"][0];
        assert_eq!(selected["id"], case["id"]);
        assert_eq!(selected["inputs"], case["inputs"]);
        assert_eq!(case["diagnostics"].as_array().unwrap().len(), 4);
        assert_eq!(selected["diagnostics"].as_array().unwrap().len(), 6);
        for (old, next) in [0, 1, 3, 4].into_iter().enumerate() {
            assert_eq!(case["diagnostics"][old], selected["diagnostics"][next]);
        }
        selected.clone()
    } else {
        case.clone()
    };
    let inputs = case["inputs"]
        .as_array()
        .unwrap()
        .iter()
        .map(|input| {
            let source =
                std::fs::read_to_string(pack_root().join(input["source"].as_str().unwrap()))
                    .unwrap();
            (input["file"].as_str().unwrap(), source)
        })
        .collect::<Vec<_>>();
    let files = inputs
        .iter()
        .map(|(file, source)| (*file, source.as_str()))
        .collect::<Vec<_>>();
    let root = create_project_case(&cstr!("library-generic-fallback-{id}"), &files);
    let actual = snapshot_project_diagnostics(&root)
        .expect("the native checker should return a complete diagnostic packet");
    let _ = std::fs::remove_dir_all(root);
    let mut expected = expected_case["diagnostics"]
        .as_array()
        .unwrap()
        .iter()
        .map(|diagnostic| {
            assert_eq!(diagnostic["severity"], 1);
            (
                String::from(diagnostic["file"].as_str().unwrap()),
                diagnostic["code"].as_u64().map(|code| code as u32),
                cstr!(
                    "{}:{}:error {}",
                    diagnostic["line"],
                    diagnostic["column"],
                    diagnostic["message"].as_str().unwrap()
                ),
            )
        })
        .collect::<Diagnostics>();
    expected.sort();
    (actual, expected)
}

#[test]
fn reported_project_default_mode_lets_undeclared_attributes_fall_through() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let (actual, expected) = run_case("reported-default-loose");
    assert!(
        actual.iter().all(|(_, code, _)| *code != Some(2353)),
        "no undeclared attribute may be an excess property in loose mode: {actual:#?}",
    );
    assert_eq!(
        actual, expected,
        "the pinned loose packet must match exactly"
    );
}

#[test]
fn reported_project_strict_mode_keeps_every_excess_property_row() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let (actual, expected) = run_case("reported-strict");
    assert_eq!(
        actual, expected,
        "the pinned strict packet must match exactly"
    );
}

#[test]
fn callable_constructor_keeps_constructor_props_priority() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let source = pack_root().join("constructor-priority");
    let libs = std::fs::read_to_string(source.join("src/libs.ts.txt")).unwrap();
    let app = std::fs::read_to_string(source.join("src/App.vue.txt")).unwrap();
    let root = create_project_case(
        "library-generic-callable-constructor-priority",
        &[
            ("src/libs.ts", libs.as_str()),
            ("src/App.vue", app.as_str()),
        ],
    );
    std::fs::copy(
        pack_root().join("reported/tsconfig.strict.json.txt"),
        root.join("tsconfig.json"),
    )
    .unwrap();
    let actual = snapshot_project_diagnostics(&root)
        .expect("the production checker must return the complete hybrid packet");
    let _ = std::fs::remove_dir_all(root);
    assert_eq!(
        actual,
        vec![(
            String::from("src/App.vue"),
            Some(2322),
            String::from("5:12:error Type 'number' is not assignable to type 'string'."),
        )],
        "a generic call signature must not erase the constructor's string prop",
    );
}
