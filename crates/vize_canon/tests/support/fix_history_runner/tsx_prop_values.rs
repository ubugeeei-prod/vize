//! TSX prop-value display successors; authored packs and diagnostics stay frozen.
//!
//! A required TSX prop's value is checked against its declared type, so a wrong
//! value names that type without the optional `undefined`, and the printed
//! props intersection names the value check. The record lists every message
//! that changed, by pack, case and diagnostic index, with its text before and
//! after. Files, positions, codes and order stay frozen.
use super::super::fix_history_contract::{Case, Diagnostic};
use super::super::fix_history_observation::digest;
use std::path::Path;

const RECORD: &str = "tests/_fixtures/tooling/tsx-prop-values-fix-history/record.json";
const RECORD_SHA256: &str = "bc91d531a6df6ec0c10f2c852b5d6eb129214f1b5f85d53a23afd6352972cb43";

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
    assert_eq!(record["schema"], "vize.tsxPropValuesFixHistory.v1");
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
