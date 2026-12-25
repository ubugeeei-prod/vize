//! Check command - Type check Vue SFC files
//!
//! Generates Virtual TypeScript from Vue SFCs and uses Corsa project sessions for type checking.
//! Can connect to a running check-server via Unix socket for faster repeated checks.

mod dts;
mod dts_ast;
#[cfg(test)]
mod dts_ast_tests;
mod dts_import_aliases;
mod dts_rewrite;
mod imports;
pub(super) mod imports_aliases;
mod imports_package_routes;
mod nuxt;
mod path_cache;
mod patterns;
mod reporting;
pub(crate) mod runner;
pub(in crate::commands) mod tsconfig_inputs;

use clap::Args;
use std::path::PathBuf;

#[derive(Args)]
#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub struct CheckArgs {
    /// Files or directories to type-check (`.vue`, `.ts`, `.tsx`, `.mts`, `.cts`, `.jsx`, `.d.ts`, `.d.mts`, `.d.cts`).
    /// When omitted, `tsconfig.json` include/exclude/files are used if available.
    pub patterns: Vec<String>,

    /// Config file path
    #[arg(short, long)]
    pub config: Option<PathBuf>,

    /// Do not load a config file
    #[arg(long)]
    pub no_config: bool,

    /// Read an already-evaluated Vite config as JSON from stdin.
    #[cfg_attr(
        unix,
        arg(
            long,
            hide = true,
            conflicts_with_all = ["config", "no_config", "socket"]
        )
    )]
    #[cfg_attr(
        not(unix),
        arg(long, hide = true, conflicts_with_all = ["config", "no_config"])
    )]
    pub config_stdin: bool,

    /// Connect to check-server via Unix socket (faster for repeated checks, Unix only)
    #[cfg(unix)]
    #[arg(long, short)]
    pub socket: Option<String>,

    /// tsconfig.json path
    #[arg(long)]
    pub tsconfig: Option<PathBuf>,

    /// Output format (text, json)
    #[arg(short, long, default_value = "text")]
    pub format: String,

    /// Show generated virtual TypeScript
    #[arg(long, alias = "include-virtual-ts")]
    pub show_virtual_ts: bool,

    /// Save generated virtual TypeScript for a file next to that file.
    /// Repeatable: pass the flag multiple times to save several files in one run.
    /// Pass `__vize_helpers.d.ts` to save the shared helpers preamble file.
    #[arg(long, value_name = "FILE")]
    pub save_virtual_ts_for: Vec<PathBuf>,

    /// Maximum number of warnings before failing
    #[arg(long)]
    pub max_warnings: Option<usize>,

    /// Disable prop type checks where supported
    #[arg(long)]
    pub no_check_props: bool,

    /// Disable emit type checks where supported
    #[arg(long)]
    pub no_check_emits: bool,

    /// Disable template binding checks where supported
    #[arg(long)]
    pub no_check_template_bindings: bool,

    /// Quiet mode - only show summary
    #[arg(short, long)]
    pub quiet: bool,

    /// Print every diagnostic in full instead of one hinted block per kind
    /// (attributes a component does not declare, ...)
    #[arg(long)]
    pub verbose: bool,

    /// Profile mode - output Virtual TS and timing to node_modules/.vize directory
    #[arg(long)]
    pub profile: bool,

    /// Path to the native TypeScript checker (Corsa/tsgo, or experimental tsrs).
    /// Can also use `CORSA_PATH`, `TSGO_PATH`, or `TSRS_PATH`.
    #[arg(long, visible_alias = "tsrs-path")]
    pub corsa_path: Option<String>,

    /// Split the check across this many programs (default: 1). Several programs
    /// can miss globals that a package declares and report false errors
    #[arg(long)]
    pub servers: Option<usize>,

    /// Corsa checker workers (default: up to 8, or 1 per program with --servers 2+; or VIZE_CHECKERS)
    #[arg(long)]
    pub checkers: Option<std::num::NonZeroUsize>,

    /// Emit `.d.ts` files using the materialized Corsa project
    #[arg(long)]
    pub declaration: bool,

    /// Output directory for emitted `.d.ts` files
    #[arg(long)]
    pub declaration_dir: Option<PathBuf>,

    #[command(flatten)]
    pub profile_export: super::profile_export::ProfileExportArgs,
}

/// Serde types for check-server JSON-RPC communication (Unix only).
#[cfg(unix)]
#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub(crate) mod unix_types {
    use serde::Deserialize;

    /// Server response for check method.
    #[derive(Deserialize)]
    pub(crate) struct ServerCheckResult {
        pub diagnostics: Vec<ServerDiagnostic>,
        #[serde(rename = "virtualTs")]
        pub virtual_ts: String,
        #[serde(rename = "errorCount")]
        pub error_count: usize,
    }

    #[derive(Deserialize)]
    pub(crate) struct ServerDiagnostic {
        pub message: String,
        pub severity: String,
        pub line: u32,
        pub column: u32,
        pub code: Option<String>,
    }

    #[derive(Deserialize)]
    pub(crate) struct ServerProjectCheckResult {
        pub diagnostics: Vec<ServerProjectDiagnostic>,
        #[serde(rename = "errorCount")]
        pub error_count: usize,
        #[serde(rename = "warningCount")]
        pub warning_count: usize,
        #[serde(rename = "fileCount")]
        pub file_count: usize,
    }

    #[derive(Deserialize)]
    pub(crate) struct ServerProjectDiagnostic {
        pub file: String,
        pub message: String,
        pub severity: String,
        pub line: u32,
        pub column: u32,
        pub code: Option<String>,
    }

    #[derive(Deserialize)]
    pub(crate) struct ProjectJsonRpcResponse {
        pub result: Option<ServerProjectCheckResult>,
        pub error: Option<JsonRpcError>,
    }

    #[derive(Deserialize)]
    pub(crate) struct JsonRpcResponse {
        pub result: Option<ServerCheckResult>,
        pub error: Option<JsonRpcError>,
    }

    #[derive(Deserialize)]
    pub(crate) struct JsonRpcError {
        #[expect(dead_code, reason = "read via Debug snapshots")]
        pub code: i64,
        pub message: String,
    }
}

#[cfg(unix)]
pub(crate) use unix_types::*;

pub fn run(args: CheckArgs) {
    // If socket is specified, use socket client mode (Unix only)
    #[cfg(unix)]
    if let Some(ref socket_path) = args.socket {
        runner::run_with_socket(&args, socket_path);
        return;
    }

    // Otherwise, fall back to direct Corsa execution.
    super::start_worker_pool();
    runner::run_direct(&args);
}
