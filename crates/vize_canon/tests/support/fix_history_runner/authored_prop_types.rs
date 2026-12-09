//! Checked-props display successors; authored packs and diagnostics stay frozen.
//!
//! A component's whole-props check prints the child's props and Vue's public
//! attrs instead of the generated aliases it used to name. The record lists
//! every message that changed, by pack, case and diagnostic index, with its
//! text before and after. Files, positions, codes and order stay frozen.
use super::super::fix_history_contract::{Case, Diagnostic};
use super::super::fix_history_observation::digest;
use std::path::Path;

const RECORD: &str = "tests/_fixtures/tooling/authored-prop-types-fix-history/record.json";
const RECORD_SHA256: &str = "cf476bae1ad41e249500ebec4026d91d5be57271f3e15badf25baf9d895418c4";

pub(super) fn expected(
    root: &Path,
    name: &str,
    frozen_pack: &[u8],
    case: &Case,
    previous: Vec<Diagnostic>,
) -> Vec<Diagnostic> {
    let bytes = std::fs::read(root.join(RECORD)).unwrap();
    assert_eq!(digest(&bytes), RECORD_SHA256);
    let record: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.authoredPropTypesFixHistory.v1");
    assert_eq!(record["qualificationCredit"], false);
    let Some(row) = record["cases"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["pack"] == name && row["case"] == case.id)
    else {
        return previous;
    };
    assert_eq!(
        digest(frozen_pack),
        row["frozenPackSha256"].as_str().unwrap()
    );
    let mut current = previous;
    for change in row["changes"].as_array().unwrap() {
        let index = usize::try_from(change["index"].as_u64().unwrap()).unwrap();
        assert_eq!(
            current[index].message,
            change["before"].as_str().unwrap(),
            "{name}/{}: only a recorded generated display may change",
            case.id
        );
        change["after"]
            .as_str()
            .unwrap()
            .clone_into(&mut current[index].message);
    }
    current
}
