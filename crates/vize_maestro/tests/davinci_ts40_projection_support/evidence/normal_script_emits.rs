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
        "239c3a60791a02f8bb1745cba75aa2273761afb0417cfecc8409925b8e7edb31",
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
        "cc6c615255ae03dcca7841999875203b23699b9557e84dad30b096541468a05b",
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

#[test]
fn frozen_successors_match_the_complete_text_inverse_records() {
    let manifest: serde_json::Value = serde_json::from_str(include_str!(
        "../fixtures/normal-script-emits-14651/manifest.json"
    ))
    .unwrap();
    for (case, record) in [
        (
            "options-api-slots",
            include_str!(
                "../fixtures/public-instance-options-api-slots/successor-normal-script-emits-14651/projection-record.txt"
            ),
        ),
        (
            "vue2-native-event",
            include_str!(
                "../fixtures/public-instance-mixed-vue2/successor-normal-script-emits-14651/projection-record.txt"
            ),
        ),
    ] {
        let row = manifest["records"]
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["case"] == case)
            .unwrap();
        assert_eq!(row["after"]["bytes"].as_u64(), Some(record.len() as u64));
        assert_eq!(
            row["after"]["sha256"].as_str(),
            Some(super::super::normalize::sha256(record).as_str())
        );
    }
}
