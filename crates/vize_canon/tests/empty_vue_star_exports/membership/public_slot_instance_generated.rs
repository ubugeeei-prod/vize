//! Exact B.vue.ts successor for closed authored public slots.
use super::support;
use serde_json::{Value, json};
use std::fs;

pub(super) fn apply(manifest: &mut Value, members: &mut [Value]) {
    let bytes = fs::read(
        support::corpus().join("malformed-membership/public-slot-instance-generated-14922.json"),
    )
    .unwrap();
    assert_eq!(
        support::hash(&bytes),
        "581ecaeee99d17d29a4cef8e4b33a476871c52569b360e601924ebf2e076b5e0"
    );
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["version"], 1);
    assert_eq!(
        record["kind"],
        "exact-public-slot-return-generated-successor"
    );
    assert_eq!(record["nativeAcceptanceCredit"], false);
    let entries = record["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 1);
    let entry = entries.first().unwrap();
    assert_eq!(entry["entry"], 75);
    assert_eq!(entry["before"][0], "project/B.vue.ts");
    assert_eq!(entry["after"][0], entry["before"][0]);

    let member = members.get_mut(75).unwrap();
    assert_eq!(*member, entry["before"]);
    let before = entry["beforeWholeUtf8"].as_str().unwrap();
    let after = entry["afterWholeUtf8"].as_str().unwrap();
    for (body, identity) in [(before, &entry["before"]), (after, &entry["after"])] {
        assert_eq!(json!(body.len()), identity[1]);
        assert_eq!(support::hash(body.as_bytes()), identity[2]);
    }
    let old = entry["edit"]["before"].as_str().unwrap();
    let new = entry["edit"]["after"].as_str().unwrap();
    assert_eq!(entry["edit"]["occurrences"], 2);
    assert_eq!(before.matches(old).count(), 2);
    assert_eq!(before.matches(new).count(), 0);
    assert_eq!(before.replace(old, new), after);

    *member = entry["after"].clone();
    manifest["provenance"]["publicSlotInstanceGenerated"] = record;
}
