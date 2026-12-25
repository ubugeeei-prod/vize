use super::{
    LintResult, Linter, PendingLintResult,
    corsa_session::{CorsaTypeAwareSession, DocumentQuery, TypeProbe},
    corsa_session_pool::CorsaSessionKey,
};
use corsa::utils::{
    is_any_like_type_texts, is_promise_like_type_texts, is_unknown_like_type_texts,
};
use vize_compiler_sfc::SfcDescriptor;
use vize_linter_rule::diagnostic::LintDiagnostic;
use vize_shared_lib::{String, ToCompactString, profile};

pub(in crate::linter) enum TypeAwareFailure {
    ProjectConfiguration { message: String, report: bool },
    Runtime(String),
    Query(String),
}

pub(in crate::linter) mod document;
mod driver;
pub(in crate::linter) use driver::{PreparedSfc, prepare_with_descriptor};
mod expression_bindings;
mod markers;
mod options_prop_shape;
mod parsing;
pub(in crate::linter) mod plain_module;
#[cfg(test)]
mod public_expression_tests;
mod reactivity_loss;
mod relative_imports;
mod rule_queries;
#[cfg(test)]
mod runtime_failure_tests;
mod script_options;
#[cfg(test)]
mod slot_binding_tests;
mod source_path;
mod strict_boolean;
#[cfg(test)]
mod template_component_tests;
mod template_queries;
mod typescript_eslint;
#[cfg(test)]
mod unsafe_template_tests;

#[cfg(test)]
mod plain_module_tests;
#[cfg(test)]
mod session_pool_tests;
#[cfg(test)]
mod template_globals_tests;
#[cfg(test)]
mod tests;

const RULE_REQUIRE_TYPED_PROPS: &str = "type/require-typed-props";
const RULE_REQUIRE_TYPED_EMITS: &str = "type/require-typed-emits";
const RULE_NO_FLOATING_PROMISES: &str = "type/no-floating-promises";
const RULE_NO_UNSAFE_TEMPLATE_BINDING: &str = "type/no-unsafe-template-binding";
const RULE_STRICT_BOOLEAN: &str = "type/strict-boolean-expressions";
const RULE_NO_REACTIVITY_LOSS: &str = "type/no-reactivity-loss";

/// The rules [`plain_module`] runs on a plain TypeScript module.
pub(super) const PLAIN_MODULE_RULES: &[&str] =
    &[RULE_NO_FLOATING_PROMISES, RULE_NO_REACTIVITY_LOSS];

pub(crate) const TYPE_AWARE_RULES: &[&str] = &[
    RULE_REQUIRE_TYPED_PROPS,
    RULE_REQUIRE_TYPED_EMITS,
    RULE_NO_FLOATING_PROMISES,
    RULE_NO_UNSAFE_TEMPLATE_BINDING,
    RULE_NO_REACTIVITY_LOSS,
    RULE_STRICT_BOOLEAN,
];

pub(crate) fn has_active_type_aware_rules(linter: &Linter) -> bool {
    if !linter.type_aware_enabled {
        return false;
    }

    TYPE_AWARE_RULES
        .iter()
        .copied()
        .any(|rule_name| linter.registry.has_rule(rule_name) && linter.is_rule_enabled(rule_name))
        || typescript_eslint::is_active(linter)
}

#[cfg(test)]
pub(crate) fn lint_sfc_with_corsa(linter: &Linter, source: &str, filename: &str) -> LintResult {
    let descriptor = profile!(
        "patina.type_aware.parse_sfc",
        super::script_rules::parse_sfc_for_lint(source, filename)
    )
    .ok();

    lint_sfc_with_corsa_descriptor(linter, source, filename, descriptor.as_ref(), false)
        .into_public()
}

pub(crate) fn lint_sfc_with_corsa_descriptor<'a>(
    linter: &Linter,
    source: &'a str,
    filename: &str,
    descriptor: Option<&'a SfcDescriptor<'a>>,
    derived: bool,
) -> PendingLintResult {
    let mut result = match descriptor {
        Some(descriptor) => profile!(
            "patina.type_aware.driver",
            driver::lint_with_descriptor(linter, source, filename, descriptor, derived)
        ),
        None => {
            if let Some((content, byte_offset)) = super::engine::extract_template_fast(source) {
                let mut fallback = profile!(
                    "patina.type_aware.fallback_template_lint",
                    linter.lint_template_pending(&content, filename)
                );
                // Preserve the historical bare-template help pass without
                // erasing origin before the containing SFC's final filter.
                if linter.help_level != vize_linter_rule::diagnostic::HelpLevel::Full {
                    fallback.diagnostics.map_payloads(|diagnostic| {
                        diagnostic.help = diagnostic
                            .help
                            .take()
                            .and_then(|help| linter.help_level.process(help.as_str()));
                    });
                }
                if byte_offset > 0 {
                    fallback.diagnostics.map_payloads(|diag| {
                        diag.start += byte_offset;
                        diag.end += byte_offset;
                        for label in &mut diag.labels {
                            label.start += byte_offset;
                            label.end += byte_offset;
                        }
                    });
                }
                fallback
            } else {
                LintResult {
                    filename: filename.to_compact_string(),
                    diagnostics: Vec::new(),
                    error_count: 0,
                    warning_count: 0,
                }
                .into()
            }
        }
    };

    super::severity::apply_severity_overrides(&mut result, &linter.severity_overrides);
    result.filename = filename.to_compact_string();
    result
}

pub(super) fn push_warning(result: &mut LintResult, diagnostic: LintDiagnostic) {
    result.warning_count += 1;
    result.diagnostics.push(diagnostic);
}

/// Push a warning whose ranges are in croquis' script-analysis frame, moved
/// into the file through [`ScriptFrame`](vize_linter_rule::script_frame::ScriptFrame)
/// (FP-1). A range the frame cannot locate is not reported; a debug build
/// treats it as a caller bug.
pub(super) fn push_script_warning(
    result: &mut LintResult,
    descriptor: &vize_compiler_sfc::SfcDescriptor<'_>,
    diagnostic: LintDiagnostic,
) {
    let reframed = vize_linter_rule::script_frame::ScriptFrame::for_lint(descriptor)
        .and_then(|frame| frame.reframe(&diagnostic));
    match reframed {
        Some(reframed) => push_warning(result, reframed),
        None => debug_assert!(
            false,
            "{}: a script-analysis range needs an SFC script block that contains it",
            diagnostic.rule_name
        ),
    }
}

pub(super) fn with_corsa_session<T>(
    linter: &Linter,
    filename: &str,
    f: impl FnOnce(&mut CorsaTypeAwareSession) -> Result<T, String>,
) -> Result<T, TypeAwareFailure> {
    let project_root = super::corsa_session::resolve_project_root(filename);
    let tsconfig = {
        let mut ownership = linter.type_aware_project_ownership.lock().map_err(|_| {
            TypeAwareFailure::Runtime(
                "Failed to lock type-aware project ownership".to_compact_string(),
            )
        })?;
        super::corsa_session::effective_tsconfig_for_source(
            filename,
            linter.type_aware_tsconfig.as_deref(),
            &mut ownership,
        )
    };
    if let Some(tsconfig) = tsconfig.as_ref() {
        let configuration_error = {
            let mut configs = linter.type_aware_project_configs.lock().map_err(|_| {
                TypeAwareFailure::Runtime(
                    "Failed to lock type-aware project configurations".to_compact_string(),
                )
            })?;
            configs
                .entry(tsconfig.clone())
                .or_insert_with(|| {
                    super::corsa_session::validate_tsconfig(&project_root, tsconfig).err()
                })
                .clone()
        };
        if let Some(message) = configuration_error {
            let report = linter
                .reported_type_aware_project_configs
                .lock()
                .map_err(|_| {
                    TypeAwareFailure::Runtime(
                        "Failed to lock reported type-aware project configurations"
                            .to_compact_string(),
                    )
                })?
                .insert(tsconfig.clone());
            return Err(TypeAwareFailure::ProjectConfiguration { message, report });
        }
    }

    let key = CorsaSessionKey {
        project_root,
        tsconfig: tsconfig.clone(),
    };
    let corsa_path = linter.corsa_path.clone();
    let spawn_tsconfig = tsconfig.clone();
    let mut queried = false;
    linter
        .native_corsa
        .with_session(
            key,
            || {
                profile!(
                    "patina.type_aware.corsa.new_session",
                    CorsaTypeAwareSession::new_with_corsa_path(
                        filename,
                        corsa_path.as_deref(),
                        spawn_tsconfig.clone(),
                    )
                )
            },
            |session| {
                debug_assert!(session.matches_source_file(filename, tsconfig.as_deref()));
                queried = true;
                profile!("patina.type_aware.corsa.session_work", f(session))
                    .map_err(|error| session.query_error(&error))
            },
        )
        .map_err(|error| {
            if queried {
                TypeAwareFailure::Query(error)
            } else {
                TypeAwareFailure::Runtime(error)
            }
        })
}

pub(super) fn push_type_aware_failure(result: &mut LintResult, failure: TypeAwareFailure) {
    match failure {
        TypeAwareFailure::ProjectConfiguration {
            message,
            report: true,
        } => {
            result.error_count += 1;
            result.diagnostics.push(
                LintDiagnostic::error("type/project-configuration", message, 0, 0).with_help(
                    "Generate or repair the referenced TypeScript configuration before running type-aware lint.",
                ),
            );
        }
        TypeAwareFailure::ProjectConfiguration { report: false, .. } => {}
        TypeAwareFailure::Query(error) => {
            result.error_count += 1;
            result.diagnostics.push(
                LintDiagnostic::error("type/corsa-runtime", error, 0, 0).with_help(
                    "Type-aware lint could not complete with the selected native runtime. Use a compatible runtime or configure `typeChecker.corsaPath`, `CORSA_PATH`, or `TSGO_PATH` to its executable.",
                ),
            );
        }
        TypeAwareFailure::Runtime(error) => {
            result.error_count += 1;
            result.diagnostics.push(
                LintDiagnostic::error("type/corsa-runtime", error, 0, 0).with_help(
                    "Requested type-aware lint could not initialize its native runtime. Check the reported failure, install a compatible native TypeScript runtime, or configure `typeChecker.corsaPath`, `CORSA_PATH`, or `TSGO_PATH` to its executable.",
                ),
            );
        }
    }
}

pub(super) fn should_warn_for_prop_access(probe: Option<&TypeProbe>) -> bool {
    let Some(probe) = probe else {
        return true;
    };
    if probe.type_texts.is_empty() {
        return true;
    }
    is_any_like_type_texts(&probe.type_texts) || is_unknown_like_type_texts(&probe.type_texts)
}

pub(super) fn should_warn_for_emit_validator(probe: Option<&TypeProbe>) -> bool {
    let Some(probe) = probe else {
        return true;
    };
    if probe.call_signatures.is_empty() {
        return true;
    }
    probe.call_signatures.iter().any(|signature| {
        signature.iter().any(|parameter_type| {
            parameter_type.is_empty()
                || is_any_like_type_texts(parameter_type)
                || is_unknown_like_type_texts(parameter_type)
        })
    })
}

pub(super) fn has_promise_like_return(probe: &TypeProbe) -> bool {
    let no_properties: &[vize_shared_lib::CompactString] = &[];
    probe.return_types.iter().any(|return_type| {
        !return_type.is_empty() && is_promise_like_type_texts(return_type, no_properties)
    })
}

pub(super) fn has_unsafe_template_type(probe: Option<&TypeProbe>) -> bool {
    let Some(probe) = probe else {
        return false;
    };
    !probe.type_texts.is_empty()
        && (is_any_like_type_texts(&probe.type_texts)
            || is_unknown_like_type_texts(&probe.type_texts))
}

pub(super) fn should_warn_for_reactivity_loss(probe: Option<&TypeProbe>) -> bool {
    let Some(probe) = probe else {
        return true;
    };
    if probe.type_texts.is_empty() {
        return true;
    }
    if is_any_like_type_texts(&probe.type_texts) || is_unknown_like_type_texts(&probe.type_texts) {
        return true;
    }
    !has_reactive_wrapper_type(probe)
}

fn has_reactive_wrapper_type(probe: &TypeProbe) -> bool {
    probe
        .type_texts
        .iter()
        .any(|text| is_reactive_wrapper_type_text(text.as_str()))
}

fn is_reactive_wrapper_type_text(text: &str) -> bool {
    text.contains("Ref<")
        || text.contains("Ref <")
        || text.contains("ComputedRef<")
        || text.contains("ComputedRef <")
        || text.contains("WritableComputedRef<")
        || text.contains("WritableComputedRef <")
        || text.contains("ShallowRef<")
        || text.contains("ShallowRef <")
        || text.contains("ModelRef<")
        || text.contains("ModelRef <")
}
