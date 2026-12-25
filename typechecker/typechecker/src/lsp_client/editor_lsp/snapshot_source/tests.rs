//! Independently authored protocol envelope and full malformed/identity controls.

use super::{SourceTextRefusal, protocol::source_text, source_members};
use serde_json::Value;
use sha2::{Digest, Sha256};
use vize_shared_lib::String;

const PAYLOAD: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/snapshot-source-text/protocol5-text.bin"
));
const NAME: &str = "/workspace/a #.ts";

#[test]
fn independently_authored_unicode_crlf_text_and_identities_are_byte_exact() {
    let fixture: Value = serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/snapshot-source-text/protocol5-text.json"
    )))
    .unwrap();
    assert_eq!(hash(PAYLOAD).as_str(), fixture["sha256"].as_str().unwrap());
    assert_eq!(
        source_text(PAYLOAD, NAME),
        Ok((
            fixture["text"].as_str().unwrap(),
            fixture["fileName"].as_str().unwrap(),
            fixture["path"].as_str().unwrap()
        ))
    );
}

#[test]
fn unsupported_metadata_and_parse_options_refuse_the_whole_view() {
    for (offset, value, refusal) in [
        (0, 4 << 24, SourceTextRefusal::Version),
        (0, 5, SourceTextRefusal::Version),
        (0, (5 << 24) | 1, SourceTextRefusal::Version),
        (20, 4, SourceTextRefusal::Header),
    ] {
        assert_refused(offset, value, refusal);
    }
    for end in 0..44 {
        assert_eq!(
            source_text(&PAYLOAD[..end], NAME),
            Err(SourceTextRefusal::Header)
        );
    }
}

#[test]
fn sections_cannot_escape_overlap_or_truncate_the_selected_root() {
    for offset in [24, 28, 32, 36, 40] {
        assert_refused(offset, u32::MAX, SourceTextRefusal::Sections);
    }
    assert_refused(24, 40, SourceTextRefusal::Sections);
    assert_refused(28, 69, SourceTextRefusal::Sections);
    assert_refused(36, word(32) + 47, SourceTextRefusal::Sections);
    let nodes = word(40) as usize;
    assert_eq!(
        source_text(&PAYLOAD[..nodes], NAME),
        Err(SourceTextRefusal::Sections)
    );
    assert_eq!(
        source_text(&PAYLOAD[..PAYLOAD.len() - 1], NAME),
        Err(SourceTextRefusal::Sections)
    );
    let mut extended = PAYLOAD.to_vec();
    extended.push(0);
    assert_eq!(
        source_text(&extended, NAME),
        Err(SourceTextRefusal::Sections)
    );
}

#[test]
fn source_root_kind_sentinel_span_and_extended_references_are_checked() {
    let nodes = word(40) as usize;
    let root = nodes + 28;
    let extended = word(32) as usize;
    for (offset, value) in [
        (nodes, 1),
        (root, 1),
        (root + 4, 1),
        (root + 8, 1),
        (root + 12, 1),
        (root + 16, 1),
        (root + 20, 0x40000000),
        (root + 20, 0x81000000),
        (root + 20, 0x80000004),
        (extended + 44, 2),
    ] {
        assert_refused(offset, value, SourceTextRefusal::Root);
    }
    for field in (20..=40).step_by(4) {
        assert_refused(extended + field, 0, SourceTextRefusal::Root);
    }
}

#[test]
fn every_string_pair_is_bounded_and_selected_indices_are_even() {
    let extended = word(32) as usize;
    for field in [0, 4, 8] {
        assert_refused(extended + field, 1, SourceTextRefusal::Strings);
        assert_refused(extended + field, u32::MAX - 1, SourceTextRefusal::Strings);
    }
    for pair in [44, 52, 60] {
        assert_refused(pair, u32::MAX, SourceTextRefusal::Strings);
        assert_refused(pair + 4, u32::MAX, SourceTextRefusal::Strings);
    }
}

#[test]
fn selected_utf8_is_strict_and_foreign_root_names_do_not_acquire_ownership() {
    let mut bytes = PAYLOAD.to_vec();
    let strings = word(28) as usize;
    bytes[strings] = 0xff;
    assert_eq!(source_text(&bytes, NAME), Err(SourceTextRefusal::Utf8));
    assert_eq!(
        source_text(PAYLOAD, "/foreign/a #.ts"),
        Err(SourceTextRefusal::SourceIdentity)
    );
    let file_name = strings + word(52) as usize;
    bytes = PAYLOAD.to_vec();
    bytes[file_name + 1] = b'X';
    assert_eq!(
        source_text(&bytes, NAME),
        Err(SourceTextRefusal::SourceIdentity)
    );
    let path = strings + word(60) as usize;
    bytes = PAYLOAD.to_vec();
    bytes[path + 1] = b'X';
    assert_eq!(
        source_text(&bytes, NAME),
        Err(SourceTextRefusal::SourceIdentity)
    );
}

#[test]
fn exact_native_uri_membership_refuses_dot_slash_percent_and_foreign_aliases() {
    let (name, prefix) = if cfg!(windows) {
        ("C:/workspace/a #.ts", "file://C:/")
    } else {
        (NAME, "file:///")
    };
    let sources = source_members(&[String::from(name)]).unwrap();
    assert_eq!(
        sources.get(vize_shared_lib::cstr!("{prefix}workspace/a%20%23.ts").as_str()),
        Some(&String::from(name))
    );
    for path in [
        "workspace/./a%20%23.ts",
        "workspace//a%20%23.ts",
        "workspace/%61%20%23.ts",
        "foreign/a%20%23.ts",
    ] {
        assert_eq!(
            sources.get(vize_shared_lib::cstr!("{prefix}{path}").as_str()),
            None
        );
    }
    assert_eq!(
        source_members(&[String::from(name), String::from(name)]),
        None
    );
    assert_eq!(source_members(&[String::from("relative.ts")]), None);
    assert_eq!(source_members(&[String::from("/workspace/a\0.ts")]), None);
}

fn hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| vize_shared_lib::cstr!("{byte:02x}"))
        .collect()
}

fn word(offset: usize) -> u32 {
    u32::from_le_bytes(PAYLOAD[offset..offset + 4].try_into().unwrap())
}

fn assert_refused(offset: usize, value: u32, expected: SourceTextRefusal) {
    let mut bytes = PAYLOAD.to_vec();
    bytes[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
    assert_eq!(
        source_text(&bytes, NAME),
        Err(expected),
        "offset {offset}, value {value}"
    );
}

#[cfg(unix)]
mod native;

// Test-only ABI comparator; never adds a production diagnostic fallback.
mod diagnostic_response;
pub(in crate::lsp_client) mod native_diagnostics;

fn trace_kind(params: &serde_json::Value, method: &str, response: &serde_json::Value) {
    if crate::corsa_bridge::preparation_trace::enabled() {
        tracing::info!(target: "vize_editor_preparation", phase="initial_compiler_kind",
            request=%params, method, response=%response);
    }
}
fn trace_source(params: &serde_json::Value, name: &str, text: &str) {
    if crate::corsa_bridge::preparation_trace::enabled() {
        tracing::info!(target: "vize_editor_preparation", phase="initial_compiler_source", request=%params, name, text);
    }
}

#[cfg(unix)]
mod native_beta;

#[test]
#[cfg(unix)]
fn completion_comparison_retains_metadata_nested_fields_and_duplicate_counts() {
    use native_beta::completion_multiset;
    use serde_json::json;
    let original = json!({"isIncomplete":false,"items":[{"label":"a","sortText":"1","data":{"version":1}},{"label":"b"}]});
    let reordered = json!({"isIncomplete":false,"items":[{"label":"b"},{"label":"a","sortText":"1","data":{"version":1}}]});
    assert_eq!(
        completion_multiset(&original),
        completion_multiset(&reordered)
    );
    for changed in [
        json!({"isIncomplete":false,"items":[{"label":"a","sortText":"2","data":{"version":1}},{"label":"b"}]}),
        json!({"isIncomplete":true,"items":original["items"]}),
        json!({"isIncomplete":false,"items":[{"label":"a","sortText":"1","data":{"version":2}},{"label":"b"}]}),
        json!({"isIncomplete":false,"items":[{"label":"a","sortText":"1","data":{"version":1}},{"label":"b"},{"label":"b"}]}),
    ] {
        assert_ne!(
            completion_multiset(&original),
            completion_multiset(&changed)
        );
    }
}
