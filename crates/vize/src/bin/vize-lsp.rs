//! The language server alone; editors start it directly, and `vize lsp`
//! hands its command line to it.
//!
//! Cargo discovers this target from `src/bin`, so it has no `[[bin]]` entry
//! and no `required-features`: `crates/vize/Cargo.toml` is a frozen reviewed
//! product path. A build without `maestro` gets a stub that says so.

#[cfg(feature = "maestro")]
vize::maestro_language_server!(Maestro);
#[cfg(feature = "maestro")]
vize::native_cli_entry!(vize::cli::run_lsp_from_env::<Maestro>);

#[cfg(not(feature = "maestro"))]
fn main() {
    eprintln!("vize-lsp: this build has no language server (the `maestro` feature is off)");
    std::process::exit(1);
}
