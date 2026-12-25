//! Native protocol-7 capture plus an independently authored Unicode envelope.

use super::super::{SourceTextRefusal, source_text};
use serde_json::Value;
use sha2::{Digest, Sha256};

const CAPTURE: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/snapshot-source-text/protocol7-qualified.bin"
));
const SOURCE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/snapshot-source-text/protocol7-qualified.source.txt"
));
const UNICODE: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/snapshot-source-text/protocol7-unicode.bin"
));
const NAME: &str = "/workspace/Ünicode #.ts";
const TEXT: &str = "/*🧭é日本語*/\r\nexport const x = 1;\u{2028}export const y = 2;\u{2029}";

fn word(bytes: &[u8], offset: usize) -> usize {
    u32::from_le_bytes(bytes.get(offset..offset + 4).unwrap().try_into().unwrap()) as usize
}

fn mutate(offset: usize, value: u32) -> Vec<u8> {
    let mut bytes = UNICODE.to_vec();
    bytes
        .get_mut(offset..offset + 4)
        .unwrap()
        .copy_from_slice(&value.to_le_bytes());
    bytes
}

fn hash(bytes: &[u8]) -> vize_shared_lib::String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| vize_shared_lib::cstr!("{byte:02x}"))
        .collect()
}

#[test]
fn qualified_native_source_matches_the_independent_lsp_request_bytes() {
    let fixture: Value = serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/snapshot-source-text/protocol7-qualified.json"
    )))
    .unwrap();
    let name = fixture["file"].as_str().unwrap();
    assert_eq!(hash(CAPTURE).as_str(), fixture["binarySha256"]);
    assert_eq!(hash(SOURCE.as_bytes()).as_str(), fixture["sourceSha256"]);
    assert_eq!(source_text(CAPTURE, name), Ok((SOURCE, name, name)));
    assert_eq!(word(CAPTURE, 0), 7 << 24);
    assert_eq!(word(CAPTURE, 24), 44);
    assert_eq!(word(CAPTURE, word(CAPTURE, 40) + 28), 307);
}

#[test]
fn complete_unicode_crlf_and_ecma_line_breaks_do_not_use_original_text() {
    let fixture: Value = serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/snapshot-source-text/protocol7-unicode.json"
    )))
    .unwrap();
    assert_eq!(fixture["text"], TEXT);
    assert_eq!(hash(UNICODE).as_str(), fixture["sha256"]);
    assert_ne!(TEXT.len(), TEXT.encode_utf16().count());
    // originalText occupies pair 2, so fileName/path are 4/6 rather than 2/4.
    // Content Mapper source metadata must never replace the owned virtual text.
    assert_eq!(source_text(UNICODE, NAME), Ok((TEXT, NAME, NAME)));
    assert_eq!(
        source_text(&mutate(4, u32::MAX), NAME),
        Ok((TEXT, NAME, NAME))
    );
}

#[test]
fn unsupported_versions_reserved_bits_and_truncated_sections_refuse() {
    for version in [0, 7, 6 << 24, 8 << 24, 11 << 24, 7 << 24 | 1] {
        assert_eq!(
            source_text(&mutate(0, version), NAME),
            Err(SourceTextRefusal::Version)
        );
    }
    // Retagging the old 44-byte header cannot supply protocol 10 sections.
    assert_eq!(
        source_text(&mutate(0, 10 << 24), NAME),
        Err(SourceTextRefusal::Sections)
    );
    for end in 0..44 {
        assert_eq!(
            source_text(UNICODE.get(..end).unwrap(), NAME),
            Err(SourceTextRefusal::Header)
        );
    }
    for end in [word(UNICODE, 40), word(UNICODE, 40) + 28, UNICODE.len() - 1] {
        assert!(source_text(UNICODE.get(..end).unwrap(), NAME).is_err());
    }
    for offset in [24, 28, 32, 36, 40] {
        assert!(source_text(&mutate(offset, u32::MAX), NAME).is_err());
    }
    assert_eq!(
        source_text(&mutate(20, 4), NAME),
        Err(SourceTextRefusal::Header)
    );
    let mut longer = UNICODE.to_vec();
    longer.push(0);
    assert!(source_text(&longer, NAME).is_err());
}

#[test]
fn sentinel_root_utf16_span_and_all_extended_references_are_bounded() {
    let nodes = word(UNICODE, 40);
    let root = nodes + 28;
    let extended = word(UNICODE, 32);
    for (offset, value) in [
        (nodes, 1),
        (root, 308),
        (root + 4, 1),
        (root + 8, TEXT.len() as u32),
        (root + 12, 1),
        (root + 16, 1),
        (root + 20, 0x8000_0004),
        (extended + 44, 2),
    ] {
        assert!(source_text(&mutate(offset, value), NAME).is_err());
    }
    for field in [20, 24, 28, 32, 36, 40, 52, 56, 72] {
        assert_eq!(
            source_text(&mutate(extended + field, 0), NAME),
            Err(SourceTextRefusal::Root)
        );
    }
    for field in [0, 4, 8, 48, 60, 64, 68] {
        for value in [1, u32::MAX - 1] {
            assert_eq!(
                source_text(&mutate(extended + field, value), NAME),
                Err(SourceTextRefusal::Strings)
            );
        }
    }
}

#[test]
fn source_identity_utf8_and_each_string_pair_are_validated_without_repair() {
    assert_eq!(
        source_text(UNICODE, "/foreign/Ünicode #.ts"),
        Err(SourceTextRefusal::SourceIdentity)
    );
    let table = word(UNICODE, 24);
    let strings = word(UNICODE, 28);
    let mut invalid = UNICODE.to_vec();
    invalid[strings] = 0xff;
    assert_eq!(source_text(&invalid, NAME), Err(SourceTextRefusal::Utf8));
    for offset in (table..strings).step_by(8) {
        assert!(source_text(&mutate(offset, u32::MAX), NAME).is_err());
        assert!(source_text(&mutate(offset + 4, u32::MAX), NAME).is_err());
    }
    let path_start = strings + word(UNICODE, table + 6 * 4);
    let mut canonical = UNICODE.to_vec();
    canonical[path_start..path_start + NAME.len()]
        .copy_from_slice("/workspace/ünicode #.ts".as_bytes());
    assert_eq!(
        source_text(&canonical, NAME),
        Ok((TEXT, NAME, "/workspace/ünicode #.ts"))
    );
    canonical[path_start + 1] = b'x';
    assert_eq!(
        source_text(&canonical, NAME),
        Err(SourceTextRefusal::SourceIdentity)
    );
}
