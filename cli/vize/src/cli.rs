//! Shared CLI entrypoint for the native binary and Node binding.

use clap::{Parser, Subcommand};

mod companion;
#[cfg(feature = "glyph")]
mod fmt_bool_args;
mod language_server;
#[cfg(feature = "maestro")]
mod lsp_server;
mod process_allocator;

fn parse_from(args: impl IntoIterator<Item = std::ffi::OsString>) -> Cli {
    #[cfg(feature = "glyph")]
    let args = fmt_bool_args::normalize(args);
    Cli::parse_from(args)
}

#[derive(Parser)]
#[command(name = "vize")]
#[command(about = "High-performance Vue.js toolchain in Rust", long_about = None)]
#[command(version = vize_carton::VERSION, disable_version_flag = true)]
struct Cli {
    /// Print version
    #[arg(short = 'v', short_alias = 'V', long, action = clap::ArgAction::Version)]
    version: (),

    #[command(subcommand)]
    command: Option<Commands>,
}

#[derive(Subcommand)]
enum Commands {
    /// Compile Vue SFC files (default command)
    #[command(visible_alias = "atelier")]
    Build(vize_compiler_command::BuildArgs),

    /// Validate a level dump or export native stage pages as JSON
    Dump(crate::commands::dump::DumpArgs),

    /// Format Vue, JSX, and TSX files
    #[cfg(feature = "glyph")]
    #[command(visible_alias = "glyph")]
    Fmt(vize_formatter_command::FmtArgs),

    /// Lint Vue, HTML, JSX, and TSX files
    #[command(visible_alias = "patina")]
    Lint(vize_linter_command::LintArgs),

    /// Explain a diagnostic code
    Explain(crate::commands::explain::ExplainArgs),

    /// Type check Vue, JSX, and TSX files
    Check(vize_typechecker_command::CheckArgs),

    /// Create playground compiler inspector payloads and agent reports
    Inspector(crate::commands::inspector::InspectorArgs),

    /// Curator utilities for diagnostics and reports
    Curator(crate::commands::curator::CuratorArgs),

    /// Analyze whole-application health
    Doctor(crate::commands::doctor::DoctorArgs),

    /// Remove Vize-generated cache artifacts
    Clean(crate::commands::clean::CleanArgs),

    /// Copy modular Vue source packages into the project for local ownership
    Lib(crate::commands::library::LibArgs),

    /// Inspect experimental plugin API v2 plans (vue.plugins)
    Plugin(crate::commands::plugin::PluginArgs),

    /// Start type check JSON-RPC server (Unix only)
    #[cfg(unix)]
    CheckServer(crate::commands::check_server::CheckServerArgs),

    /// Start the TypeScript content-mapper protocol server
    ContentMapper(vize_content_mapper_server::ContentMapperArgs),

    /// Start component gallery server
    Musea(crate::commands::musea::MuseaArgs),

    /// Start Language Server Protocol server
    #[cfg(feature = "maestro")]
    #[command(visible_alias = "maestro")]
    Lsp(crate::commands::lsp::LspArgs),

    /// IDE integration - LSP server and editor extension management
    #[cfg(feature = "maestro")]
    Ide(crate::commands::ide::IdeArgs),

    /// Replay a Davinci crash repro (repro.folio) and verify it reproduces
    Repro(crate::commands::repro::ReproArgs),

    /// Shrink a failing SFC or crash repro while it keeps failing the same way
    Reduce(crate::commands::reduce::ReduceArgs),

    /// Update the installed Vize package
    #[command(visible_alias = "self-update")]
    Upgrade(crate::commands::upgrade::UpgradeArgs),

    /// Run fmt, lint, check, and build
    #[cfg(feature = "glyph")]
    Ready(crate::commands::ready::ReadyArgs),
}

pub use language_server::{LanguageServer, ServeResult};
#[cfg(feature = "maestro")]
pub use lsp_server::run_lsp_from_env;

/// Native Content Mapper entrypoint without the unrelated CLI command graph.
#[doc(hidden)]
pub fn run_content_mapper_from_env() {
    vize_content_mapper_server::run_from_env();
}

/// The `vize` executable: tool commands and the language server run in
/// their companion executables.
pub fn run_from_env() {
    run(
        parse_from(std::env::args_os()),
        Linked {
            tool: companion::forward_tool,
            lsp: companion::forward_lsp,
        },
    );
}

/// The `vize-tools` executable: the same command line, with the tool commands
/// linked.
#[doc(hidden)]
pub fn run_tools_from_env() {
    // Usage lines name `vize`, whichever executable path started the process.
    let args = std::iter::once(std::ffi::OsString::from("vize")).chain(std::env::args_os().skip(1));
    run(
        parse_from(args),
        Linked {
            tool: run_tool,
            lsp: companion::forward_lsp,
        },
    );
}

/// In-process CLI (the Node binding), with every command linked and `S` as the
/// language server.
#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub fn run_from_args<S: LanguageServer>(args: Vec<String>) {
    let args = std::iter::once(std::ffi::OsString::from("vize"))
        .chain(args.into_iter().map(std::ffi::OsString::from));
    run(
        parse_from(args),
        Linked {
            tool: run_tool,
            lsp: run_lsp::<S>,
        },
    );
}

/// Commands whose code lives only in the companion executable. The `vize`
/// executable parses them with the same definitions, so help, errors and
/// exit codes for bad arguments stay identical, then hands the original
/// command line to the companion.
enum ToolCommand {
    Dump(crate::commands::dump::DumpArgs),
    Inspector(crate::commands::inspector::InspectorArgs),
    Curator(crate::commands::curator::CuratorArgs),
    Doctor(crate::commands::doctor::DoctorArgs),
    Lib(crate::commands::library::LibArgs),
    Plugin(crate::commands::plugin::PluginArgs),
    Repro(crate::commands::repro::ReproArgs),
    Reduce(crate::commands::reduce::ReduceArgs),
}

/// The language server commands, linked only into `vize-lsp` (and the
/// in-process CLI). `vize` and `vize-tools` hand them to `vize-lsp`.
pub(crate) enum LspCommand {
    #[cfg(feature = "maestro")]
    Lsp(crate::commands::lsp::LspArgs),
    #[cfg(feature = "maestro")]
    Ide(crate::commands::ide::IdeArgs),
}

/// How commands that live in a companion executable run in this process.
struct Linked {
    tool: fn(ToolCommand),
    lsp: fn(LspCommand),
}

fn run_lsp<S: LanguageServer>(command: LspCommand) {
    match command {
        #[cfg(feature = "maestro")]
        LspCommand::Lsp(args) => crate::commands::lsp::run::<S>(args),
        #[cfg(feature = "maestro")]
        LspCommand::Ide(args) => crate::commands::ide::run_lsp::<S>(args),
    }
}

fn run_tool(command: ToolCommand) {
    match command {
        ToolCommand::Dump(args) => crate::commands::dump::run(args),
        ToolCommand::Inspector(args) => crate::commands::inspector::run(args),
        ToolCommand::Curator(args) => crate::commands::curator::run(args),
        ToolCommand::Doctor(args) => crate::commands::doctor::run(args),
        ToolCommand::Lib(args) => crate::commands::library::run(args),
        ToolCommand::Plugin(args) => crate::commands::plugin::run(args),
        ToolCommand::Repro(args) => crate::commands::repro::run(args),
        ToolCommand::Reduce(args) => crate::commands::reduce::run(args),
    }
}

/// One-shot project commands reuse validated config evaluations; servers and
/// diagnostics keep evaluating the live config.
fn reuses_config_evaluations(command: Option<&Commands>) -> bool {
    match command {
        None | Some(Commands::Build(_) | Commands::Lint(_) | Commands::Check(_)) => true,
        #[cfg(feature = "glyph")]
        Some(Commands::Fmt(_) | Commands::Ready(_)) => true,
        _ => false,
    }
}

fn run(cli: Cli, linked: Linked) {
    let tool = linked.tool;
    if reuses_config_evaluations(cli.command.as_ref()) {
        vize_cli_shared::config::enable_config_evaluation_cache();
    }
    match cli.command {
        Some(Commands::Build(args)) => {
            vize_compiler_command::run(args, crate::commands::build_declarations::emit);
        }
        Some(Commands::Dump(args)) => tool(ToolCommand::Dump(args)),
        #[cfg(feature = "glyph")]
        Some(Commands::Fmt(args)) => vize_formatter_command::run(args),
        Some(Commands::Lint(args)) => vize_linter_command::run(args),
        Some(Commands::Explain(args)) => crate::commands::explain::run(args),
        Some(Commands::Check(args)) => vize_typechecker_command::run(args),
        Some(Commands::Inspector(args)) => tool(ToolCommand::Inspector(args)),
        Some(Commands::Curator(args)) => tool(ToolCommand::Curator(args)),
        Some(Commands::Doctor(args)) => tool(ToolCommand::Doctor(args)),
        Some(Commands::Clean(args)) => crate::commands::clean::run(args),
        Some(Commands::Lib(args)) => tool(ToolCommand::Lib(args)),
        Some(Commands::Plugin(args)) => tool(ToolCommand::Plugin(args)),
        #[cfg(unix)]
        Some(Commands::CheckServer(args)) => crate::commands::check_server::run(args),
        Some(Commands::ContentMapper(args)) => vize_content_mapper_server::run(args),
        Some(Commands::Musea(args)) => crate::commands::musea::run(args),
        #[cfg(feature = "maestro")]
        Some(Commands::Lsp(args)) => (linked.lsp)(LspCommand::Lsp(args)),
        #[cfg(feature = "maestro")]
        Some(Commands::Ide(args)) => match args.command {
            Some(command) => crate::commands::ide::run_editor(command),
            None => (linked.lsp)(LspCommand::Ide(args)),
        },
        Some(Commands::Repro(args)) => tool(ToolCommand::Repro(args)),
        Some(Commands::Reduce(args)) => tool(ToolCommand::Reduce(args)),
        Some(Commands::Upgrade(args)) => crate::commands::upgrade::run(args),
        #[cfg(feature = "glyph")]
        Some(Commands::Ready(args)) => crate::commands::ready::run(args),
        None => {
            vize_compiler_command::run(
                vize_compiler_command::BuildArgs::default(),
                crate::commands::build_declarations::emit,
            );
        }
    }
}

#[expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#[expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#[cfg(test)]
mod tests {
    use super::{Cli, Commands};
    use crate::commands::musea::MuseaCommand;
    use clap::{CommandFactory, Parser};

    #[test]
    fn long_help_snapshot() {
        let mut help = Vec::new();
        Cli::command().write_long_help(&mut help).unwrap();
        insta::assert_snapshot!("cli_long_help", normalize_help(help));
    }

    #[test]
    fn build_help_snapshot() {
        insta::assert_snapshot!("cli_build_help", command_help("build"));
    }

    #[cfg(feature = "glyph")]
    #[test]
    fn fmt_help_snapshot() {
        insta::assert_snapshot!("cli_fmt_help", command_help("fmt"));
    }

    #[cfg(feature = "glyph")]
    #[test]
    fn fmt_semicolon_invalid_values_and_conflicts_have_exact_parser_kinds() {
        for (flags, expected) in [
            (vec!["--semi=invalid"], clap::error::ErrorKind::InvalidValue),
            (
                vec!["--semi", "--no-semi"],
                clap::error::ErrorKind::ArgumentConflict,
            ),
            (
                vec!["--no-semi", "--semi=false"],
                clap::error::ErrorKind::ArgumentConflict,
            ),
        ] {
            let parsed = Cli::try_parse_from(["vize", "fmt"].into_iter().chain(flags));
            assert_eq!(parsed.err().unwrap().kind(), expected);
        }
    }

    #[test]
    fn check_help_snapshot() {
        insta::assert_snapshot!("cli_check_help", command_help("check"));
    }

    #[test]
    fn check_accepts_tsrs_path_alias() {
        let cli = Cli::try_parse_from(["vize", "check", "--tsrs-path", "tools/tsrs"]).unwrap();
        let Some(Commands::Check(args)) = cli.command else {
            panic!("expected check command");
        };

        assert_eq!(args.corsa_path.as_deref(), Some("tools/tsrs"));
    }

    #[test]
    fn lint_help_snapshot() {
        insta::assert_snapshot!("cli_lint_help", command_help("lint"));
    }

    #[cfg(feature = "glyph")]
    #[test]
    fn ready_help_snapshot() {
        insta::assert_snapshot!("cli_ready_help", command_help("ready"));
    }

    #[test]
    fn clean_help_snapshot() {
        insta::assert_snapshot!("cli_clean_help", command_help("clean"));
    }

    #[test]
    fn inspector_help_snapshot() {
        insta::assert_snapshot!("cli_inspector_help", command_help("inspector"));
    }

    #[test]
    fn curator_help_snapshot() {
        insta::assert_snapshot!("cli_curator_help", command_help("curator"));
    }

    #[test]
    fn doctor_help_snapshot() {
        insta::assert_snapshot!("cli_doctor_help", command_help("doctor"));
    }

    #[test]
    fn musea_serve_accepts_strict_port_spellings() {
        for args in [
            &["vize", "musea", "--strict-port"][..],
            &["vize", "musea", "--strictPort"][..],
            &["vize", "musea", "serve", "--strict-port"][..],
            &["vize", "musea", "serve", "--strictPort"][..],
        ] {
            let cli = Cli::try_parse_from(args).unwrap();
            let Some(Commands::Musea(args)) = cli.command else {
                panic!("expected musea command");
            };

            let serve_args = match args.command {
                Some(MuseaCommand::Serve(serve_args)) => serve_args,
                None => args.serve,
                Some(MuseaCommand::New(_)) | Some(MuseaCommand::Migrate(_)) => {
                    panic!("expected musea serve args")
                }
            };
            assert!(serve_args.strict_port);
        }
    }

    #[test]
    fn displayed_defaults_do_not_hide_whether_inputs_were_authored() {
        for command in ["build", "lint", "fmt"] {
            #[cfg(not(feature = "glyph"))]
            if command == "fmt" {
                continue;
            }
            for authored in [false, true] {
                let mut argv = vec!["vize", command];
                if authored {
                    argv.push("./**/*.vue");
                }
                let cli = Cli::try_parse_from(argv).unwrap();
                let patterns = match cli.command.unwrap() {
                    Commands::Build(args) => args.patterns,
                    Commands::Lint(args) => args
                        .patterns
                        .into_iter()
                        .map(|value| value.to_string())
                        .collect(),
                    #[cfg(feature = "glyph")]
                    Commands::Fmt(args) => args.patterns,
                    _ => panic!("expected file discovery command"),
                };
                assert_eq!(patterns, if authored { vec!["./**/*.vue"] } else { vec![] });
            }
        }
    }

    fn command_help(command_name: &str) -> String {
        let mut command = Cli::command();
        let subcommand = command.find_subcommand_mut(command_name).unwrap();
        let mut help = Vec::new();
        subcommand.write_long_help(&mut help).unwrap();
        normalize_help(help)
    }

    fn normalize_help(help: Vec<u8>) -> String {
        let help = String::from_utf8(help).unwrap();
        let mut normalized = String::with_capacity(help.len());
        for line in help.lines() {
            normalized.push_str(line.trim_end());
            normalized.push('\n');
        }
        normalized
    }
}
