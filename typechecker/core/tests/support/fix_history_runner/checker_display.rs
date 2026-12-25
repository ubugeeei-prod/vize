//! Version-specific type elision in the original fix-history vectors.
//! Observed in run 50623173652, job 156205265635. Nothing is removed
//! from actual diagnostics or rewritten in the historical fixtures.
use super::Diagnostic;
use std::{path::Path, process::Command};
use vize_typechecker::batch::CorsaExecutor;

/// The TypeScript validator of the same captures reads this file too.
const RECORD: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/tooling/checker-display-7-1-2.json"
));

fn elisions(pack: &str, case: &str) -> Vec<serde_json::Value> {
    let mut record: serde_json::Value = serde_json::from_str(RECORD).unwrap();
    let name = vize_shared_lib::cstr!("{pack}/{case}");
    record["rows"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|row| {
            let mut cases = row["cases"].as_array().unwrap().iter();
            cases.any(|case| case.as_str() == Some(name.as_str()))
        })
        .map(|row| std::mem::take(row["edits"].as_array_mut().unwrap()))
        .unwrap_or_default()
}

pub(super) fn apply(project: &Path, pack: &str, case: &str, expected: &mut [Diagnostic]) {
    let edits = elisions(pack, case);
    if edits.is_empty() {
        return;
    }
    let executor = CorsaExecutor::new(project).expect("same project checker as the batch");
    let version = Command::new(executor.corsa_path())
        .arg("--version")
        .output()
        .expect("read native checker version");
    assert!(
        version.status.success() && version.stderr.is_empty(),
        "{version:?}"
    );
    let compact = std::str::from_utf8(&version.stdout).unwrap().trim() == "Version 7.1.2";
    for edit in &edits {
        let before = edit["before"].as_str().unwrap();
        let after = edit["after"].as_str().unwrap();
        let count = usize::try_from(edit["count"].as_u64().unwrap()).unwrap();
        let mut found = 0;
        for row in &mut *expected {
            found += row.message.matches(before).count();
            if compact {
                row.message = row.message.replace(before, after);
            }
        }
        assert_eq!(
            found, count,
            "{pack}/{case} original occurrences of {before}"
        );
    }
}
