//! Opt-in cross-file lint analysis (provide/inject, reactivity flow, race risks).

mod absent_props;
mod component;
mod directives;
mod fallthrough;
mod nuxt_scope;
mod sfc;

use super::routes::config::{self, CrossFileRuleSettings, RuleSetting, setting};
pub(super) use component::RULE as CROSS_COMPONENT_RULE;
pub(super) use fallthrough::RULE as FALLTHROUGH_RULE;
mod uses_attrs;

use sfc::{CrossFileSfcAnalysis, CrossFileSourceOffsets, analyze_sfc_for_cross_file};
use std::path::{Path, PathBuf};
use vize_inspector::complexity::render_cross_file_complexity;
use vize_linter::{HelpLevel, LintDiagnostic, LintResult, ProjectLintDirectives};
use vize_semantic_project::{
    CrossFileAnalyzer, CrossFileDiagnostic, CrossFileDiagnosticKind, CrossFileOptions,
    DiagnosticSeverity, DiagnosticSource, FileId, logical_import_candidates,
};
use vize_shared_lib::{CompactString, FxHashMap, String, ToCompactString, cstr};

pub(super) struct CrossFileLintOutput {
    pub(super) results: Vec<LintResult>,
    directive_states: Vec<Option<ProjectLintDirectives>>,
    pub(super) provide_inject_tree: Option<String>,
    pub(super) complexity_report: Option<String>,
}

pub(super) type CliLintFileResult = (PathBuf, String, String, LintResult);

pub(super) fn apply_sfc_cross_file_lint(
    results: &mut [CliLintFileResult],
    help_level: HelpLevel,
    include_tree: bool,
    include_complexity: bool,
    settings: &CrossFileRuleSettings<'_>,
) -> Option<String> {
    let targets: Vec<_> = results
        .iter()
        .enumerate()
        .filter(|(_, (path, _, _, _))| is_cross_file_target(path))
        .map(|(index, _)| index)
        .collect();
    let inputs: Vec<_> = targets
        .iter()
        .filter_map(|index| {
            let (path, _, source, _) = results.get(*index)?;
            Some((path.clone(), source.clone()))
        })
        .collect();
    let output = build_cross_file_lint_output_with_report(
        &inputs,
        help_level,
        include_tree,
        include_complexity,
        Some(settings),
    );
    let report = combine_cross_file_report(
        output.provide_inject_tree.as_deref(),
        output.complexity_report.as_deref(),
    );

    for ((target_index, cross_result), state) in targets
        .into_iter()
        .zip(output.results)
        .zip(output.directive_states)
    {
        if let Some((_, _, _, result)) = results.get_mut(target_index) {
            directives::reconcile(state.as_ref(), result);
            merge_lint_result(result, cross_result);
        }
    }

    report
}

#[cfg(test)]
pub(super) fn build_cross_file_lint_output<S: AsRef<str>>(
    files: &[(PathBuf, S)],
    help_level: HelpLevel,
    include_tree: bool,
) -> CrossFileLintOutput {
    build_cross_file_lint_output_with_report(files, help_level, include_tree, false, None)
}

pub(super) fn build_cross_file_lint_output_with_report<S: AsRef<str>>(
    files: &[(PathBuf, S)],
    help_level: HelpLevel,
    include_tree: bool,
    include_complexity: bool,
    settings: Option<&CrossFileRuleSettings<'_>>,
) -> CrossFileLintOutput {
    let root = std::env::current_dir().unwrap_or_default();
    let mut analyzer = CrossFileAnalyzer::with_project_root(patina_cross_file_options(), &root);
    analyzer.set_ssr_enabled(vize_cli_shared::project_ssr::ssr_enabled(&root));
    let nuxt_render_dirs = vize_cli_shared::project_nuxt::render_dirs(&root);
    analyzer.set_nuxt_render_dirs(nuxt_render_dirs.clone());
    let mut file_indexes: FxHashMap<FileId, usize> = FxHashMap::default();
    let mut source_offsets: FxHashMap<FileId, CrossFileSourceOffsets> = FxHashMap::default();
    let mut results: Vec<_> = files
        .iter()
        .map(|(path, _)| LintResult {
            filename: path.to_string_lossy().to_compact_string(),
            diagnostics: Vec::new(),
            error_count: 0,
            warning_count: 0,
        })
        .collect();

    for (index, (path, source)) in files.iter().enumerate() {
        let source = source.as_ref();
        if is_sfc_cross_file_target(path) {
            let Some(CrossFileSfcAnalysis {
                analysis,
                offsets,
                effects,
            }) = analyze_sfc_for_cross_file(source, path)
            else {
                continue;
            };
            let file_id =
                analyzer.add_file_with_analysis_and_effect_summary(path, source, analysis, effects);
            file_indexes.insert(file_id, index);
            source_offsets.insert(file_id, offsets);
        } else if is_script_cross_file_target(path) {
            let file_id = analyzer.add_file(path, source);
            file_indexes.insert(file_id, index);
            source_offsets.insert(file_id, CrossFileSourceOffsets::default());
        }
    }

    admit_called_local_composables(&mut analyzer, &root);

    let directive_states: Vec<_> = files
        .iter()
        .map(|(path, source)| {
            if config::no_inline_config(settings, path) {
                return None;
            }
            is_sfc_cross_file_target(path)
                .then(|| {
                    ProjectLintDirectives::from_sfc(
                        source.as_ref(),
                        path.to_string_lossy().as_ref(),
                    )
                })
                .flatten()
        })
        .collect();

    analyzer.rebuild_import_edges();
    let proven = nuxt_render_dirs
        .as_ref()
        .is_some_and(|dirs| nuxt_scope::admitted(&root, dirs, &analyzer));
    analyzer.admit_nuxt_render_scope_once(proven);
    let cross_file_result = analyzer.analyze();

    for diagnostic in &cross_file_result.diagnostics {
        if matches!(
            diagnostic.kind,
            CrossFileDiagnosticKind::UnusedFallthroughAttrs { .. }
                | CrossFileDiagnosticKind::InheritAttrsDisabledUnused
                | CrossFileDiagnosticKind::MultiRootMissingAttrs
        ) {
            continue;
        }
        let Some(index) = file_indexes.get(&diagnostic.primary_file).copied() else {
            continue;
        };
        let offsets = source_offsets
            .get(&diagnostic.primary_file)
            .copied()
            .unwrap_or_default();
        let (Some((path, source)), Some(result)) = (files.get(index), results.get_mut(index))
        else {
            continue;
        };
        let source_len = source.as_ref().len();
        let rule = diagnostic
            .code()
            .strip_prefix("vize:")
            .unwrap_or(diagnostic.code());
        let configured;
        let diagnostic = match setting(settings, path, rule) {
            RuleSetting::Off => continue,
            RuleSetting::Default => diagnostic,
            RuleSetting::Severity(severity) => {
                configured = CrossFileDiagnostic {
                    severity: match severity {
                        vize_linter::Severity::Error => DiagnosticSeverity::Error,
                        vize_linter::Severity::Warning => DiagnosticSeverity::Warning,
                    },
                    ..diagnostic.clone()
                };
                &configured
            }
        };
        let mut lint = cross_file_diagnostic_to_lint(diagnostic, offsets, source_len, help_level);
        if directives::admit(&directive_states, index, rule, &mut lint) {
            result.diagnostics.push(lint);
        }
    }

    component::apply(
        files,
        &analyzer,
        &file_indexes,
        &mut results,
        help_level,
        settings,
    );
    fallthrough::apply(
        files,
        &analyzer,
        &cross_file_result,
        &file_indexes,
        &source_offsets,
        &mut results,
        (help_level, settings),
    );

    for (index, result) in results.iter_mut().enumerate() {
        result.diagnostics.retain_mut(|diagnostic| {
            !matches!(diagnostic.rule_name, component::RULE | fallthrough::RULE)
                || directives::admit(&directive_states, index, diagnostic.rule_name, diagnostic)
        });
        if let Some((path, _)) = files.get(index) {
            directives::finalize(
                directive_states.get(index).and_then(Option::as_ref),
                path,
                result,
                settings,
            );
        }
        result.error_count = result
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.severity == vize_linter::Severity::Error)
            .count();
        result.warning_count = result.diagnostics.len() - result.error_count;
        result
            .diagnostics
            .sort_unstable_by_key(|diagnostic| (diagnostic.start, diagnostic.end));
    }

    let provide_inject_tree = include_tree
        .then(|| {
            cross_file_result
                .provide_inject_tree
                .as_ref()
                .map(|tree| tree.to_markdown(analyzer.registry()))
        })
        .flatten();
    let complexity_report =
        include_complexity.then(|| render_cross_file_complexity(&cross_file_result));

    CrossFileLintOutput {
        results,
        directive_states,
        provide_inject_tree,
        complexity_report,
    }
}

fn combine_cross_file_report(tree: Option<&str>, complexity: Option<&str>) -> Option<String> {
    let mut report = String::default();
    if let Some(tree) = tree {
        report.push_str(tree);
    }
    if let Some(complexity) = complexity {
        if !report.is_empty() {
            report.push('\n');
        }
        report.push_str(complexity);
    }
    (!report.is_empty()).then_some(report)
}

fn patina_cross_file_options() -> CrossFileOptions {
    CrossFileOptions::minimal()
        .with_fallthrough_attrs(true)
        .with_provide_inject(true)
        .with_unique_ids(true)
        .with_server_client_boundary(true)
        .with_reactivity_tracking(true)
        .with_race_conditions(true)
}

fn is_sfc_cross_file_target(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|extension| extension.to_str()),
        Some("vue")
    )
}

fn is_script_cross_file_target(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|extension| extension.to_str()),
        Some("js" | "mjs" | "cjs" | "ts" | "mts" | "cts" | "jsx" | "tsx")
    )
}

fn is_cross_file_target(path: &Path) -> bool {
    is_sfc_cross_file_target(path) || is_script_cross_file_target(path)
}

/// Admit only source modules reached by an actual top-level setup composable
/// call. Explicit `lint src/**/*.vue` remains closed over the runtime effect it
/// asks us to analyze without turning cross-file lint into a project-wide walk.
fn admit_called_local_composables(analyzer: &mut CrossFileAnalyzer, root: &Path) {
    let physical_root = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
    let mut attempted = vize_shared_lib::FxHashSet::default();

    loop {
        let requests: Vec<_> = analyzer
            .registry()
            .iter()
            .flat_map(|entry| {
                let importer = entry.path.clone();
                vize_semantic::facts::composable_calls(&entry.analysis)
                    .into_iter()
                    .map(move |call| (importer.clone(), call.source))
            })
            .collect();
        let mut added = false;

        for (importer, specifier) in requests {
            if !is_local_module_specifier(specifier.as_str()) {
                continue;
            }
            for candidate in logical_import_candidates(specifier.as_str(), importer.parent()) {
                let candidate = if candidate.is_absolute() {
                    candidate
                } else {
                    root.join(candidate)
                };
                if !is_script_cross_file_target(&candidate) {
                    continue;
                }
                if analyzer.registry().get_by_path(&candidate).is_some() {
                    break;
                }
                if !attempted.insert(candidate.clone()) {
                    continue;
                }
                let Ok(physical) = candidate.canonicalize() else {
                    continue;
                };
                if !physical.starts_with(&physical_root) || !physical.is_file() {
                    continue;
                }
                let Ok(source) = vize_carton::source_io::read_to_string(&candidate) else {
                    continue;
                };
                analyzer.add_file(&candidate, source.as_str());
                added = true;
                break;
            }
        }

        if !added {
            break;
        }
    }
}

fn is_local_module_specifier(specifier: &str) -> bool {
    specifier.starts_with('.') || specifier.starts_with("@/") || specifier.starts_with('/')
}

fn cross_file_diagnostic_to_lint(
    diagnostic: &CrossFileDiagnostic,
    offsets: CrossFileSourceOffsets,
    source_len: usize,
    help_level: HelpLevel,
) -> LintDiagnostic {
    let source_len = source_len as u32;
    // Legacy diagnostics leave their coordinate space unspecified. Resolve
    // their kind before mapping, so split-script offsets use both blocks.
    let script_source = cross_file_diagnostic_is_script(diagnostic);
    let map = |position| {
        if script_source {
            offsets.map_script(position)
        } else {
            position + offsets.template
        }
    };
    let start = map(diagnostic.primary_offset).min(source_len);
    let raw_end = map(diagnostic.primary_end_offset);
    let end = raw_end.max(start.saturating_add(1)).min(source_len);
    let message = cstr!("{}: {}", diagnostic.code(), diagnostic.message);
    let help = help_level.process(diagnostic.to_markdown().as_str());

    let mut lint = match diagnostic.severity {
        DiagnosticSeverity::Error => LintDiagnostic::error("cross-file", message, start, end),
        DiagnosticSeverity::Warning | DiagnosticSeverity::Info | DiagnosticSeverity::Hint => {
            LintDiagnostic::warn("cross-file", message, start, end)
        }
    };

    if let Some(help) = help {
        lint = lint.with_help(CompactString::new(help.as_str()));
    }

    lint
}

fn cross_file_diagnostic_is_script(diagnostic: &CrossFileDiagnostic) -> bool {
    match diagnostic.primary_source {
        DiagnosticSource::Script => true,
        DiagnosticSource::Template => false,
        DiagnosticSource::Unspecified => !matches!(
            diagnostic.kind,
            CrossFileDiagnosticKind::DuplicateElementId { .. }
                | CrossFileDiagnosticKind::NonUniqueIdInLoop { .. }
                | CrossFileDiagnosticKind::BrowserApiInSsr { .. }
        ),
    }
}

pub(super) fn merge_lint_result(target: &mut LintResult, mut extra: LintResult) {
    if extra.diagnostics.is_empty() {
        return;
    }

    target.error_count += extra.error_count;
    target.warning_count += extra.warning_count;
    target.diagnostics.append(&mut extra.diagnostics);
    target
        .diagnostics
        .sort_unstable_by_key(|diagnostic| (diagnostic.start, diagnostic.end));
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod effect_summary_tests;

#[cfg(test)]
mod directive_tests;
