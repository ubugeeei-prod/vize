//! Restore the complete frozen constructor before the declaration-only export.

use super::support;
use serde_json::{Value, json};
use std::fs;

const SOURCE: &str = "crates/vize_canon/src/virtual_ts/generator/component_constructors.rs";
const BEFORE: &str = "16a03c4ef2936ea7d6454630fa1389323b86fa1813307cc8db3170c99bae79f4";
const AFTER: &str = "f9c47594188ccf5ecd8c18e4f7c2e925ee02bc16bd4e92b2a7f6a61fcd043a4b";
const ADDITIONS: [&str; 2] = [
    "    /// Declarations will be emitted from this program.\n    pub(super) declaration_names: bool,\n",
    r#"        // Declaration consumers can name the signature instead of recursively
        // serializing its conditional return through every registered child.
        if aliases.declaration_names
            && aliases.hoist_shared_preamble
            && aliases.has_authored_default
            && !aliases.named_component_export
        {
            ts.push_str("export ");
        }
"#,
];

pub(super) fn source_before(path: &str, current: String) -> String {
    let current = before_lazy_public_return(path, current);
    let current = before_public_props(path, current);
    let current = before_lazy_return(path, current);
    let current = super::named_component::source_before(path, current);
    if path != SOURCE || support::hash(current.as_bytes()) != AFTER {
        return current;
    }
    let mut previous = current;
    for addition in ADDITIONS {
        assert_eq!(previous.matches(addition).count(), 1);
        previous = previous.replacen(addition, "", 1);
    }
    let frozen = fs::read_to_string(
        support::repository().join(format!("tests/_fixtures/byte-custody/{SOURCE}")),
    )
    .unwrap();
    assert_eq!(previous.len(), 12_480);
    assert_eq!(support::hash(previous.as_bytes()), BEFORE);
    assert_eq!(previous, frozen);
    previous
}

fn before_lazy_public_return(path: &str, current: String) -> String {
    if path != SOURCE {
        return current;
    }
    let root = support::repository();
    let mut current = super::component_display_source::before(&root, path, current);
    let raw =
        fs::read(root.join("tests/_fixtures/tooling/lazy-constructor-return-public-props.json"))
            .unwrap();
    assert_eq!(
        support::hash(&raw),
        "0566cacffe4965f3615f0fb92a1ca0581c3f52e4c7d24ee09e4f8737d7750d7d"
    );
    let record: Value = serde_json::from_slice(&raw).unwrap();
    assert_eq!(record["source"], SOURCE);
    if support::hash(current.as_bytes()) != record["after"]["sha256"] {
        return current;
    }
    assert_eq!(json!(current.len()), record["after"]["bytes"]);
    for hunk in record["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        assert_eq!(current.matches(after).count(), 1);
        current = current.replacen(after, hunk["before"].as_str().unwrap(), 1);
    }
    let frozen = fs::read_to_string(root.join(record["frozen"].as_str().unwrap())).unwrap();
    assert_eq!(current, frozen);
    assert_eq!(json!(current.len()), record["before"]["bytes"]);
    assert_eq!(
        support::hash(current.as_bytes()),
        record["before"]["sha256"]
    );
    current
}

fn before_lazy_return(path: &str, mut current: String) -> String {
    if path != SOURCE {
        return current;
    }
    let root = support::repository();
    let raw = fs::read(root.join("tests/_fixtures/tooling/lazy-constructor-return.json")).unwrap();
    assert_eq!(
        support::hash(&raw),
        "a0a6eb09cbb5baa763e7f46d8e2ae4fd7f5a71a31d5a1c14b94e0f3f6f6fbe29"
    );
    let record: Value = serde_json::from_slice(&raw).unwrap();
    assert_eq!(record["source"], SOURCE);
    if support::hash(current.as_bytes()) != record["after"]["sha256"] {
        return current;
    }
    assert_eq!(json!(current.len()), record["after"]["bytes"]);
    for hunk in record["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        assert_eq!(current.matches(after).count(), 1);
        current = current.replacen(after, hunk["before"].as_str().unwrap(), 1);
    }
    let frozen = fs::read_to_string(root.join(record["frozen"].as_str().unwrap())).unwrap();
    assert_eq!(current, frozen);
    assert_eq!(json!(current.len()), record["before"]["bytes"]);
    assert_eq!(
        support::hash(current.as_bytes()),
        record["before"]["sha256"]
    );
    current
}

fn before_public_props(path: &str, mut current: String) -> String {
    if path != SOURCE {
        return current;
    }
    let root = support::repository();
    let raw = fs::read(root.join("tests/_fixtures/tooling/public-instance-props.json")).unwrap();
    assert_eq!(
        support::hash(&raw),
        "d6055ff67dc8ce14c6e50877395e6c890c0f404276f882f7af416706525ebd4b"
    );
    let record: Value = serde_json::from_slice(&raw).unwrap();
    assert_eq!(record["source"], SOURCE);
    if support::hash(current.as_bytes()) != record["after"]["sha256"] {
        return current;
    }
    assert_eq!(json!(current.len()), record["after"]["bytes"]);
    for hunk in record["hunks"].as_array().unwrap() {
        let after = hunk["after"].as_str().unwrap();
        assert_eq!(current.matches(after).count(), 1);
        current = current.replacen(after, hunk["before"].as_str().unwrap(), 1);
    }
    let frozen = fs::read_to_string(root.join(record["frozen"].as_str().unwrap())).unwrap();
    assert_eq!(current, frozen);
    assert_eq!(json!(current.len()), record["before"]["bytes"]);
    assert_eq!(
        support::hash(current.as_bytes()),
        record["before"]["sha256"]
    );
    current
}

#[test]
fn constructor_export_preserves_the_complete_frozen_predecessor() {
    let current = fs::read_to_string(support::repository().join(SOURCE)).unwrap();
    let previous = source_before(SOURCE, current.clone());
    assert_eq!(support::hash(previous.as_bytes()), BEFORE);
    assert_eq!(source_before(SOURCE, previous.clone()), previous);
    let changed = current.replace(
        "type $ComponentConstructor = new",
        "type $ComponentConstructor = abstract new",
    );
    assert_eq!(source_before(SOURCE, changed.clone()), changed);
}
