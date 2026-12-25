//! Slot return normalization changes two diagnostics without admitting historical packets.
use super::super::fix_history_contract::{Case, Diagnostic};
use super::super::fix_history_observation::digest;
use std::path::Path;

pub(super) fn expected(
    root: &Path,
    name: &str,
    frozen_pack: &[u8],
    case: &Case,
    mut current: Vec<Diagnostic>,
) -> Vec<Diagnostic> {
    if name != "public-instance-contract-alignment-6027" {
        return current;
    }
    let bytes = std::fs::read(
        root.join("tests/_fixtures/tooling/public-slot-instance-6027-diagnostics.json"),
    )
    .unwrap();
    assert_eq!(
        digest(&bytes),
        "dfb8df77fe2d5a16294a378eefcb1240610ee7d7c12ca12845ad3caf911ecec9"
    );
    let record: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["version"], 1);
    assert_eq!(record["qualificationCredit"], false);
    assert_eq!(digest(frozen_pack), record["frozenPackSha256"]);
    if let Some(changes) = record["cases"][&case.id].as_array() {
        for change in changes {
            let index = usize::try_from(change["index"].as_u64().unwrap()).unwrap();
            let before: Diagnostic = serde_json::from_value(change["before"].clone()).unwrap();
            let after: Diagnostic = serde_json::from_value(change["after"].clone()).unwrap();
            let diagnostic = current.get_mut(index).unwrap();
            assert_eq!(diagnostic, &before);
            assert_eq!(
                (&before.file, before.line, before.column, before.severity),
                (&after.file, after.line, after.column, after.severity)
            );
            *diagnostic = after;
        }
    }
    current
}
