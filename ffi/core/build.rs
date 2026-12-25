// Build scripts cannot depend on the runtime's CompactString types or macros.
#![expect(
    clippy::disallowed_types,
    reason = "build scripts cannot depend on vize_carton"
)]
#![expect(
    clippy::disallowed_macros,
    reason = "build scripts cannot depend on vize_carton"
)]

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use sha2::{Digest, Sha256};

/// A build failure: returning it from `main` fails the build with the message.
type BuildResult<T = ()> = Result<T, Box<dyn std::error::Error>>;

/// The wasm32 stack: the 64 MiB the CLI gives each parser thread.
const WASM_STACK_BYTES: usize = 64 * 1024 * 1024;

fn main() -> BuildResult {
    #[cfg(all(feature = "napi", not(target_arch = "wasm32")))]
    napi_build::setup();

    // The browser build parses authored `<script>` blocks on the module's own
    // stack, which wasm32 cannot grow at run time. Reserve what the CLI gives
    // its parser threads instead of the linker's 1 MiB default. The stack
    // comes first in linear memory, so running out stays a trap rather than
    // writing over static data, and untouched stack pages are never committed.
    if std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("wasm32")
        && std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("unknown")
    {
        println!("cargo:rustc-link-arg-cdylib=-zstack-size={WASM_STACK_BYTES}");
    }

    println!("cargo:rerun-if-env-changed=VIZE_NATIVE_BUILD_TOKEN");
    if let Ok(token) = std::env::var("VIZE_NATIVE_BUILD_TOKEN") {
        if token.len() != 32 || !token.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return Err("VIZE_NATIVE_BUILD_TOKEN must contain 32 hexadecimal characters".into());
        }
        println!("cargo:rustc-env=VIZE_NATIVE_BUILD_TOKEN={token}");
    }

    let crate_dir = PathBuf::from(
        std::env::var_os("CARGO_MANIFEST_DIR").ok_or("CARGO_MANIFEST_DIR is not set")?,
    );
    let root = crate_dir
        .parent()
        .and_then(Path::parent)
        .ok_or("vize_ffi is not inside the workspace")?;
    let mut hasher = Sha256::new();
    // The source closure that builds the L2 plugin document and its facts.
    // Watching the files also refreshes this ID for dirty local builds whose
    // Git revision has not changed yet.
    for relative in [
        "Cargo.lock",
        "ffi/core/Cargo.toml",
        "ffi/core/build.rs",
        "ffi/core/src/lib.rs",
        "ffi/core/src/napi.rs",
        "ffi/core/src/napi/plugin_sdk.rs",
        "ffi/core/src/napi/plugin_sdk",
        "ffi/core/src/napi/plugin_output.rs",
        "ffi/core/src/plugin_output.rs",
        "ffi/core/src/plugin_output",
        "ffi/core/src/napi/template.rs",
        "ffi/core/src/types.rs",
        "ffi/core/src/template_syntax.rs",
        "ffi/core/src/whitespace.rs",
        "compiler/sfc/src",
        "compiler/legacy/atelier_core/src",
        "compiler/template/vapor/src",
        "compiler/template/vdom/src",
        "ffi/core/src/napi/transform_plugins.rs",
        "ffi/core/src/plugin_transform.rs",
        "ffi/core/src/plugin_transform",
        "shared/lib/Cargo.toml",
        "shared/lib/src",
        "shared/lib_derive/Cargo.toml",
        "shared/lib_derive/src",
        "shared/carton/src",
        "next/l1/src",
        "next/l1_to_l2/src",
        "next/l2/src",
        "semantic/core/src",
        "next/l3/src",
        "compiler/template/ast/src",
        "compiler/template/parser/src",
    ] {
        let path = root.join(relative);
        hash_source(root, &path, &mut hasher)?;
    }
    let revision = Command::new("git")
        .args(["rev-parse", "HEAD"])
        .current_dir(root)
        .output()
        .ok()
        .filter(|output| output.status.success())
        .and_then(|output| String::from_utf8(output.stdout).ok())
        .map(|sha| sha.trim().to_owned())
        .unwrap_or_else(|| "source-only".to_owned());
    // A committed same-version checkout moves this path; source hashes alone
    // also distinguish dirty edits and builds without Git metadata.
    if let Ok(output) = Command::new("git")
        .args(["rev-parse", "--git-path", "HEAD"])
        .current_dir(root)
        .output()
        && output.status.success()
        && let Ok(path) = String::from_utf8(output.stdout)
    {
        println!(
            "cargo:rerun-if-changed={}",
            root.join(path.trim()).display()
        );
    }
    let digest: String = hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    println!("cargo:rustc-env=VIZE_PLUGIN_HOST_BUILD_ID={revision}:{digest}");
    Ok(())
}

fn hash_source(root: &Path, path: &Path, hasher: &mut Sha256) -> BuildResult {
    if path.is_dir() {
        let mut entries = fs::read_dir(path)?
            .map(|entry| entry.map(|entry| entry.path()))
            .collect::<Result<Vec<_>, _>>()?;
        entries.sort();
        for entry in entries {
            hash_source(root, &entry, hasher)?;
        }
        return Ok(());
    }
    println!("cargo:rerun-if-changed={}", path.display());
    let relative = path.strip_prefix(root)?;
    let relative = relative.to_string_lossy().replace('\\', "/");
    let bytes = fs::read(path)?;
    for field in [relative.as_bytes(), bytes.as_slice()] {
        hasher.update((field.len() as u64).to_le_bytes());
        hasher.update(field);
    }
    Ok(())
}
