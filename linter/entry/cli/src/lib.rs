//! Lint command - Lint Vue and script files

mod aggregate;
mod args;
mod batch;
mod collect;
mod config_load;
mod cross_file;
mod entry_rules;
mod fix;
mod patterns;
mod plugins;
mod pool;
mod profile;
mod read_source;
mod rich;
mod routes;
mod stdout;
mod tsrx;
mod warnings;

#[cfg(test)]
mod tests;

pub use args::LintArgs;

use aggregate::{LintRunAccumulator, should_retain_file_results};
use collect::{
    LintIgnoreSet, LintInputs, collect_default_lint_files, collect_lint_inputs,
    resolve_lint_config_path,
};
use entry_rules::{LintProjectContext, LinterRuleResolver};
use fix::{lint_source_with_optional_fix, relint_with_fixes};
use rayon::prelude::*;
use read_source::read_lint_source;
use routes::apply_cross_file_lint;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};
use vize_cli_shared::profile_support;
use vize_inspector::profile::ProfileFileRow;
use vize_linter::{HelpLevel, LintPreset, OutputFormat};
use vize_shared_lib::{String, ToCompactString, cstr, profile, profiler::global_profiler};

#[derive(Clone, Copy)]
pub(crate) enum ResolvedLintPreset {
    Builtin(LintPreset),
    All,
}

pub fn run(mut args: LintArgs) {
    vize_linter::use_public_rule_docs();
    let start = Instant::now();
    let (format, rich) = rich::parse_format(args.format.as_str());
    let locale = rich::parse_locale(args.locale.as_str());
    let render_details = aggregate::should_render_details(format, args.quiet);
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let config_load::LoadedLintConfig {
        config: loaded_config,
        plan: linter_plan,
        features: linter_features,
        project_root,
        custom_elements,
        plugins: mut plugin_lint,
    } = config_load::load(&mut args);
    let config_time = start.elapsed();
    vize_cli_shared::config::write_schema_for_config(loaded_config.source_path.as_deref());
    let linter_enabled = linter_plan.plan.base.enabled;
    let config_dir = loaded_config
        .source_path
        .as_deref()
        .and_then(Path::parent)
        .unwrap_or(cwd.as_path());
    let config = loaded_config.config;
    if !linter_enabled {
        eprintln!(
            "[vize] Skipping lint because linter.enabled is false in vite.config.* vue settings."
        );
        return;
    }
    vize_cli_shared::locale_catalog::prepare(locale, &[config_dir, cwd.as_path()]);
    let configured_corsa_path = config
        .type_checker
        .runtime_path()
        .map(|path| resolve_lint_config_path(config_dir, path));
    let configured_type_aware_tsconfig = config
        .type_checker
        .tsconfig
        .as_deref()
        .map(|path| resolve_lint_config_path(config_dir, path));
    let ignore_set = if project_root.is_some() {
        LintIgnoreSet::for_project(&linter_plan.plan.global_ignores, config_dir)
    } else {
        LintIgnoreSet::new(&linter_plan.plan.global_ignores, config_dir)
    };
    let collect_start = Instant::now();
    let LintInputs {
        files,
        warnings: input_warnings,
        ignored_only,
    } = if args.patterns.is_empty() {
        LintInputs {
            files: collect_default_lint_files(
                project_root.as_deref().unwrap_or_else(|| Path::new(".")),
                ignore_set.as_ref(),
            ),
            warnings: 0,
            ignored_only: false,
        }
    } else {
        collect_lint_inputs(&args.patterns, ignore_set.as_ref(), !args.no_warn_ignored)
    };
    let collect_time = collect_start.elapsed();
    if ignored_only {
        patterns::write_ignored_only(format);
        let _ = std::io::stdout().flush();
        warnings::exit_if_over_max(input_warnings, args.max_warnings);
        return;
    }
    if files.is_empty() {
        patterns::write_no_files(format, &args.patterns);
        let _ = std::io::stdout().flush();
        std::process::exit(2);
    }
    pool::start_for(files.len());
    let help_level = match args.help_level.as_str() {
        "none" => HelpLevel::None,
        "short" => HelpLevel::Short,
        _ => HelpLevel::Full,
    };
    let preset_name: String = args
        .preset
        .as_ref()
        .map(|preset| preset.as_str())
        .or(linter_plan.plan.base.preset.as_deref())
        .unwrap_or("happy-path")
        .into();
    let preset = if preset_name == "all" {
        ResolvedLintPreset::All
    } else {
        ResolvedLintPreset::Builtin(LintPreset::parse(preset_name.as_str()).unwrap_or_default())
    };
    let resolved_rules =
        LinterRuleResolver::new(linter_plan, config_dir, &cwd).resolve_files(&files, &cwd);
    if let Some(plugins) = plugin_lint.as_mut() {
        plugins
            .set_scopes(&resolved_rules, &files)
            .unwrap_or_else(|error| {
                eprintln!("\x1b[31mError:\x1b[0m {error}");
                std::process::exit(2);
            });
    }
    let linters = resolved_rules.build_linters(
        preset,
        help_level,
        &args,
        linter_features,
        LintProjectContext {
            corsa: configured_corsa_path,
            tsconfig: configured_type_aware_tsconfig,
            ssr_enabled: vize_cli_shared::project_ssr::ssr_enabled(config_dir),
        },
        &custom_elements,
    );
    let write_failures = AtomicUsize::new(0);
    let profile_rows = args.profile.then(|| Mutex::new(Vec::new()));
    args.profile_export.begin(args.profile);

    let lint_start = Instant::now();
    let cross_file_enabled = args.cross_file || args.cross_file_tree || args.cross_file_complexity;
    // Plugin rules map onto retained sources; without plugins nothing changes.
    let retain_file_results =
        should_retain_file_results(render_details, cross_file_enabled) || plugin_lint.is_some();
    let lint_run = if !args.fix
        && linters
            .iter()
            .any(vize_linter::Linter::has_type_aware_rules)
    {
        batch::run(
            &files,
            &resolved_rules.file_config_indices,
            &linters,
            &args,
            retain_file_results,
            profile_rows.as_ref(),
        )
    } else {
        files
            .par_iter()
            .zip(resolved_rules.file_config_indices.par_iter())
            .filter_map(|(path, config_index)| {
                let linter = linters.get(*config_index)?;
                let file_start = args.profile.then(Instant::now);
                let read_start = args.profile.then(Instant::now);
                let source = match read_lint_source(path) {
                    Ok(source) => source,
                    Err(result) => {
                        return Some((
                            path.clone(),
                            result.filename.clone(),
                            String::default(),
                            result,
                        ));
                    }
                };
                let read_time = read_start
                    .map(|start| start.elapsed())
                    .unwrap_or(Duration::ZERO);

                let filename = path.to_string_lossy().to_compact_string();
                let lint_file_start = args.profile.then(Instant::now);
                let result = profile!("cli.lint.file.lint", {
                    lint_source_with_optional_fix(linter, path, source, &filename, args.fix)
                });
                let (source, result, fixed) = result
                    .inspect_err(|_| {
                        write_failures.fetch_add(1, Ordering::Relaxed);
                    })
                    .ok()?;
                let lint_time = lint_file_start
                    .map(|start| start.elapsed())
                    .unwrap_or(Duration::ZERO);

                if let (Some(file_start), Some(profile_rows)) = (file_start, profile_rows.as_ref())
                {
                    let note = if fixed {
                        cstr!(
                            "{} error(s), {} warning(s), fixed",
                            result.error_count,
                            result.warning_count
                        )
                    } else {
                        cstr!(
                            "{} error(s), {} warning(s)",
                            result.error_count,
                            result.warning_count
                        )
                    };
                    if let Ok(mut rows) = profile_rows.lock() {
                        rows.push(ProfileFileRow {
                            path: path.clone(),
                            bytes: source.len(),
                            total: file_start.elapsed(),
                            primary_label: "read",
                            primary: read_time,
                            secondary_label: "lint",
                            secondary: lint_time,
                            note: Some(note),
                        });
                    }
                }

                Some((path.clone(), filename, source, result))
            })
            .fold(
                || LintRunAccumulator::new(retain_file_results),
                LintRunAccumulator::push,
            )
            .reduce(
                || LintRunAccumulator::new(retain_file_results),
                LintRunAccumulator::merge,
            )
    };
    let (mut results, quiet_totals) = lint_run.into_parts();
    let plugin_receipt = plugin_lint.as_ref().map(|plugins| {
        let fail = |error: String| -> ! {
            eprintln!("\x1b[31mError:\x1b[0m {error}");
            std::process::exit(2);
        };
        let mut receipt = plugins
            .run(&mut results)
            .unwrap_or_else(|error| fail(error));
        if args.fix {
            let config_by_path: vize_shared_lib::FxHashMap<&Path, usize> = files
                .iter()
                .map(PathBuf::as_path)
                .zip(resolved_rules.file_config_indices.iter().copied())
                .collect();
            plugins
                .fix(&mut results, &mut receipt, |path, source, filename| {
                    let linter = config_by_path
                        .get(path)
                        .and_then(|index| linters.get(*index))?;
                    Some(relint_with_fixes(linter, path, source, filename))
                })
                .unwrap_or_else(|error| fail(error));
        }
        receipt
    });
    let lint_time = lint_start.elapsed();

    let mut cross_file_report = None;
    let cross_file_start = args.profile.then(Instant::now);
    if cross_file_enabled {
        cross_file_report = profile!(
            "cli.lint.cross_file.build",
            apply_cross_file_lint(&mut results, help_level, (&args, &files, &resolved_rules))
        );
    }
    let cross_file_time = cross_file_start
        .map(|start| start.elapsed())
        .unwrap_or(Duration::ZERO);

    if args.quiet {
        aggregate::retain_quiet_errors(&mut results);
    }
    let (lint_error_count, lint_warnings) = aggregate::sorted_totals(quiet_totals, &mut results);
    let total_errors = lint_error_count + write_failures.load(Ordering::Relaxed);
    let total_warnings = lint_warnings + input_warnings;

    let output_start = Instant::now();
    if render_details {
        // Rendering is the last reader of the retained results, so they move
        // into the formatter's shape instead of being copied.
        let (lint_results, sources): (Vec<_>, Vec<_>) = profile!(
            "cli.lint.output.split_results",
            results
                .into_iter()
                .map(|(_, filename, source, result)| (result, (filename, source)))
                .unzip()
        );

        let output = profile!(
            "cli.lint.output.format_results",
            rich::format_results(rich, locale, &lint_results, &sources, format)
        );
        if !output.trim().is_empty() {
            stdout::write(output.as_bytes());
        }
    }
    let output_time = output_start.elapsed();
    args.profile_export.finish("lint", args.profile);
    let (operation_summary, counter_summary, allocation_summary) = if args.profile {
        let profiler = global_profiler();
        let allocation = profile_support::allocation_snapshot();
        let counters = profiler.counter_summary();
        let operations = profiler.summary();
        profiler.disable();
        (Some(operations), Some(counters), allocation)
    } else {
        (None, None, None)
    };

    let elapsed = start.elapsed();
    stdout::write_summary(
        format,
        total_errors,
        total_warnings,
        files.len(),
        elapsed,
        cross_file_report.as_deref(),
    );

    if let (true, Some(plugins), Some(receipt)) =
        (args.profile, plugin_lint.as_ref(), plugin_receipt.as_ref())
    {
        eprintln!(
            "vize_plugin_receipt: {}",
            receipt.to_json(&plugins.labels())
        );
    }
    if args.profile {
        profile::ProfileContext {
            args: &args,
            profile_rows,
            config_time,
            collect_time,
            lint_time,
            cross_file_enabled,
            cross_file_time,
            output_time,
            elapsed,
            operation_summary,
            counter_summary,
            allocation_summary,
            files: &files,
            total_errors,
            total_warnings,
            preset_name: preset_name.as_str(),
        }
        .print();
    }

    // `process::exit` below bypasses normal stdout teardown, so flush report output first.
    // Closing sessions here also covers that exit: `Drop` would not run, and a
    // successful return used to leave `.vize/patina/session-*` behind.
    vize_linter::Linter::finish_type_aware_lint(&linters, &files);
    let _ = std::io::stdout().flush();

    if total_errors > 0 {
        std::process::exit(1);
    }
    warnings::exit_if_over_max(total_warnings, args.max_warnings);
}
