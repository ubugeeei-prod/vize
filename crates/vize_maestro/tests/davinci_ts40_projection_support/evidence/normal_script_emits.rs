//! One metadata field, with all old packet authorities retained.
use super::receipt::authenticate_successor_receipt;

pub(super) fn slots(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-options-api-slots/successor-normal-script-emits-14651/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-options-api-slots/successor-normal-script-emits-14651/receipt.json"
        ),
        "6ef77d442806d6b80055431729e72cf2addb8121401466ade7d8b81cf8fd0ec8",
        14651,
        predecessor,
        successor,
    );
    successor
}

pub(super) fn mixed_vue2(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-mixed-vue2/successor-normal-script-emits-14651/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-mixed-vue2/successor-normal-script-emits-14651/receipt.json"
        ),
        "39a82892c3f37de67ec37eab12df1f3bb5c467f619772630f8b8fd5ea9341054",
        14651,
        predecessor,
        successor,
    );
    successor
}

#[test]
fn complete_text_inverses_keep_each_original_whole_image() {
    let bytes = include_str!("../fixtures/normal-script-emits-14651/manifest.json");
    assert_eq!(
        super::super::normalize::sha256(bytes),
        "021ff69eed78ad948a91e2b8dce00314ea5cae844d707d546be59f61c093524b"
    );
    let manifest: serde_json::Value = serde_json::from_str(bytes).unwrap();
    assert_eq!(manifest["nativeAcceptanceCredit"], false);
    let marker = manifest["marker"].as_str().unwrap();
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/davinci_ts40_projection_support/fixtures/normal-script-emits-14651");
    for row in manifest["texts"].as_array().unwrap() {
        let text = std::fs::read_to_string(root.join(row["path"].as_str().unwrap())).unwrap();
        assert_eq!(text.matches(marker).count(), 1);
        assert_eq!(serde_json::json!(text.len()), row["after"]["bytes"]);
        assert_eq!(
            super::super::normalize::sha256(&text).as_str(),
            row["after"]["sha256"].as_str().unwrap()
        );
        let previous = text.replacen(marker, "", 1);
        assert_eq!(serde_json::json!(previous.len()), row["before"]["bytes"]);
        assert_eq!(
            super::super::normalize::sha256(&previous).as_str(),
            row["before"]["sha256"].as_str().unwrap()
        );
    }
}
