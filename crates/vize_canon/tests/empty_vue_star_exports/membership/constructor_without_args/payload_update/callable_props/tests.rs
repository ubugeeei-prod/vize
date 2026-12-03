use super::*;

#[test]
fn current_whole_sdk_and_both_compiled_constants_recover_the_frozen_boundary() {
    use davinci_test_support::golden_capture::capture_golden;
    use vize_canon::virtual_ts::{SHARED_PREAMBLE_DTS, SHARED_PREAMBLE_STRICT_DTS};

    // Retain actual compiled bytes before any source-composition assertion.
    capture_golden("SHARED_PREAMBLE_DTS", SHARED_PREAMBLE_DTS);
    capture_golden("SHARED_PREAMBLE_STRICT_DTS", SHARED_PREAMBLE_STRICT_DTS);
    let original = &records()[4];
    for row in original["files"].as_array().unwrap() {
        let path = row["path"].as_str().unwrap();
        let current = fs::read_to_string(support::repository().join(path)).unwrap();
        let before =
            fs::read_to_string(support::repository().join(row["beforeImage"].as_str().unwrap()))
                .unwrap();
        assert_eq!(source_before(path, current), before, "{path}");
    }
    for (name, current, row) in [
        (
            "SHARED_PREAMBLE_DTS",
            SHARED_PREAMBLE_DTS,
            &original["compiledPreambles"][0],
        ),
        (
            "SHARED_PREAMBLE_STRICT_DTS",
            SHARED_PREAMBLE_STRICT_DTS,
            &original["compiledPreambles"][1],
        ),
    ] {
        let before =
            fs::read_to_string(support::repository().join(row["beforeImage"].as_str().unwrap()))
                .unwrap();
        assert_eq!(preamble_before(current), before, "{name}");
    }
}

#[test]
fn every_recorded_hunk_requires_its_complete_image_and_exact_predecessor() {
    for (index, record) in records().iter().enumerate() {
        for row in record["files"]
            .as_array()
            .unwrap()
            .iter()
            .chain(record["compiledPreambles"].as_array().into_iter().flatten())
        {
            let before = fs::read_to_string(
                support::repository().join(row["beforeImage"].as_str().unwrap()),
            )
            .unwrap();
            assert_eq!(json!(before.len()), row["before"]["bytes"]);
            assert_eq!(support::hash(before.as_bytes()), row["before"]["sha256"]);
            let path = row["path"].as_str().unwrap();
            let current = match path {
                "vize_canon::virtual_ts::SHARED_PREAMBLE_DTS" => {
                    preamble_before_layers(vize_canon::virtual_ts::SHARED_PREAMBLE_DTS, index)
                }
                "vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS" => preamble_before_layers(
                    vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS,
                    index,
                ),
                _ => source_before_layers(
                    path,
                    fs::read_to_string(support::repository().join(path)).unwrap(),
                    index,
                ),
            };
            assert!(is_after(&current, row));
            assert_eq!(restore(current.clone(), row), before);
            let after = row["hunks"][0]["after"].as_str().unwrap();
            for changed in [
                format!("{current}\n"),
                format!("{current}{current}"),
                current.replacen(after, "", 1),
            ] {
                assert!(!is_after(&changed, row));
                assert!(std::panic::catch_unwind(|| restore(changed, row)).is_err());
            }
        }
    }
}

#[test]
fn identical_public_forwarders_cannot_authenticate_a_stale_private_leaf() {
    let actual = fs::read(support::repository().join("npm/cli/virtual-ts-props.d.ts")).unwrap();
    private_leaf_matches(&actual);
    let actual = String::from_utf8(actual).unwrap();
    assert!(actual.contains("__vizeResolveProps?: unknown"));
    for changed in [
        actual.replacen("__vizeResolveProps?: unknown", "other?: unknown", 1),
        format!("{actual}\n"),
        String::new(),
    ] {
        assert!(std::panic::catch_unwind(|| private_leaf_matches(changed.as_bytes())).is_err());
    }
}
