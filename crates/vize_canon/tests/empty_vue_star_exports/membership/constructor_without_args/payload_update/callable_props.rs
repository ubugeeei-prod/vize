//! Authenticate the five callable-props successors before frozen SDK custody.
use super::support;
use serde_json::{Value, json};
use std::fs;

#[cfg(test)]
mod tests;

struct RecordPin {
    directory: &'static str,
    sha256: &'static str,
    schema: &'static str,
    files: usize,
    preambles: usize,
}

const RECORDS: [RecordPin; 5] = [
    RecordPin {
        directory: "vnode-function-props-leaf",
        sha256: "fb6ff83d85292f65dd6fa66aea2e769bae2f34da9de3b0763d2c39b7432db664",
        schema: "vize.vnodeFunctionPropsLeafSource.v1",
        files: 8,
        preambles: 0,
    },
    RecordPin {
        directory: "vnode-explicit-owner",
        sha256: "710cd50e7becdf438eaacbda76a0b7ab9b62433d7e99d160522a52d2df8c5d0a",
        schema: "vize.vnodeExplicitOwnerSource.v1",
        files: 8,
        preambles: 2,
    },
    RecordPin {
        directory: "vnode-explicit-resolver",
        sha256: "f291a8b815dfa68d29b05d59c2d371939bfa29ad2c1a5ba9c931313874365f6d",
        schema: "vize.vnodeExplicitResolverSource.v1",
        files: 9,
        preambles: 2,
    },
    RecordPin {
        directory: "vnode-function-props-context",
        sha256: "a8d4c71de0b7cb0558e6d91c227b1afa5847fe3b32ac65cb25552b1fa8375046",
        schema: "vize.vnodeFunctionPropsContextSource.v1",
        files: 10,
        preambles: 2,
    },
    RecordPin {
        directory: "vnode-function-props",
        sha256: "303c1cf28eca7d551adcf888db8d30734924d1ef4bca3272de9e0bad191aa952",
        schema: "vize.vnodeFunctionPropsSource.v1",
        files: 6,
        preambles: 2,
    },
];

fn records() -> &'static [Value] {
    static RECORD_VALUES: std::sync::OnceLock<Vec<Value>> = std::sync::OnceLock::new();
    RECORD_VALUES.get_or_init(|| {
        RECORDS
            .iter()
            .map(|pin| {
                let bytes = fs::read(
                    support::repository()
                        .join("tests/_fixtures/tooling")
                        .join(pin.directory)
                        .join("source-transition.json"),
                )
                .unwrap();
                assert_eq!(support::hash(&bytes), pin.sha256);
                let record: Value = serde_json::from_slice(&bytes).unwrap();
                assert_eq!(record["schema"], pin.schema);
                assert_eq!(
                    record["credit"],
                    json!({"compiled": false, "native": false, "performance": false})
                );
                assert_eq!(record["files"].as_array().unwrap().len(), pin.files);
                assert_eq!(
                    record["compiledPreambles"].as_array().map_or(0, Vec::len),
                    pin.preambles
                );
                record
            })
            .collect()
    })
}

fn is_after(current: &str, row: &Value) -> bool {
    json!(current.len()) == row["after"]["bytes"]
        && support::hash(current.as_bytes()) == row["after"]["sha256"]
}

fn restore(mut current: String, row: &Value) -> String {
    assert!(is_after(&current, row));
    for hunk in row["hunks"].as_array().unwrap() {
        let before = hunk["before"].as_str().unwrap();
        let after = hunk["after"].as_str().unwrap();
        assert!(!before.is_empty() && !after.is_empty() && before != after);
        assert_eq!(current.matches(after).count(), 1);
        current = current.replacen(after, before, 1);
    }
    assert_eq!(json!(current.len()), row["before"]["bytes"]);
    assert_eq!(support::hash(current.as_bytes()), row["before"]["sha256"]);
    current
}

fn private_leaf_matches(bytes: &[u8]) {
    let leaf = &records()[0]["additions"][0];
    assert_eq!(leaf["path"], "npm/cli/virtual-ts-props.d.ts");
    assert_eq!(leaf["before"], Value::Null);
    assert_eq!(json!(bytes.len()), leaf["after"]["bytes"]);
    assert_eq!(support::hash(bytes), leaf["after"]["sha256"]);
}

fn leaf_before(path: &str, current: String) -> String {
    let record = &records()[0];
    let file = record["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["path"] == path);
    let addition = record["additions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["path"] == path);
    let Some(row) = file.or(addition).filter(|row| is_after(&current, row)) else {
        return current;
    };
    // Different semantic leaves can have byte-identical public forwarders.
    // Require the complete current private module before peeling its layout.
    private_leaf_matches(
        &fs::read(support::repository().join("npm/cli/virtual-ts-props.d.ts")).unwrap(),
    );
    if file.is_some() {
        restore(current, row)
    } else {
        assert_eq!(row["before"], Value::Null);
        String::new() // Empty transport denotes predecessor absence only.
    }
}

fn source_before_layers(path: &str, current: String, count: usize) -> String {
    if count == 0 {
        return current;
    }
    let mut current = leaf_before(path, current);
    for record in &records()[1..count] {
        if let Some(row) = record["files"]
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["path"] == path && is_after(&current, row))
        {
            current = restore(current, row);
        } else if let Some(row) = record["additions"].as_array().and_then(|rows| {
            rows.iter()
                .find(|row| row["path"] == path && is_after(&current, row))
        }) {
            assert_eq!(row["before"], Value::Null);
            current.clear(); // The successor file did not exist in its predecessor.
        }
    }
    current
}

pub(super) fn source_before(path: &str, current: String) -> String {
    source_before_layers(path, current, records().len())
}

fn preamble_before_layers(current: &str, count: usize) -> String {
    let mut current = current.to_owned();
    for record in &records()[..count] {
        let Some(rows) = record["compiledPreambles"].as_array() else {
            continue;
        };
        for row in rows {
            if is_after(&current, row) {
                current = restore(current, row);
            }
        }
    }
    current
}

pub(super) fn preamble_before(current: &str) -> String {
    preamble_before_layers(current, records().len())
}
