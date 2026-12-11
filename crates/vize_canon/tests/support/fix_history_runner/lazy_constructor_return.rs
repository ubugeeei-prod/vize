//! Seven exact generated-display successors; authored packs and diagnostics stay frozen.
use super::super::fix_history_contract::{Case, Diagnostic};
use super::super::fix_history_observation::digest;
use std::path::Path;

pub(super) fn expected(
    root: &Path,
    name: &str,
    frozen_pack: &[u8],
    case: &Case,
    previous: Vec<Diagnostic>,
) -> Vec<Diagnostic> {
    if !matches!(
        name,
        "component-template-ref-expose-4489"
            | "exposed-component-instance-1144"
            | "imported-component-ref-expose-4250"
            | "recent-type-regressions-2651"
            | "tsx-sfc-component-props-5962"
            | "component-render-h-props-9855"
    ) {
        return previous;
    }
    let bytes = std::fs::read(
        root.join("tests/_fixtures/tooling/lazy-constructor-return-fix-history/record.json"),
    )
    .unwrap();
    assert_eq!(
        digest(&bytes),
        "d95b2ffd8753088e4de4613c4f4314c91af58c506f0ef9e6df2834941b7974f3"
    );
    let record: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.lazyConstructorReturnFixHistory.v1");
    assert_eq!(record["sourceIssue"], 14325);
    assert_eq!(record["qualificationCredit"], false);
    assert_eq!(record["cases"].as_array().unwrap().len(), 7);
    let Some(row) = record["cases"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["pack"] == name && row["case"] == case.id)
    else {
        return previous;
    };
    let pack = &row["frozenPack"];
    assert_eq!(frozen_pack.len(), pack["bytes"].as_u64().unwrap() as usize);
    assert_eq!(digest(frozen_pack), pack["sha256"].as_str().unwrap());
    assert_eq!(frozen_pack, pack["body"].as_str().unwrap().as_bytes());
    assert_eq!(
        digest(
            super::component_display_source::read_before(
                root,
                "crates/vize_canon/src/virtual_ts/generator/component_constructors.rs",
            )
            .as_bytes()
        ),
        record["sourceProducerSha256"].as_str().unwrap()
    );
    assert_eq!(row["inputs"].as_array().unwrap().len(), case.inputs.len());
    for (input, frozen) in case.inputs.iter().zip(row["inputs"].as_array().unwrap()) {
        let path = format!(
            "tests/_fixtures/differential/typechecker/{name}/{}",
            input.source
        );
        assert_eq!(frozen["path"], path);
        let bytes = std::fs::read(root.join(path)).unwrap();
        assert_eq!(bytes.len(), frozen["bytes"].as_u64().unwrap() as usize);
        assert_eq!(digest(&bytes), frozen["sha256"].as_str().unwrap());
        assert_eq!(bytes, frozen["body"].as_str().unwrap().as_bytes());
    }
    let before: Vec<Diagnostic> =
        serde_json::from_value(row["previousDiagnostics"].clone()).unwrap();
    let after: Vec<Diagnostic> = serde_json::from_value(row["currentDiagnostics"].clone()).unwrap();
    assert_eq!(previous, before);
    let mut reconstructed = before;
    for change in row["changes"].as_array().unwrap() {
        let index = change["index"].as_u64().unwrap() as usize;
        assert_eq!(
            reconstructed[index].message,
            change["before"].as_str().unwrap()
        );
        reconstructed[index].message = change["after"].as_str().unwrap().to_owned();
    }
    assert_eq!(
        after, reconstructed,
        "only the finite generated display changes may differ"
    );
    after
}
