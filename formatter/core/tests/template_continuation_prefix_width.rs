//! Whole syntax-only continuation outputs retain authored text boundaries.
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{error::Error, fs, path::Path};
use vize_formatter::{FormatOptions, format_sfc};
use vize_shared_lib::String;

#[derive(Deserialize)]
struct Corpus {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    id: String,
    input: String,
    output: String,
    input_sha256: String,
    output_sha256: String,
    options: FormatOptions,
}

fn sha256(bytes: &[u8]) -> vize_shared_lib::String {
    let mut hex = vize_shared_lib::String::with_capacity(64);
    for byte in Sha256::digest(bytes) {
        hex.push_str(vize_shared_lib::cstr!("{byte:02x}").as_str());
    }
    hex
}

#[test]
fn complete_original_and_prefix_controls_keep_three_fixed_points() -> Result<(), Box<dyn Error>> {
    let corpus: Corpus = serde_json::from_str(include_str!(
        "../../../tests/_fixtures/differential/formatter-regressions/continuation-prefix-width-7876/corpus.json"
    ))?;
    let ids: Vec<_> = corpus.cases.iter().map(|case| case.id.as_str()).collect();
    assert_eq!(ids.len(), 14);
    assert_eq!(
        ids.as_slice(),
        &[
            "original-example",
            "original-paragraph",
            "exact-40",
            "over-41",
            "unicode-display-41",
            "tabs-four-columns",
            "authored-crlf-auto",
            "bracket-same-line",
            "suppression-lock",
            "one-line-p-no-leading-gap",
            "continued-self-closing-img",
            // Append-only directive framing cases; keep the original eleven above.
            "dynamic-bind-brackets-arrow-value-lf",
            "dynamic-event-brackets-modifier-lf",
            "dynamic-template-key-assignment-crlf",
        ]
    );
    let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join(
        "../../tests/_fixtures/differential/formatter-regressions/continuation-prefix-width-7876",
    );
    for case in corpus.cases {
        let input = fs::read(directory.join(case.input.as_str()))?;
        let archived_expected = fs::read(directory.join(case.output.as_str()))?;
        assert_eq!(sha256(&input).as_str(), case.input_sha256.as_str());
        assert_eq!(
            sha256(&archived_expected).as_str(),
            case.output_sha256.as_str()
        );
        let expected = if case.id == "exact-40" {
            let current = fs::read(directory.join("exact-40.hugged-inline-current.expected"))?;
            assert_eq!(
                sha256(&current).as_str(),
                "4fc1cad052f79800c50d2b06f0726239d4a5b7be8a09f1c514c4534fdd69fc7f"
            );
            current
        } else {
            archived_expected
        };
        let mut previous = String::from(core::str::from_utf8(&input)?);
        for pass in 1..=3 {
            let result = format_sfc(&previous, &case.options)?;
            assert_eq!(
                result.changed,
                previous.as_bytes() != expected,
                "{} pass {pass}",
                case.id
            );
            assert_eq!(
                result.code.as_bytes(),
                expected,
                "{} pass {pass} whole bytes",
                case.id
            );
            previous = result.code;
        }
    }
    Ok(())
}
