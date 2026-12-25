//! Exact #7832 inputs with explicit, independent reference-path variants.
// Clippy's relative tests/ input heuristic can suppress these lints, so these
// existing fixture permissions cannot require a diagnostic.
#![allow(clippy::unwrap_used, reason = "fixture assertions panic")]
#![allow(
    clippy::indexing_slicing,
    reason = "test support fails on malformed authored fixture fields"
)]

use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

pub fn digest(bytes: &[u8]) -> vize_shared_lib::String {
    let mut hex = vize_shared_lib::String::with_capacity(64);
    for byte in Sha256::digest(bytes) {
        hex.push(char::from(b"0123456789abcdef"[usize::from(byte >> 4)]));
        hex.push(char::from(b"0123456789abcdef"[usize::from(byte & 15)]));
    }
    hex
}

pub const CASES: &[(&str, bool, bool, bool, bool)] = &[
    ("original", false, false, false, false),
    ("leading-dot", true, false, false, false),
    ("nested", false, true, false, false),
    ("nested-leading-dot", true, true, false, false),
    ("aliased-side-effect", false, false, true, false),
    ("nested-aliased-side-effect", false, true, true, false),
    ("skip-lib-check", false, false, false, true),
];

pub const SOURCE: &str =
    include_str!("../../fixtures/typechecker/reference-path-module/src/a.ts.txt");

pub fn prepare(
    root: &Path,
    &(name, leading_dot, nested, alias, skip_lib_check): &(&str, bool, bool, bool, bool),
    invalid: bool,
) -> Vec<PathBuf> {
    let environment = if nested { ".nuxt/env.d.ts" } else { "env.d.ts" };
    let builder = if nested {
        ".nuxt/types/builder-env.d.ts"
    } else {
        "types/builder-env.d.ts"
    };
    let mut reference = vize_shared_lib::String::from(include_str!(
        "../../fixtures/typechecker/reference-path-module/env.d.ts.txt"
    ));
    if leading_dot {
        reference = reference.replace("path=\"types/", "path=\"./types/").into();
    }
    let side_effect = if alias {
        "import \"my-client\";\n"
    } else if nested {
        "import \"../../vendor/client/index\";\n"
    } else {
        include_str!("../../fixtures/typechecker/reference-path-module/types/builder-env.d.ts.txt")
    };
    let original_config =
        include_str!("../../fixtures/typechecker/reference-path-module/tsconfig.json.txt");
    let mut config: serde_json::Value = serde_json::from_str(original_config).unwrap();
    config["include"][0] = environment.into();
    if alias {
        config["compilerOptions"]["paths"] =
            serde_json::json!({"my-client":["./vendor/client/index"]});
    }
    if skip_lib_check {
        config["compilerOptions"]["skipLibCheck"] = true.into();
    }
    let config = if name == "original" {
        original_config.as_bytes().to_vec()
    } else {
        serde_json::to_vec(&config).unwrap()
    };
    let source = if invalid {
        SOURCE.replace("text: string", "text: number").into()
    } else {
        vize_shared_lib::String::from(SOURCE)
    };
    let files = [
        ("tsconfig.json", config.as_slice()),
        (environment, reference.as_bytes()),
        (builder, side_effect.as_bytes()),
        (
            "vendor/client/index.d.ts",
            include_bytes!(
                "../../fixtures/typechecker/reference-path-module/vendor/client/index.d.ts.txt"
            ),
        ),
        ("src/a.ts", source.as_bytes()),
    ];
    files
        .into_iter()
        .map(|(name, bytes)| {
            let path = root.join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, bytes).unwrap();
            path
        })
        .collect()
}
