//! The language server alone; editors start it directly, and `vize lsp`
//! hands its command line to it.

vize::native_cli_entry!(vize::cli::run_lsp_from_env);
