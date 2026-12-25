//! Shared implementation for the repository's Rust commands.
pub mod common;
pub mod fixtures {
    pub mod typechecker_qualification;
}
pub mod editors {
    pub mod archive;
    pub mod e2e;
    pub mod extension_version;
    pub mod lsp_smoke;
    pub mod vsix_configuration;
}
