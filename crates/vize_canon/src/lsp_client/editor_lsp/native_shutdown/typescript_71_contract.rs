//! Initialize result of the official TypeScript 7.1.2 images.
//!
//! Captured on the session that Vize opens. It is the 7.0.2 result with
//! language-qualified code action kinds and the renamed server.

use serde_json::{Value, json};

pub(super) fn initialize() -> Value {
    let mut result = super::known_contract();
    for (path, value) in [
        (
            "/capabilities/codeActionProvider/codeActionKinds",
            json!([
                "quickfix",
                "source.organizeImports.ts",
                "source.removeUnusedImports.ts",
                "source.sortImports.ts",
                "source.fixAll.ts"
            ]),
        ),
        (
            "/serverInfo",
            json!({"name": "typescript", "version": "7.1.2"}),
        ),
    ] {
        if let Some(slot) = result.pointer_mut(path) {
            *slot = value;
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::super::{
        DARWIN_ARM64, LINUX_X64, MAPPER_LINUX_X64, TYPESCRIPT_712_DARWIN_ARM64,
        TYPESCRIPT_712_LINUX_X64, known_contract, known_provider_pair,
    };
    use super::initialize;
    use serde_json::json;

    #[test]
    fn typescript_712_images_admit_only_their_own_initialize_result() {
        let current = initialize();
        assert_eq!(
            (
                &current["serverInfo"],
                &current["capabilities"]["codeActionProvider"]["codeActionKinds"][4],
            ),
            (
                &json!({"name": "typescript", "version": "7.1.2"}),
                &json!("source.fixAll.ts"),
            )
        );
        for digest in [TYPESCRIPT_712_LINUX_X64, TYPESCRIPT_712_DARWIN_ARM64] {
            assert!(known_provider_pair(digest, &current));
            assert!(!known_provider_pair(digest, &known_contract()));
        }
        for digest in [LINUX_X64, DARWIN_ARM64, MAPPER_LINUX_X64] {
            assert!(!known_provider_pair(digest, &current));
        }
    }
}
