//! Target coverage for the original package-exports fix (#3843).
//!
//! The original DOM fixture and its complete result remain unchanged. Reuse
//! exactly its authored files and public compile options for SSR and Vapor;
//! only the requested target changes. These are legacy regression oracles.

use super::super::{Case, Observation, TestResult, observe, relocate, write_project};
use vize_atelier_sfc::BindingType;

const CASE_ID: &str = "c8-wildcard-exports-types-3843";
const FIX: &str = "88fcf50776defe1e33b58a69f4161d57cea5b0b6";

fn authored_case(target: &str) -> TestResult<Case> {
    let cases: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("../fixtures/compile-history/cases.json"))?;
    let mut authored = cases
        .into_iter()
        .find(|case| case.get("id").and_then(serde_json::Value::as_str) == Some(CASE_ID))
        .ok_or("the original DOM fixture must remain registered")?;
    if authored.get("target").and_then(serde_json::Value::as_str) != Some("dom") {
        return Err("the original historical case must remain DOM".into());
    }
    authored
        .as_object_mut()
        .ok_or("authored fixture object")?
        .insert("target".into(), target.into());
    let case: Case = serde_json::from_value(authored)?;
    if case.history != FIX || case.entry != "sfc" || case.options.no_project_config != Some(true) {
        return Err(
            "the original fix, SFC entry and absent-project authority must remain pinned".into(),
        );
    }
    Ok(case)
}

fn assert_type_resolution(target: &str, observation: &Observation) {
    let Observation::Sfc(Ok(result)) = observation else {
        panic!("{target}: the public SFC compilation failed: {observation:#?}");
    };
    assert!(result.errors.is_empty(), "{target}: {:#?}", result.errors);
    assert!(
        result.warnings.is_empty(),
        "{target}: {:#?}",
        result.warnings
    );
    // The declaration in the original fix defines this required string prop;
    // its competing import target exports no type. Do not freeze a failed or
    // declaration-free compilation as a new expected target result.
    assert!(
        result
            .code
            .contains("label: { type: String, required: true }"),
        "{target}: the authored declaration must produce the required string prop"
    );
    assert_eq!(
        result
            .bindings
            .as_ref()
            .and_then(|bindings| bindings.bindings.get("label")),
        Some(&BindingType::Props),
        "{target}: the resolved declaration must bind label as a prop"
    );
    assert!(
        result
            .dependencies
            .iter()
            .any(|dependency| dependency.ends_with("/node_modules/wild/types/button.d.ts")),
        "{target}: the types wildcard must resolve to the authored declaration"
    );
    assert!(
        !result
            .dependencies
            .iter()
            .any(|dependency| dependency.ends_with("/node_modules/wild/dist/button.mjs")),
        "{target}: the runtime import target must not replace the types target"
    );
    let backend = match target {
        "dom" => "createElementBlock as _createElementBlock",
        "ssr" => "ssrRender: ssrRender",
        "vapor" => "render: __vaporRender",
        _ => panic!("unknown historical compiler target: {target}"),
    };
    assert!(
        result.code.contains(backend),
        "{target}: the target must select its own emitter"
    );
}

#[test]
fn complete_wildcard_export_results_for_each_sfc_target() {
    for target in ["dom", "ssr", "vapor"] {
        let case = authored_case(target).expect("strict original authored case");
        let project = write_project(&case).expect("authored project files");
        let root = Some(project.path());
        let first = observe(&case, root).expect("valid fixture authority");
        assert_type_resolution(target, &first);
        let first_bytes = relocate(format!("{case:#?}\n{first:#?}"), root).expect("fixture root");
        let repeat = observe(&case, root).expect("valid repeated fixture authority");
        assert_type_resolution(target, &repeat);
        assert_eq!(
            first_bytes,
            relocate(format!("{case:#?}\n{repeat:#?}"), root).expect("repeated fixture root"),
            "{target}: complete public results must repeat exactly"
        );
        if target == "dom" {
            let original =
                include_str!("../snapshots/compile_history__c8-wildcard-exports-types-3843.snap");
            let (_, packet) = original.split_once("\n---\n").expect("Insta envelope");
            // Remove only the snapshot envelope's final LF. Compiled string
            // bytes are escaped inside the Debug packet and remain exact.
            assert_eq!(first_bytes, packet.strip_suffix('\n').expect("envelope LF"));
        } else {
            insta::with_settings!({
                snapshot_path => "../snapshots",
                prepend_module_to_snapshot => false,
            }, {
                insta::assert_snapshot!(
                    format!("compile_history__wildcard_exports_types_3843_{target}"),
                    first_bytes
                );
            });
        }
    }
}
