//! The library files of TypeScript 7.1.2; the original 7.0.2 roster stays frozen.
use super::support;
use serde_json::Value;
use std::fs;

pub(super) fn apply(manifest: &mut Value, members: &mut [Value], native_version: &str) {
    match native_version {
        "7.0.2" => return,
        "7.1.2" => {}
        other => panic!("unqualified native version: {other}"),
    }
    let bytes =
        fs::read(support::corpus().join("malformed-membership/native-library-7-1-2.json")).unwrap();
    assert_eq!(
        support::hash(&bytes),
        "2cf5c1ca533eb58612980b38e2df65646f1e82944a4b90154b37d3c15d7f8877"
    );
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["version"], 1);
    assert_eq!(record["kind"], "exact-native-library-successor");
    let entries = record["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 61);
    for update in entries {
        let index = usize::try_from(update["entry"].as_u64().unwrap()).unwrap();
        let member = members.get_mut(index).unwrap();
        assert_eq!(*member, update["before"]);
        assert_eq!(update["before"][0], update["after"][0]);
        *member = update["after"].clone();
    }
    manifest["provenance"]["nativeLibrary712"] = record;
}
