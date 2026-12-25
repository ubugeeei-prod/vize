//! NAPI bindings for Vue SFC linting.
//!
//! Provides the `lint` function for linting Vue SFC files
//! with native multithreading and .gitignore awareness.
//!
//! FFI boundary code: uses std types for JavaScript interop.
#![expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
#![expect(clippy::disallowed_methods, reason = "serde_json keys are std String")]
#![expect(clippy::disallowed_macros, reason = "serde_json keys are std String")]

use napi::bindgen_prelude::{Error, Result, Status};
use napi_derive::napi;
use rayon::prelude::{IntoParallelRefIterator, ParallelIterator};
use serde_json::{Value, json};
use vize_linter::Severity;
use vize_shared_lib::append;

use super::lint_fix::{lint_file_with_optional_fix, lint_source};
mod empty_result;
mod file_collection;
mod lint_options;
mod oxlint_html;
mod oxlint_html_binding;
mod oxlint_tsrx_binding;
mod rule_metadata;
use lint_options::{
    LintOptionsNapi, LintResultNapi, PatinaLintOptionsNapi, configure_patina_attribute_ignore,
    configure_patina_event_ignore, configure_patina_rule_options, configure_type_aware_lint,
    create_patina_linter, patina_help_level_from_option, patina_locale_from_option,
    patina_preset_from_option, validate_attribute_hyphenation_ignore,
    validate_attribute_hyphenation_ignore_tags, validate_event_hyphenation_ignore,
};
pub use oxlint_html_binding::dto::{
    OxlintHtmlCompleted, OxlintHtmlDiagnostic, OxlintHtmlFile, OxlintHtmlLabel, OxlintHtmlOptions,
    OxlintHtmlOriginal, OxlintHtmlOutcome, OxlintHtmlPresentation, OxlintHtmlProjection,
    OxlintHtmlRefusal, OxlintHtmlRule, OxlintHtmlSettings, OxlintHtmlSource,
};
pub use oxlint_html_binding::lint_oxlint_html;
pub use oxlint_tsrx_binding::{OxlintTsrxOptions, OxlintTsrxSelection, select_oxlint_tsrx};
use rule_metadata::collect_patina_rule_metadata;

fn create_position_object(line: u32, column: u32, offset: u32) -> Value {
    json!({
        "line": line,
        "column": column,
        "offset": offset,
    })
}

fn create_location_object(
    start_line: u32,
    start_column: u32,
    start_offset: u32,
    end_line: u32,
    end_column: u32,
    end_offset: u32,
) -> Value {
    json!({
        "start": create_position_object(start_line, start_column, start_offset),
        "end": create_position_object(end_line, end_column, end_offset),
    })
}

/// Lint a single Vue SFC with Patina and return structured diagnostics.
#[napi(js_name = "lintPatinaSfc")]
pub fn lint_patina_sfc(source: String, options: Option<PatinaLintOptionsNapi>) -> Result<Value> {
    use vize_linter::{LspEmitter, Severity};

    let opts = options.unwrap_or_default();
    let filename = opts.filename.unwrap_or_else(|| "anonymous.vue".to_string());
    let vue_version = opts
        .vue_version
        .as_deref()
        .map(vize_shared_lib::config::VueVersion::from_config_str)
        .transpose()
        .map_err(|error| Error::new(Status::InvalidArg, error.to_string()))?;
    let locale = patina_locale_from_option(opts.locale.as_deref());
    let help_level = patina_help_level_from_option(opts.help_level.as_deref());
    let preset = patina_preset_from_option(opts.preset.as_deref());
    let component_casing = opts.component_name_in_template_casing.as_deref();
    let event_casing = opts.custom_event_name_casing.as_deref();
    let include_fixes = opts.include_fixes.unwrap_or(false);
    let no_mutating_props = opts.no_mutating_props;
    let define_macros_order = opts.define_macros_order;
    let sfc_element_order = opts.sfc_element_order;
    let html_self_closing = opts.html_self_closing;
    let v_on_event_hyphenation = opts.v_on_event_hyphenation.as_deref();
    let attribute_hyphenation = opts.attribute_hyphenation.as_deref();
    let rule_options = opts
        .rule_options_json
        .as_deref()
        .map(serde_json::from_str::<vize_shared_lib::config::ConfigLintRuleOptions>)
        .transpose()
        .map_err(|error| {
            Error::new(
                Status::InvalidArg,
                format!("Invalid Patina rule options: {error}"),
            )
        })?;
    let (event_ignore, event_autofix) = if rule_options
        .as_ref()
        .is_some_and(|options| options.v_on_event_hyphenation_options().is_some())
    {
        // Canonical JSON owns the complete rule policy, including {} resets.
        (None, None)
    } else {
        let ignore = opts.v_on_event_hyphenation_ignore.as_deref();
        if let Some(ignore) = ignore {
            validate_event_hyphenation_ignore(ignore)
                .map_err(|message| Error::new(Status::InvalidArg, message.to_owned()))?;
        }
        (ignore, opts.v_on_event_hyphenation_autofix)
    };
    let attribute_hyphenation_ignore = if rule_options
        .as_ref()
        .is_some_and(|options| options.attribute_hyphenation().is_some())
    {
        // Canonical JSON owns the whole attribute policy, including custom-list resets.
        None
    } else {
        let ignore = opts.attribute_hyphenation_ignore.as_deref();
        if let Some(ignore) = ignore {
            validate_attribute_hyphenation_ignore(attribute_hyphenation, ignore)
                .map_err(|message| Error::new(Status::InvalidArg, message.to_owned()))?;
        }
        ignore
    };
    let attribute_hyphenation_ignore_tags = if rule_options
        .as_ref()
        .is_some_and(|options| options.attribute_hyphenation().is_some())
    {
        None
    } else {
        let tags = opts.attribute_hyphenation_ignore_tags.as_deref();
        if let Some(tags) = tags {
            validate_attribute_hyphenation_ignore_tags(attribute_hyphenation, tags)
                .map_err(|message| Error::new(Status::InvalidArg, message.to_owned()))?;
        }
        tags
    };
    let define_macros_order = if rule_options
        .as_ref()
        .is_some_and(|options| options.define_macros_order().is_some())
    {
        // The shared JSON policy owns this rule, including an explicit {} reset.
        None
    } else {
        if let Some(options) = define_macros_order.as_ref() {
            options
                .validate()
                .map_err(|message| Error::new(Status::InvalidArg, message.to_owned()))?;
        }
        define_macros_order
    };
    let enabled_rules = opts
        .enabled_rules
        .map(|rules| rules.into_iter().map(Into::into).collect());
    let linter = configure_patina_rule_options(
        configure_type_aware_lint(
            create_patina_linter(preset)
                .with_vue_version(vue_version)
                .with_locale(locale)
                .with_help_level(help_level),
            opts.type_aware,
            opts.corsa_path,
        )
        .with_enabled_rules(enabled_rules),
        component_casing,
        event_casing,
        no_mutating_props,
        define_macros_order,
        sfc_element_order,
        html_self_closing,
        v_on_event_hyphenation,
        attribute_hyphenation,
    );
    let linter =
        configure_patina_event_ignore(linter, v_on_event_hyphenation, event_ignore, event_autofix);
    let linter = configure_patina_attribute_ignore(
        linter,
        attribute_hyphenation,
        attribute_hyphenation_ignore,
        attribute_hyphenation_ignore_tags,
    );
    let linter = match rule_options.as_ref() {
        Some(options) => linter.with_config_rule_options(options),
        None => linter,
    };
    let linter = if opts.run_scoped_type_sources.unwrap_or(false) {
        static RUN_TYPE_SOURCES: std::sync::OnceLock<vize_linter::SharedTypeSources> =
            std::sync::OnceLock::new();
        linter.with_shared_type_sources(
            RUN_TYPE_SOURCES.get_or_init(vize_linter::SharedTypeSources::for_current_dir),
        )
    } else {
        linter
    };
    let result = lint_source(&linter, &source, &filename);
    let lsp_diagnostics = LspEmitter::to_lsp_diagnostics_with_source(&result, &source);

    if result.diagnostics.len() != lsp_diagnostics.len() {
        return Err(Error::new(
            Status::GenericFailure,
            "Patina diagnostic conversion produced mismatched location metadata".to_string(),
        ));
    }

    let result_filename: &str = result.filename.as_ref();
    let diagnostics: Vec<_> = result
        .diagnostics
        .iter()
        .zip(lsp_diagnostics.iter())
        .map(|(diagnostic, lsp)| {
            let message: &str = diagnostic.message.as_ref();
            let help = diagnostic
                .help
                .as_ref()
                .map_or(Value::Null, |help| json!(help.as_ref() as &str));

            let mut value = json!({
                "rule": diagnostic.rule_name,
                "severity": match diagnostic.severity {
                Severity::Error => "error",
                Severity::Warning => "warning",
            },
                "message": message,
                "location": create_location_object(
                    lsp.range.start.line + 1,
                    lsp.range.start.character + 1,
                    diagnostic.start,
                    lsp.range.end.line + 1,
                    lsp.range.end.character + 1,
                    diagnostic.end,
                ),
                "help": help,
            });
            if include_fixes {
                value["fix"] = diagnostic.fix.as_ref().map_or(Value::Null, |fix| {
                    json!({
                        "message": fix.message,
                        "edits": fix.edits.iter().map(|edit| json!({
                            "start": edit.start,
                            "end": edit.end,
                            "newText": edit.new_text,
                        })).collect::<Vec<_>>(),
                    })
                });
            }
            value
        })
        .collect();

    Ok(json!({
        "filename": result_filename,
        "errorCount": result.error_count as u32,
        "warningCount": result.warning_count as u32,
        "diagnostics": diagnostics,
    }))
}

/// Get Patina's currently registered rule metadata.
#[napi(js_name = "getPatinaRules")]
pub fn get_patina_rules() -> Result<Value> {
    let rule_metadata = collect_patina_rule_metadata();
    Ok(json!(
        rule_metadata
            .iter()
            .map(|rule| json!({
                "name": rule.name,
                "description": rule.description,
                "category": rule.category,
                "fixable": rule.fixable,
                "defaultSeverity": rule.default_severity,
                "presets": rule.presets,
                "plainScripts": vize_linter::rule_runs_on_plain_scripts(rule.name),
            }))
            .collect::<Vec<_>>()
    ))
}

/// Lint Vue SFC files matching patterns (native multithreading, .gitignore-aware)
#[napi]
pub fn lint(patterns: Vec<String>, options: Option<LintOptionsNapi>) -> Result<LintResultNapi> {
    use std::time::Instant;
    use vize_linter::{HelpLevel, OutputFormat, format_results, format_summary};

    let opts = options.unwrap_or_default();
    let start = Instant::now();
    let format = opts
        .format
        .as_deref()
        .and_then(OutputFormat::parse)
        .unwrap_or(OutputFormat::Text);

    let files = file_collection::collect_lint_files(&patterns);

    if files.is_empty() {
        return Ok(LintResultNapi {
            output: empty_result::format_empty_lint_output(&patterns, format),
            error_count: 0,
            warning_count: 0,
            file_count: 0,
            time_ms: start.elapsed().as_secs_f64() * 1000.0,
        });
    }

    let help_level = match opts.help_level.as_deref() {
        Some("none") => HelpLevel::None,
        Some("short") => HelpLevel::Short,
        _ => HelpLevel::Full,
    };
    let preset = patina_preset_from_option(opts.preset.as_deref());
    let linter = configure_type_aware_lint(
        create_patina_linter(preset).with_help_level(help_level),
        opts.type_aware,
        opts.corsa_path,
    );
    // Lint all files in parallel and collect results
    let should_fix = opts.fix.unwrap_or(false);
    let quiet = opts.quiet.unwrap_or(false);
    let mut results: Vec<_> = files
        .par_iter()
        .filter_map(|path| lint_file_with_optional_fix(&linter, path, should_fix))
        .collect();
    if quiet {
        for (_, _, result) in &mut results {
            result
                .diagnostics
                .retain(|diagnostic| diagnostic.severity == Severity::Error);
            result.error_count = result.diagnostics.len();
            result.warning_count = 0;
        }
    }
    let total_errors: usize = results
        .iter()
        .map(|(_, _, result)| result.error_count)
        .sum();
    let total_warnings: usize = results
        .iter()
        .map(|(_, _, result)| result.warning_count)
        .sum();

    // Format output
    let mut output = vize_shared_lib::CompactString::default();
    {
        let lint_results: Vec<_> = results.iter().map(|(_, _, r)| r).cloned().collect();
        let sources: Vec<_> = results
            .iter()
            .map(|(f, s, _)| {
                (
                    vize_shared_lib::CompactString::from(f.as_str()),
                    vize_shared_lib::CompactString::from(s.as_str()),
                )
            })
            .collect();

        let formatted = format_results(&lint_results, &sources, format);
        if !formatted.trim().is_empty() {
            output.push_str(&formatted);
        }
    }

    let elapsed = start.elapsed();
    if format == OutputFormat::Text {
        append!(
            output,
            "\n{}\n",
            format_summary(total_errors, total_warnings, files.len())
        );
        append!(output, "Linted {} files in {:.4?}", files.len(), elapsed);
    }

    Ok(LintResultNapi {
        output: output.into(),
        error_count: total_errors as u32,
        warning_count: total_warnings as u32,
        file_count: files.len() as u32,
        time_ms: elapsed.as_secs_f64() * 1000.0,
    })
}

#[cfg(test)]
mod tests;
