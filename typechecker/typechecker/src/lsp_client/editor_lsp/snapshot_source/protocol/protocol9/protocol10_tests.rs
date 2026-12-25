//! Actual TypeScript 7.1.2 protocol 10 packet and malformed controls.
//! Kept apart from `tests.rs`, whose bytes the historical protocol 9 ABI pins.
use super::super::{lifetime_project_source_text, source_text};

#[test]
fn protocol10_retains_the_second_module_indicator_and_shifted_fields() {
    // Linux @typescript/typescript-linux-x64 7.1.2, Actions run 50584527361,
    // native-canon snapshots, typescript-7.1.2/source.ts.refused.bin.
    let bytes = include_bytes!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/snapshot-source-text/protocol10-712.bin"
    ));
    let name = "/tmp/.tmpH2syh5/source.ts";
    let text = "export const original: number = 1;\n";
    assert_eq!(source_text(bytes, name), Ok((text, name, name)));
    assert_eq!(
        lifetime_project_source_text(bytes, name),
        Ok((text, name, name))
    );
    assert!(source_text(bytes, "/wrong.ts").is_err());
    let read = |offset| u32::from_le_bytes(bytes[offset..offset + 4].try_into().unwrap()) as usize;
    let extended = read(32);
    let root = read(40) + 28;
    for (offset, value) in [
        (0, 11_u32 << 24),
        (root, 308),
        (root + 8, 1),
        (36, extended as u32 + 76),
        (extended + 48, 13),
        (extended + 52, 1),
        (extended + 56, 0),
        (extended + 60, 0),
        (extended + 64, 1),
        (extended + 68, 1),
        (extended + 72, 1),
        (extended + 76, 0),
    ] {
        let mut damaged = bytes.to_vec();
        damaged[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
        assert!(source_text(&damaged, name).is_err(), "offset {offset}");
    }
}
