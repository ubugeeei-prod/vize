//! NAPI bindings for type checking.
//!
//! FFI boundary code: uses std types for JavaScript interop.
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    clippy::disallowed_macros,
    reason = "N-API type-check bindings exchange std `String`s"
)]
use napi::Env;
use napi::bindgen_prelude::*;
use napi_derive::napi;

use crate::typecheck::{
    TypeCheckOptions, TypeSeverity, type_check_sfc, type_check_sfc_with_legacy_vue2,
};

/// Type check options for NAPI
#[napi(object)]
#[derive(Default)]
pub struct TypeCheckOptionsNapi {
    pub filename: Option<String>,
    pub strict: Option<bool>,
    pub include_virtual_ts: Option<bool>,
    pub check_props: Option<bool>,
    pub check_emits: Option<bool>,
    pub check_template_bindings: Option<bool>,
    pub check_reactivity: Option<bool>,
    pub check_setup_context: Option<bool>,
    pub check_invalid_exports: Option<bool>,
    pub check_fallthrough_attrs: Option<bool>,
    pub legacy_vue2: Option<bool>,
}

/// Related location for diagnostic (NAPI)
#[napi(object)]
pub struct RelatedLocationNapi {
    pub message: String,
    pub start: u32,
    pub end: u32,
    pub filename: Option<String>,
}

/// Type diagnostic for NAPI
#[napi(object)]
pub struct TypeDiagnosticNapi {
    pub severity: String,
    pub message: String,
    pub start: u32,
    pub end: u32,
    pub code: Option<String>,
    pub help: Option<String>,
    pub related: Vec<RelatedLocationNapi>,
}

/// Type check result for NAPI
#[napi(object)]
pub struct TypeCheckResultNapi {
    pub diagnostics: Vec<TypeDiagnosticNapi>,
    pub virtual_ts: Option<String>,
    pub error_count: u32,
    pub warning_count: u32,
    pub analysis_time_ms: Option<f64>,
}

/// One negotiated observer for generated virtual TypeScript.
#[napi(object, object_to_js = false)]
pub struct VirtualTsVisitorPluginNapi {
    pub name: String,
    pub version: String,
    pub fingerprint: String,
    /// Receives one serialized `VisitorEvent<"virtual-ts">` and must return an empty string.
    pub run: FunctionRef<String, String>,
}

/// Apply NAPI options to TypeCheckOptions.
fn apply_napi_options(opts: &TypeCheckOptionsNapi, check_opts: &mut TypeCheckOptions) {
    check_opts.strict = opts.strict.unwrap_or(false);
    check_opts.include_virtual_ts = opts.include_virtual_ts.unwrap_or(false);
    check_opts.check_props = opts.check_props.unwrap_or(true);
    check_opts.check_emits = opts.check_emits.unwrap_or(true);
    check_opts.check_template_bindings = opts.check_template_bindings.unwrap_or(true);
    check_opts.check_reactivity = opts.check_reactivity.unwrap_or(true);
    check_opts.check_setup_context = opts.check_setup_context.unwrap_or(true);
    check_opts.check_invalid_exports = opts.check_invalid_exports.unwrap_or(true);
    check_opts.check_fallthrough_attrs = opts.check_fallthrough_attrs.unwrap_or(true);
}

/// Perform type checking on a Vue SFC
///
/// This performs AST-based type analysis without requiring a TypeScript compiler.
/// For full type checking, use the CLI with Corsa integration.
#[napi(js_name = "typeCheck")]
pub fn type_check_napi(
    source: String,
    options: Option<TypeCheckOptionsNapi>,
) -> Result<TypeCheckResultNapi> {
    let opts = options.unwrap_or_default();
    let filename: vize_shared_lib::CompactString =
        opts.filename.as_deref().unwrap_or("anonymous.vue").into();

    let mut check_opts = TypeCheckOptions::new(filename);
    apply_napi_options(&opts, &mut check_opts);

    let result = if opts.legacy_vue2.unwrap_or(false) {
        type_check_sfc_with_legacy_vue2(&source, &check_opts)
    } else {
        type_check_sfc(&source, &check_opts)
    };

    Ok(TypeCheckResultNapi {
        diagnostics: result
            .diagnostics
            .into_iter()
            .map(|d| TypeDiagnosticNapi {
                severity: match d.severity {
                    TypeSeverity::Error => "error".to_string(),
                    TypeSeverity::Warning => "warning".to_string(),
                    TypeSeverity::Info => "info".to_string(),
                    TypeSeverity::Hint => "hint".to_string(),
                },
                message: d.message.into(),
                start: d.start,
                end: d.end,
                code: d.code.map(Into::into),
                help: d.help.map(Into::into),
                related: d
                    .related
                    .into_iter()
                    .map(|r| RelatedLocationNapi {
                        message: r.message.into(),
                        start: r.start,
                        end: r.end,
                        filename: r.filename.map(Into::into),
                    })
                    .collect(),
            })
            .collect(),
        virtual_ts: result.virtual_ts.map(Into::into),
        error_count: result.error_count as u32,
        warning_count: result.warning_count as u32,
        analysis_time_ms: result.analysis_time_ms,
    })
}

/// Type check one SFC and synchronously publish the generated virtual TypeScript
/// to explicitly registered visitor plugins.
///
/// This is a separate entrypoint so the ordinary `typeCheck` path does not
/// inspect, allocate for, or invoke JavaScript plugins when none are enabled.
#[napi(js_name = "typeCheckWithVirtualTsVisitors")]
pub fn type_check_with_virtual_ts_visitors_napi(
    env: Env,
    source: String,
    plugins: Vec<VirtualTsVisitorPluginNapi>,
    options: Option<TypeCheckOptionsNapi>,
) -> Result<TypeCheckResultNapi> {
    let mut opts = options.unwrap_or_default();
    let filename = opts
        .filename
        .clone()
        .unwrap_or_else(|| "anonymous.vue".to_owned());
    opts.include_virtual_ts = Some(true);

    let mut check_opts = TypeCheckOptions::new(filename.as_str());
    apply_napi_options(&opts, &mut check_opts);
    let result = if opts.legacy_vue2.unwrap_or(false) {
        type_check_sfc_with_legacy_vue2(&source, &check_opts)
    } else {
        type_check_sfc(&source, &check_opts)
    };

    if let Some(code) = result.virtual_ts.as_deref() {
        let mappings = result
            .virtual_ts_mappings
            .iter()
            .map(|mapping| {
                serde_json::json!({
                    "source": {
                        "start": mapping.src_range.start,
                        "end": mapping.src_range.end,
                        "encoding": "utf8",
                    },
                    "generated": {
                        "start": mapping.gen_range.start,
                        "end": mapping.gen_range.end,
                        "encoding": "utf8",
                    },
                })
            })
            .collect::<Vec<_>>();
        let event = serde_json::to_string(&serde_json::json!({
            "apiVersion": 1,
            "capability": "virtual-ts",
            "file": &filename,
            "payload": {
                "sourceFile": &filename,
                "virtualFile": format!("{filename}.ts"),
                "code": code,
                "mappings": mappings,
            },
        }))
        .map_err(|error| Error::new(Status::GenericFailure, error.to_string()))?;

        for plugin in &plugins {
            if plugin.name.trim().is_empty()
                || plugin.version.trim().is_empty()
                || plugin.fingerprint.trim().is_empty()
            {
                return Err(Error::new(
                    Status::InvalidArg,
                    "virtual TypeScript visitor identity must be non-empty".to_owned(),
                ));
            }
            let response = plugin.run.borrow_back(&env)?.call(event.clone())?;
            if !response.is_empty() {
                return Err(Error::new(
                    Status::InvalidArg,
                    format!(
                        "virtual TypeScript visitor {:?} returned a value; observers must return undefined",
                        plugin.name
                    ),
                ));
            }
        }
    }

    Ok(TypeCheckResultNapi {
        diagnostics: result
            .diagnostics
            .into_iter()
            .map(|d| TypeDiagnosticNapi {
                severity: match d.severity {
                    TypeSeverity::Error => "error".to_string(),
                    TypeSeverity::Warning => "warning".to_string(),
                    TypeSeverity::Info => "info".to_string(),
                    TypeSeverity::Hint => "hint".to_string(),
                },
                message: d.message.into(),
                start: d.start,
                end: d.end,
                code: d.code.map(Into::into),
                help: d.help.map(Into::into),
                related: d
                    .related
                    .into_iter()
                    .map(|r| RelatedLocationNapi {
                        message: r.message.into(),
                        start: r.start,
                        end: r.end,
                        filename: r.filename.map(Into::into),
                    })
                    .collect(),
            })
            .collect(),
        virtual_ts: result.virtual_ts.map(Into::into),
        error_count: result.error_count as u32,
        warning_count: result.warning_count as u32,
        analysis_time_ms: result.analysis_time_ms,
    })
}

/// Declaration generation options for NAPI
#[napi(object)]
#[derive(Default)]
pub struct DeclarationOptionsNapi {
    pub filename: Option<String>,
}

/// Declaration generation result for NAPI
#[napi(object)]
pub struct DeclarationResultNapi {
    pub code: String,
}

/// Generate a Vue SFC `.d.ts` declaration from Croquis analysis.
#[napi(js_name = "generateDeclaration")]
pub fn generate_declaration_napi(
    source: String,
    options: Option<DeclarationOptionsNapi>,
) -> Result<DeclarationResultNapi> {
    use vize_compiler_sfc::{
        SfcDescriptor, SfcParseOptions,
        croquis::{SfcCroquisOptions, analyze_sfc_descriptor},
        parse_sfc,
    };
    use vize_semantic::Croquis;
    use vize_semantic::declaration_ts::{
        generate_declaration_ts, generate_declaration_ts_with_split_scripts,
    };

    let opts = options.unwrap_or_default();
    let filename = opts.filename.unwrap_or_else(|| "anonymous.vue".to_string());
    let descriptor = parse_sfc(
        &source,
        SfcParseOptions {
            filename: filename.as_str().into(),
            ..Default::default()
        },
    )
    .map_err(|error| Error::new(Status::GenericFailure, error.message.to_string()))?;

    enum DeclarationScript<'a> {
        None,
        Single(&'a str),
        Split { plain: &'a str, setup: &'a str },
    }

    fn analyze_descriptor<'a>(
        descriptor: &'a SfcDescriptor<'a>,
    ) -> (Croquis, DeclarationScript<'a>) {
        let summary =
            analyze_sfc_descriptor(descriptor, None, SfcCroquisOptions::for_declaration());
        match (descriptor.script.as_ref(), descriptor.script_setup.as_ref()) {
            (Some(script), Some(script_setup)) => (
                summary,
                DeclarationScript::Split {
                    plain: script.content.as_ref(),
                    setup: script_setup.content.as_ref(),
                },
            ),
            (Some(script), None) => (summary, DeclarationScript::Single(script.content.as_ref())),
            (None, Some(script_setup)) => (
                summary,
                DeclarationScript::Single(script_setup.content.as_ref()),
            ),
            (None, None) => (summary, DeclarationScript::None),
        }
    }

    let (summary, script_content) = analyze_descriptor(&descriptor);
    let output = match script_content {
        DeclarationScript::None => generate_declaration_ts(&summary, None),
        DeclarationScript::Single(script) => generate_declaration_ts(&summary, Some(script)),
        DeclarationScript::Split { plain, setup } => {
            generate_declaration_ts_with_split_scripts(&summary, plain, setup)
        }
    };

    Ok(DeclarationResultNapi {
        code: output.content.into(),
    })
}

/// Type check capabilities info
#[napi(object)]
pub struct TypeCheckCapabilityNapi {
    pub name: String,
    pub description: String,
    pub severity: String,
}

/// Type check capabilities result
#[napi(object)]
pub struct TypeCheckCapabilitiesNapi {
    pub mode: String,
    pub description: String,
    pub checks: Vec<TypeCheckCapabilityNapi>,
    pub notes: Vec<String>,
}

/// Get type checking capabilities info
#[napi(js_name = "getTypeCheckCapabilities")]
pub fn get_type_check_capabilities_napi() -> TypeCheckCapabilitiesNapi {
    TypeCheckCapabilitiesNapi {
        mode: "ast-based".to_string(),
        description: "AST-based type analysis (no TypeScript compiler required)".to_string(),
        checks: vec![
            TypeCheckCapabilityNapi {
                name: "untyped-props".to_string(),
                description: "Detects props without type definitions".to_string(),
                severity: "warning".to_string(),
            },
            TypeCheckCapabilityNapi {
                name: "untyped-emits".to_string(),
                description: "Detects emits without type definitions".to_string(),
                severity: "warning".to_string(),
            },
            TypeCheckCapabilityNapi {
                name: "undefined-binding".to_string(),
                description: "Detects undefined template bindings".to_string(),
                severity: "error".to_string(),
            },
            TypeCheckCapabilityNapi {
                name: "reactivity-loss".to_string(),
                description:
                    "Detects patterns that lose reactivity (destructuring, spreading, reassigning)"
                        .to_string(),
                severity: "warning".to_string(),
            },
            TypeCheckCapabilityNapi {
                name: "setup-context-violation".to_string(),
                description: "Detects Vue APIs called outside setup context (CSRP, memory leaks)"
                    .to_string(),
                severity: "warning/error".to_string(),
            },
            TypeCheckCapabilityNapi {
                name: "invalid-export".to_string(),
                description: "Detects invalid value exports from <script setup>".to_string(),
                severity: "error".to_string(),
            },
            TypeCheckCapabilityNapi {
                name: "fallthrough-attrs".to_string(),
                description: "Detects multi-root components that may lose fallthrough attributes"
                    .to_string(),
                severity: "warning".to_string(),
            },
        ],
        notes: vec![
            "For full TypeScript type checking, use the CLI with Corsa integration".to_string(),
            "AST-based analysis catches common issues without external dependencies".to_string(),
        ],
    }
}

/// Batch type check result for NAPI
#[napi(object)]
pub struct BatchTypeCheckResultNapi {
    pub files_checked: u32,
    pub files_with_errors: u32,
    pub total_errors: u32,
    pub total_warnings: u32,
    pub time_ms: f64,
}

/// Batch type check SFC files matching a glob pattern (native multithreading)
#[napi(js_name = "typeCheckBatch")]
pub fn type_check_batch_napi(
    pattern: String,
    options: Option<TypeCheckOptionsNapi>,
) -> Result<BatchTypeCheckResultNapi> {
    use glob::glob;
    use rayon::prelude::*;
    use std::fs;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::Instant;

    let opts = options.unwrap_or_default();

    // Collect files matching the pattern
    let files: Vec<_> = glob(&pattern)
        .map_err(|e| {
            Error::new(
                Status::GenericFailure,
                format!("Invalid glob pattern: {}", e),
            )
        })?
        .filter_map(|entry| entry.ok())
        .filter(|path| path.extension().is_some_and(|ext| ext == "vue"))
        .collect();

    if files.is_empty() {
        return Ok(BatchTypeCheckResultNapi {
            files_checked: 0,
            files_with_errors: 0,
            total_errors: 0,
            total_warnings: 0,
            time_ms: 0.0,
        });
    }

    let files_checked = AtomicUsize::new(0);
    let files_with_errors = AtomicUsize::new(0);
    let total_errors = AtomicUsize::new(0);
    let total_warnings = AtomicUsize::new(0);

    let start = Instant::now();

    // Type check files in parallel using rayon
    files.par_iter().for_each(|path| {
        let source = match fs::read_to_string(path) {
            Ok(s) => s,
            Err(_) => return,
        };

        let filename: vize_shared_lib::CompactString = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("anonymous.vue")
            .into();

        let mut check_opts = TypeCheckOptions::new(filename);
        apply_napi_options(&opts, &mut check_opts);
        check_opts.include_virtual_ts = false; // Don't generate virtual TS for batch

        let result = if opts.legacy_vue2.unwrap_or(false) {
            type_check_sfc_with_legacy_vue2(&source, &check_opts)
        } else {
            type_check_sfc(&source, &check_opts)
        };

        files_checked.fetch_add(1, Ordering::Relaxed);
        if result.error_count > 0 {
            files_with_errors.fetch_add(1, Ordering::Relaxed);
        }
        total_errors.fetch_add(result.error_count, Ordering::Relaxed);
        total_warnings.fetch_add(result.warning_count, Ordering::Relaxed);
    });

    let elapsed = start.elapsed();

    Ok(BatchTypeCheckResultNapi {
        files_checked: files_checked.load(Ordering::Relaxed) as u32,
        files_with_errors: files_with_errors.load(Ordering::Relaxed) as u32,
        total_errors: total_errors.load(Ordering::Relaxed) as u32,
        total_warnings: total_warnings.load(Ordering::Relaxed) as u32,
        time_ms: elapsed.as_secs_f64() * 1000.0,
    })
}
