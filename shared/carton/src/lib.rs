//! Legacy storage compatibility and host-runtime integration.
//! Portable storage identities are re-exported from `vize_shared_lib`.
pub use vize_shared_lib::*;
/// Deprecated analysis paths retained for Carton's supported Rust consumers.
#[deprecated(note = "use vize_carton::analysis and its canonical analysis names")]
pub mod fact;
/// Vue's `isNativeTag` and `isNativeOn`, under the names the legacy crates use.
pub use vize_shared_lib::{is_dom_event_prop as is_native_on, is_platform_tag as is_native_tag};

pub mod config;

pub mod profile_allocator;
pub mod profile_export;

pub mod source_io;

#[expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    reason = "host JSON-RPC records retain the existing std String and Vec contract"
)]
pub mod lsp;

#[cfg(not(target_arch = "wasm32"))]
pub mod js_runtime;

/// Static Nuxt project facts the CLI and the language server share.
#[cfg(not(target_arch = "wasm32"))]
pub mod nuxt;

pub mod path;

pub mod timing_observer;

/// Shared selected-project TypeScript compiler-option loading.
pub mod typescript_project;

/// The Vize version users see (`vize --version`, LSP server info).
///
/// Release builds receive the exact planned version explicitly so Cargo tracks
/// it even when trusted target caches were populated by a different release.
/// Legacy release callers fall back to their stamped Cargo package version;
/// every other build reports `<version>-dev`.
pub const VERSION: &str = match option_env!("VIZE_RELEASE_VERSION") {
    Some(version) => version,
    None => match option_env!("VIZE_RELEASE_BUILD") {
        Some(_) => env!("CARGO_PKG_VERSION"),
        None => concat!(env!("CARGO_PKG_VERSION"), "-dev"),
    },
};

#[cfg(test)]
mod version_tests {
    #[test]
    fn unreleased_builds_identify_as_dev() {
        match option_env!("VIZE_RELEASE_VERSION") {
            Some(version) => assert_eq!(super::VERSION, version),
            None => match option_env!("VIZE_RELEASE_BUILD") {
                Some(_) => assert_eq!(super::VERSION, env!("CARGO_PKG_VERSION")),
                None => assert_eq!(super::VERSION, concat!(env!("CARGO_PKG_VERSION"), "-dev")),
            },
        }
    }
}
