//! The native half of `@vizejs/plugin-sdk/testing`.
//!
//! A test harness runs plugin rules through the same pipeline as `vize lint`
//! without a sidecar process: the plan is verified and planned natively, each
//! document is lowered once to the same record batches, the host's own lint
//! runtime (`pluginToolsModule`) runs the rules in the calling JS process, and
//! the answer maps back to authored spans here. Many documents cross in one
//! request.
#![expect(clippy::disallowed_types, reason = "N-API strings are std String")]

use napi::bindgen_prelude::{Error, Result, Status};
use napi_derive::napi;
use serde_json::{Value, json};
use vize_carton::config::plugin_plan::verify_plugin_plan;
use vize_linter::plugin_batch::lint::{LoweredDocument, PluginLintJobs};
use vize_linter::{LintDiagnostic, Severity};
use vize_shared_lib::config::LintRuleSeverity;
use vize_shared_lib::{FxHashMap, cstr};

/// One document a harness lints.
#[napi(object)]
pub struct HarnessDocumentNapi {
    pub filename: String,
    pub source: String,
}

/// Plugin rules of one resolved plan, linting documents in batches.
#[napi(js_name = "PluginLintHarness")]
pub struct PluginLintHarnessNapi {
    jobs: Option<PluginLintJobs>,
    lowered: Vec<LoweredDocument>,
}

#[napi]
impl PluginLintHarnessNapi {
    /// Verify `plan` (canonical JSON) against `digest` and plan the rules
    /// `levels` (a JSON object of public rule IDs to `off`, `warn` or
    /// `error`) configures. Throws `[plugin/<code>]` refusals.
    #[napi(constructor)]
    pub fn new(plan: String, digest: String, levels: String) -> Result<Self> {
        let value: Value = serde_json::from_str(&plan).map_err(invalid)?;
        let verified = verify_plugin_plan(&value, Some(&digest)).map_err(invalid)?;
        let levels: FxHashMap<String, String> = serde_json::from_str(&levels).map_err(invalid)?;
        let mut severities = FxHashMap::default();
        for (rule, level) in levels {
            let severity = match level.as_str() {
                "off" => LintRuleSeverity::Off,
                "warn" => LintRuleSeverity::Warn,
                "error" => LintRuleSeverity::Error,
                _ => return Err(invalid(cstr!("{rule}: level must be off, warn or error"))),
            };
            severities.insert(vize_shared_lib::String::from(rule.as_str()), severity);
        }
        let jobs = PluginLintJobs::plan(&verified, &severities, "lint").map_err(invalid)?;
        Ok(Self {
            jobs,
            lowered: Vec::new(),
        })
    }

    /// Lower `documents` and return the one lint request for all of them,
    /// or `null` when no rule crosses into JavaScript.
    #[napi]
    pub fn request(&mut self, documents: Vec<HarnessDocumentNapi>) -> Result<Option<String>> {
        self.lowered.clear();
        let Some(jobs) = &self.jobs else {
            return Ok(None);
        };
        for document in documents {
            match jobs
                .lower(&document.source, &document.filename)
                .map_err(invalid)?
            {
                Some(lowered) => self.lowered.push(lowered),
                None => {
                    return Err(invalid(cstr!(
                        "{}: plugin records cannot represent this template",
                        document.filename
                    )));
                }
            }
        }
        let documents: Vec<&LoweredDocument> = self.lowered.iter().collect();
        // As in `vize lint`, documents no rule visits never cross into JS.
        if !jobs.crosses_for(&documents) {
            return Ok(None);
        }
        let request = jobs.request(&documents).map_err(invalid)?;
        String::from_utf8(request).map(Some).map_err(invalid)
    }

    /// Map the runtime's `response` (or none) to each requested document's
    /// sorted diagnostics.
    #[napi]
    pub fn answer(&mut self, response: Option<String>) -> Result<Vec<Value>> {
        let mut lowered = std::mem::take(&mut self.lowered);
        let mut found: Vec<Vec<LintDiagnostic>> = lowered
            .iter_mut()
            .map(|document| std::mem::take(&mut document.native))
            .collect();
        if let (Some(jobs), Some(response)) = (&self.jobs, response) {
            let documents: Vec<&LoweredDocument> = lowered.iter().collect();
            let answers = jobs
                .answers(response.as_bytes(), &documents)
                .map_err(invalid)?;
            for answer in answers {
                for (diagnostics, more) in found.iter_mut().zip(answer.documents) {
                    diagnostics.extend(more);
                }
            }
        }
        Ok(lowered
            .iter()
            .zip(found)
            .map(|(document, mut diagnostics)| {
                diagnostics.sort_by_key(|diagnostic| (diagnostic.start, diagnostic.end));
                let document = &document.document;
                json!({
                    "filename": document.filename,
                    "diagnostics": diagnostics
                        .iter()
                        .map(|diagnostic| report(document, diagnostic))
                        .collect::<Vec<_>>(),
                })
            })
            .collect())
    }
}

/// The plugin tools module the lint sidecar runs, for in-process hosts.
#[napi(js_name = "pluginToolsModule")]
pub fn plugin_tools_module() -> Result<String> {
    vize_carton::config::plugin_tools_module()
        .map(|module| String::from(module.as_str()))
        .map_err(invalid)
}

fn report(
    document: &vize_linter::plugin_batch::document::PluginDocument,
    diagnostic: &LintDiagnostic,
) -> Value {
    let position = |offset: u32| {
        let (line, column) = document.position(offset);
        json!({ "line": line, "column": column, "offset": offset })
    };
    json!({
        "rule": diagnostic.rule_name,
        "severity": match diagnostic.severity {
            Severity::Error => "error",
            Severity::Warning => "warn",
        },
        "message": diagnostic.message.as_str(),
        "start": position(diagnostic.start),
        "end": position(diagnostic.end),
        "fix": diagnostic.fix.as_ref().map_or(Value::Null, |fix| json!(fix.edits.iter().map(|edit| json!({
            "start": edit.start,
            "end": edit.end,
            "text": edit.new_text.as_str(),
        })).collect::<Vec<_>>())),
    })
}

fn invalid(error: impl core::fmt::Display) -> Error {
    Error::new(Status::InvalidArg, cstr!("{error}").as_str())
}
