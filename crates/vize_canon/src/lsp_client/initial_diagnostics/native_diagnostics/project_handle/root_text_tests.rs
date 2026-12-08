//! The public RC SDK independently decoded these actual native bytes.
use crate::lsp_client::editor_lsp::snapshot_source::{
    decode_lifetime_project_snapshot_text, decode_snapshot_text,
};
use corsa::api::EncodedPayload;
use serde_json::Value;

const BYTES: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/native-project-lifetime-14549/protocol9-rc.bin"
));
const METADATA: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/native-project-lifetime-14549/protocol9-rc.json"
));

#[test]
fn rc_native_text_requires_its_proven_abi_and_retains_all_root_bounds() {
    let metadata: Value = serde_json::from_str(METADATA).unwrap();
    let name = metadata["fileName"].as_str().unwrap();
    let encoded = EncodedPayload::new(BYTES.to_vec());
    assert_eq!(
        decode_lifetime_project_snapshot_text(&encoded, name).unwrap(),
        metadata["text"].as_str().unwrap()
    );
    assert!(
        decode_snapshot_text(&encoded, name).is_err(),
        "the legacy beta ABI must not accept the RC kind"
    );
    assert!(decode_lifetime_project_snapshot_text(&encoded, "/foreign/source.ts").is_err());
    for (offset, value) in [(3, 7), (20, 4)] {
        let mut bytes = BYTES.to_vec();
        bytes[offset] = value;
        assert!(decode_lifetime_project_snapshot_text(&EncodedPayload::new(bytes), name).is_err());
    }
    let mut bytes = BYTES.to_vec();
    let node_start = u32::from_le_bytes(bytes[40..44].try_into().unwrap()) as usize;
    bytes[node_start + 28..node_start + 32].copy_from_slice(&308_u32.to_le_bytes());
    assert!(decode_lifetime_project_snapshot_text(&EncodedPayload::new(bytes), name).is_err());
    assert!(
        decode_lifetime_project_snapshot_text(&EncodedPayload::new(BYTES[..64].to_vec()), name)
            .is_err()
    );
}
