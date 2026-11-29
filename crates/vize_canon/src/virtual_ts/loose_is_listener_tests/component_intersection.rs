//! Exact observed intersection projection; every original fixture remains raw.
use serde_json::Value;
use sha2::{Digest, Sha256};

fn hash(text: &str) -> std::string::String {
    Sha256::digest(text.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

pub(super) fn assert_projection(current: &str, original: &str) {
    let raw = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/tooling/component-intersection-observed-projections-13689.json"
    ));
    assert_eq!(
        hash(raw),
        "8eb9a0e997b055bcfcc9e70e4f7a102fb412b38d4309ecaa7237d01a18d0d508"
    );
    let record: Value = serde_json::from_str(raw).unwrap();
    assert_eq!(
        record["schema"],
        "vize.componentIntersectionObservedProjection.v1"
    );
    assert_eq!(
        record["sourceHead"],
        "e9278f773f573b462bb81b2bef57cb666b413f12"
    );
    assert_eq!(
        record["credit"],
        serde_json::json!({ "compiled": false, "native": false, "performance": false })
    );
    let entry = record["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["name"] == "loose-targets")
        .unwrap();
    for (text, identity) in [(current, &entry["after"]), (original, &entry["before"])] {
        assert_eq!(text.len() as u64, identity["bytes"].as_u64().unwrap());
        assert_eq!(hash(text), identity["sha256"]);
        assert_eq!(text, identity["wholeUtf8"].as_str().unwrap());
    }
    let mut previous = current.to_owned();
    for edit in entry["edits"].as_array().unwrap() {
        let after = edit["after"].as_str().unwrap();
        assert!(!after.is_empty());
        assert_eq!(
            previous.matches(after).count() as u64,
            edit["count"].as_u64().unwrap()
        );
        previous = previous.replace(after, edit["before"].as_str().unwrap());
    }
    assert_eq!(
        previous, original,
        "the complete original projection must remain identical"
    );
}
