use std::{
    path::{Path, PathBuf},
    process::{Command, Output},
};

use super::super::{TypeCheckResult, VirtualProject};
use crate::batch::declaration_path::is_declaration_file;
use crate::batch::error::{CorsaError, CorsaResult};
use crate::batch::executor::diagnostics::DiagnosticMapper;
use crate::batch::virtual_project::CliBuildInfo;
use vize_carton::{FxHashMap, profile};
use vize_carton::{String, cstr};

mod build_info_receipt;
#[cfg(feature = "cache-custody")]
mod cache_custody_receipt;
mod checkers;
mod diagnostic_paths;
mod file_diagnostics;
mod global_scope;
mod import_resolution;
#[cfg(test)]
mod lexical_dollar_receipt;
mod outcome;
mod output;
use outcome::{CliCheckFailure, CliCheckResult};
mod partition;
mod patterns;
pub(super) mod project_diagnostics;
mod shard_sizing;
mod syntax_abort;
mod union_find;

use build_info_receipt::BuildInfoReceipt;
use checkers::rejects_checkers_flag;
pub(super) use checkers::{checker_count, program_concurrency_limit, unsharded_checker_count};
use diagnostic_paths::CliPathResolver;
use file_diagnostics::{Decoded, parse_cli_diagnostic_line};

#[cfg(test)]
use output::parse_cli_diagnostics;
use output::parse_output_diagnostics;
use partition::partition_virtual_files;
use shard_sizing::shard_count;

mod run;
pub(super) use outcome::CliCheckFailure as CheckFailure;
pub(super) use run::{
    auto_server_count, check_with_cli, check_with_cli_classified_materialized,
    check_with_cli_sharded_materialized,
};
#[cfg(test)]
pub(super) use run::{check_with_cli_classified, check_with_cli_sharded};

struct ShardPlan<'a> {
    /// Virtual paths to include per shard (owned Vue files plus every shared
    /// file).
    shards: Vec<Vec<&'a Path>>,
    /// Registered-file ownership. Absent shared or real-tree diagnostics are
    /// accepted from every shard, then deduplicated in the merged result.
    owners: FxHashMap<PathBuf, usize>,
}

fn is_vue_original(path: &Path) -> bool {
    path.extension().is_some_and(|extension| extension == "vue")
}

fn is_ambient_declaration(path: &Path) -> bool {
    is_declaration_file(path)
}

fn declares_program_wide_types(content: &str) -> bool {
    content.contains("declare module") || content.contains("declare global")
}

fn run_cli_for_config(
    corsa_path: &Path,
    project: &VirtualProject,
    config_path: &Path,
    checkers: usize,
    owns: &dyn Fn(&Path) -> bool,
    materialized: Option<&CliBuildInfo<'_>>,
) -> CliCheckResult {
    let build_info = match materialized {
        Some(materialized) => materialized.build_info_path(project, config_path)?,
        None => project.cli_build_info_path(config_path),
    };
    let receipt = profile!(
        "canon.corsa.cli.build_info_receipt",
        BuildInfoReceipt::prepare(&build_info, config_path, corsa_path, checkers)
    )?;
    let mut output = run_cli_command(corsa_path, project, config_path, &build_info, checkers)?;
    if receipt.starts_cold() {
        // Nothing was reused: record the program while its output is mapped.
        return std::thread::scope(|scope| {
            let recording = scope.spawn(|| {
                profile!(
                    "canon.corsa.cli.build_info_record",
                    receipt.reused_stale_diagnostics(&build_info, project)
                )
            });
            let result = cli_result(&output, project, owns);
            recording
                .join()
                .unwrap_or_else(|_| Err(std::io::Error::other("build info receipt panicked")))?;
            result
        });
    }
    if profile!(
        "canon.corsa.cli.build_info_global_scope",
        receipt.reused_stale_diagnostics(&build_info, project)
    )? {
        // Corsa reused diagnostics computed without the new declarations.
        std::fs::remove_file(&build_info)?;
        output = run_cli_command(corsa_path, project, config_path, &build_info, checkers)?;
    }
    cli_result(&output, project, owns)
}

fn cli_result(
    output: &Output,
    project: &VirtualProject,
    owns: &dyn Fn(&Path) -> bool,
) -> CliCheckResult {
    let profiler = vize_carton::profiler::global_profiler();
    if profiler.is_enabled() {
        profiler.record_counter_enabled("canon.corsa.cli.stdout.bytes", output.stdout.len() as u64);
        profiler.record_counter_enabled("canon.corsa.cli.stderr.bytes", output.stderr.len() as u64);
    }
    // Native CLI stops before semantic checking when the program has a parser
    // error. Classify the actual reported file bodies before mapping can hide
    // their diagnostics, then require the same-config session to complete the
    // semantic phase. Its CLI degradation must refuse this outcome as well.
    if syntax_abort::output_aborted_on_syntax(output, project) {
        let error = CorsaError::CorsaExecution {
            exit_code: output.status.code().unwrap_or(1),
            message: cstr!(
                "Corsa CLI semantic diagnostics are incomplete after a syntax error:\n{}",
                output_message(output)
            ),
        };
        return Err(outcome::classify_parser_abort(error, output));
    }
    let diagnostics = profile!(
        "canon.corsa.cli.parse",
        parse_output_diagnostics(output, project, owns)
    );

    if !output.status.success() && rejects_checkers_flag(&diagnostics) {
        return Err(CorsaError::CorsaExecution {
            exit_code: output.status.code().unwrap_or(-1),
            message: cstr!(
                "corsa runtime does not support `--checkers`, which vize requires for \
                 deterministic diagnostics (#3905); upgrade the pinned corsa runtime.\n{}",
                output_message(output)
            ),
        }
        .into());
    }

    let success = (output.status.success()
        || patterns::only_pattern_warnings(output, project)
        || patterns::only_rewritten_vue_extension_errors(output, project))
        && diagnostics
            .iter()
            .all(|diagnostic| diagnostic.severity != 1);

    // A non-zero exit is a runner failure only when the output carries no
    // diagnostic-shaped lines at all (bad invocation, crash, missing CLI
    // support). Recognizable diagnostics whose every entry was suppressed or
    // failed source mapping still prove the CLI ran the project. Parser-abort
    // outcomes have already been refused above; ordinary scoped semantic
    // findings retain this fast path.
    if !output.status.success()
        && diagnostics.is_empty()
        && !output_contains_diagnostic_lines(output)
    {
        return Err(CorsaError::CorsaExecution {
            exit_code: output.status.code().unwrap_or(-1),
            message: output_message(output),
        }
        .into());
    }

    Ok(TypeCheckResult {
        exit_code: if success {
            0
        } else {
            output.status.code().unwrap_or(1)
        },
        success,
        diagnostics,
    })
}

fn run_cli_command(
    corsa_path: &Path,
    project: &VirtualProject,
    config_path: &Path,
    build_info: &Path,
    checkers: usize,
) -> std::io::Result<Output> {
    profile!("canon.corsa.cli.command", {
        let mut command = Command::new(corsa_path);
        configure_batch_runtime(&mut command, corsa_path);
        command.current_dir(project.virtual_root());
        // The checker count decides the diagnostic set, so it is always pinned
        // explicitly (see `checker_count`) rather than left to Corsa's default.
        command.arg("--checkers").arg(cstr!("{checkers}").as_str());
        // Reuse the previous run's diagnostics for files nothing changed.
        command
            .arg("--incremental")
            .arg("--tsBuildInfoFile")
            .arg(build_info);
        command
            .arg("--pretty")
            .arg("false")
            .arg("--project")
            .arg(config_path);
        #[cfg(test)]
        let receipt = lexical_dollar_receipt::requested(&command, project, config_path);
        #[cfg(feature = "cache-custody")]
        let cache_receipt = cache_custody_receipt::requested(&command, project, config_path);
        let output = command.output();
        #[cfg(test)]
        lexical_dollar_receipt::completed(receipt, &output);
        #[cfg(feature = "cache-custody")]
        cache_custody_receipt::completed(cache_receipt, &output);
        output
    })
}

/// tsrs's fast mode shares one type graph across workers. The corpus pair gate
/// qualifies its complete diagnostic fingerprint against tsgo, so a selected
/// tsrs batch host should not silently fall back to the slower compatibility
/// mode. Explicit custom launchers retain control of their own environment.
///
/// Every other runtime is tsgo, a Go program: see [`batch_gc_percent`].
fn configure_batch_runtime(command: &mut Command, corsa_path: &Path) {
    if corsa_path.file_stem().and_then(|name| name.to_str()) == Some("tsrs") {
        command.env("TSRS_FAST", "1");
    } else if let Some(percent) = batch_gc_percent(
        std::env::var_os("GOGC").as_deref(),
        std::env::var_os("GOMEMLIMIT").as_deref(),
    ) {
        command.env("GOGC", percent);
    }
}

/// The `GOGC` a batch Corsa (tsgo) process runs with, unless the user tuned
/// the Go collector themselves with `GOGC` or `GOMEMLIMIT`.
///
/// tsgo only reads `GOGC`. At Go's default of 100 a batch check spends 17–24%
/// of its process tree's CPU in background marking of a heap that it mostly
/// keeps until it exits. On the corpus-pair corpora, 200 cut that tree's CPU
/// 5–14% and its wall time 1.5–4.6% for 0.5–8.5% more peak memory, on 8 and
/// 32 cores alike. 400 cut more but grew peak memory up to 20%, and turning
/// the collector off under a memory limit thrashed once the live heap reached
/// the limit, so the batch keeps a plain multiplier.
fn batch_gc_percent(
    user_gogc: Option<&std::ffi::OsStr>,
    user_memory_limit: Option<&std::ffi::OsStr>,
) -> Option<&'static str> {
    (user_gogc.is_none() && user_memory_limit.is_none()).then_some(BATCH_GOGC)
}

const BATCH_GOGC: &str = "200";

fn output_contains_diagnostic_lines(output: &Output) -> bool {
    [&output.stdout, &output.stderr].into_iter().any(|stream| {
        #[expect(clippy::disallowed_types, reason = "from_utf8_lossy yields std Cow")]
        let text = std::string::String::from_utf8_lossy(stream);
        text.lines()
            .any(|line| is_cli_diagnostic_line(line) || is_global_diagnostic_line(line))
    })
}

/// Whether `line` is a file-less project-level diagnostic such as
/// `error TS2688: Cannot find type definition file for 'vite/client'.`
fn is_global_diagnostic_line(line: &str) -> bool {
    let Some(rest) = line
        .strip_prefix("error ")
        .or_else(|| line.strip_prefix("warning "))
        .or_else(|| line.strip_prefix("info "))
    else {
        return false;
    };
    let Some(code) = rest.strip_prefix("TS") else {
        return false;
    };
    let digits = code.bytes().take_while(u8::is_ascii_digit).count();
    digits > 0 && code.get(digits..).is_some_and(|rest| rest.starts_with(':'))
}

pub(super) fn is_cli_diagnostic_line(line: &str) -> bool {
    let Some((prefix, suffix)) = line.split_once("): ") else {
        return false;
    };
    let Some((_, position)) = prefix.rsplit_once('(') else {
        return false;
    };
    let Some((line, column)) = position.split_once(',') else {
        return false;
    };
    if line.parse::<u32>().is_err() || column.parse::<u32>().is_err() {
        return false;
    }

    matches!(
        suffix.split_once(' ').map(|(severity, _)| severity),
        Some("error" | "warning" | "info")
    )
}

fn output_message(output: &Output) -> String {
    #[expect(clippy::disallowed_types, reason = "from_utf8_lossy yields std Cow")]
    let stderr = std::string::String::from_utf8_lossy(&output.stderr);
    #[expect(clippy::disallowed_types, reason = "from_utf8_lossy yields std Cow")]
    let stdout = std::string::String::from_utf8_lossy(&output.stdout);
    let stderr = stderr.trim();
    let stdout = stdout.trim();
    if stderr.is_empty() {
        return stdout.to_owned().into();
    }
    if stdout.is_empty() {
        return stderr.to_owned().into();
    }
    cstr!("{}\n{}", stderr, stdout)
}

#[cfg(test)]
mod tests;
