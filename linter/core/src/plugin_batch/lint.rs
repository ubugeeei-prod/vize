//! Plugin lint jobs shared by `vize lint` and the language server (#13074).
//!
//! Admitted `lint.rule` capabilities and adapted v1 `lint.plugin-v1` plugins
//! are planned once from the verified plugin plan for one product. Disabled
//! rules add no work. A document is lowered once; every enabled job gets its
//! batch from the same records and facts, and all jobs cross into the trusted
//! JS sidecar in one request. Answers map back to host-owned authored spans.
//! Declared `vue.directive` contracts are checked natively on the same
//! records and never cross into JS.

#![expect(
    clippy::disallowed_types,
    reason = "plugin batch specs and JSON values carry std strings"
)]

#[cfg(not(target_arch = "wasm32"))]
pub mod host;
mod rules;
mod targets;

use serde_json::Value;
use vize_carton::config::plugin_plan::{PlannedCapability, PlannedPlugin, VerifiedPluginPlan};
use vize_shared_lib::analysis::AnalysisManager;
use vize_shared_lib::config::{DirectiveContract, LintRuleSeverity};
use vize_shared_lib::{FxHashMap, FxHashSet, String, cstr};

use super::batch::{BuiltBatch, PluginSpec, build_batch, build_v2_batch, validate_spec};
use super::directives::{DIRECTIVE_CONTRACT_RULE, directive_contract_diagnostics};
use super::document::{PluginDocument, PluginNode, Projections};
use super::facts::REGISTRY;
use crate::LintDiagnostic;
use rules::Rules;

const PLUGIN_RULE_DOCS: &str = "docs/release/integrated-plugin-incubation.md#plugin-lint-rules";
const DIRECTIVE_DOCS: &str = "docs/release/integrated-plugin-incubation.md#decisions";

/// A JSON member, or `null` when absent.
fn field<'v>(value: &'v Value, key: &str) -> &'v Value {
    static NULL: Value = Value::Null;
    value.get(key).unwrap_or(&NULL)
}

/// Every public plugin rule ID in `plan`, enabled or not, for config validation.
pub fn rule_ids(plan: &VerifiedPluginPlan) -> Vec<String> {
    let mut ids = Vec::new();
    for plugin in &plan.plan().plugins {
        for capability in &plugin.capabilities {
            match capability.id.as_str() {
                "lint.rule" => ids.push(capability.key.clone()),
                "lint.plugin-v1" => ids.extend(
                    field(&capability.data, "rules")
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(Value::as_str)
                        .map(|rule| cstr!("{}/{rule}", plugin.name)),
                ),
                _ => {}
            }
        }
    }
    ids
}

/// One admitted capability with at least one enabled rule.
struct Job {
    plugin: String,
    capability: &'static str,
    key: String,
    version: String,
    fingerprint: String,
    visit: Option<Vec<std::string::String>>,
    demands: Vec<std::string::String>,
    rules: Rules,
}

/// The enabled plugin lint jobs of one verified plan.
pub struct PluginLintJobs {
    digest: String,
    jobs: Vec<Job>,
    directives: Vec<DirectiveContract>,
    projections: Projections,
}

/// One Vue document lowered once, with its batch for every job.
pub struct LoweredDocument {
    /// The document the reports map back to.
    pub document: PluginDocument,
    /// Its batch for every job, in job order. `None` when a v2 rule visits
    /// no record of the document: it builds no facts and never crosses.
    pub batches: Vec<Option<BuiltBatch>>,
    /// Diagnostics found without JS: directive contract violations.
    pub native: Vec<LintDiagnostic>,
}

/// One job's answer: its JS time and the diagnostics of each document.
pub struct JobAnswer {
    /// Nanoseconds the job spent in JS.
    pub js_ns: f64,
    /// Diagnostics per requested document, in request order (none for a
    /// document the job skipped).
    pub documents: Vec<Vec<LintDiagnostic>>,
}

impl PluginLintJobs {
    /// Plan the jobs `product` runs; `None` when no plugin rule is enabled
    /// and no directive is declared.
    pub fn plan(
        plan: &VerifiedPluginPlan,
        severities: &FxHashMap<String, LintRuleSeverity>,
        product: &str,
    ) -> Result<Option<Self>, String> {
        plan.admit(product, None)
            .map_err(|error| cstr!("{error}"))?;
        let mut jobs = Vec::new();
        for plugin in &plan.plan().plugins {
            for capability in &plugin.capabilities {
                let job = match capability.id.as_str() {
                    "lint.rule" => Rules::v2(plugin, capability, severities)?,
                    "lint.plugin-v1" => Rules::v1(plugin, capability, severities)?,
                    _ => continue,
                };
                let Some(rules) = job else { continue };
                jobs.push(job_for(plugin, capability, rules)?);
            }
        }
        let directives = plan.directives().map_err(|error| cstr!("{error}"))?;
        if jobs.is_empty() && directives.is_empty() {
            return Ok(None);
        }
        // Plugin rules document themselves through `meta.docs` help; their
        // generic page explains where plugin rules come from.
        crate::register_plugin_rule_docs(
            jobs.iter()
                .flat_map(|job| job.rules.ids())
                .map(|id| (id, String::from(PLUGIN_RULE_DOCS)))
                .chain(
                    (!directives.is_empty())
                        .then(|| (DIRECTIVE_CONTRACT_RULE, String::from(DIRECTIVE_DOCS))),
                )
                .collect(),
        );
        let mut projections = Projections::default();
        for job in &jobs {
            if job.capability == "lint.rule" {
                for kind in job.visit.iter().flatten() {
                    projections.select(kind);
                }
            }
        }
        Ok(Some(Self {
            projections,
            digest: plan.digest().into(),
            jobs,
            directives,
        }))
    }

    /// Whether any job runs in JS. Without one, no sidecar is needed.
    pub fn crosses(&self) -> bool {
        !self.jobs.is_empty()
    }

    /// The plan digest the sidecar must answer for.
    pub fn digest(&self) -> &str {
        &self.digest
    }

    /// `(plugin, key)` per job, in request order.
    pub fn labels(&self) -> Vec<(&str, &str)> {
        self.jobs
            .iter()
            .map(|job| (job.plugin.as_str(), job.key.as_str()))
            .collect()
    }

    /// Rule IDs whose fixes `--fix` may apply (`fixable: "safe"`).
    pub fn safe_fix_ids(&self) -> FxHashSet<&'static str> {
        self.jobs
            .iter()
            .filter_map(|job| job.rules.safe_fix_id())
            .collect()
    }

    /// Lower one SFC for every job. `Ok(None)` when the plugin records cannot
    /// represent its template.
    pub fn lower(&self, source: &str, filename: &str) -> Result<Option<LoweredDocument>, String> {
        let Ok(document) = PluginDocument::build_selected(source, filename, self.projections)
        else {
            return Ok(None);
        };
        let mut facts = AnalysisManager::new(&REGISTRY);
        let batches = self
            .jobs
            .iter()
            .map(|job| {
                let spec = PluginSpec {
                    name: &job.plugin,
                    version: &job.version,
                    fingerprint: &job.fingerprint,
                    visit: job.visit.as_deref(),
                    demands: &job.demands,
                };
                let invalid = |error| cstr!("[plugin/plan-invalid] {}: {error}", job.plugin);
                if job.capability != "lint.rule" {
                    // v1 plugins see every document, as their packets always did.
                    return build_batch(&document, &spec, &mut facts)
                        .map(Some)
                        .map_err(invalid);
                }
                let visited = |node: &PluginNode| {
                    job.visit
                        .as_deref()
                        .is_none_or(|kinds| kinds.iter().any(|kind| kind == node.kind))
                };
                if !document.nodes.iter().any(visited) {
                    validate_spec(&spec).map_err(invalid)?;
                    return Ok(None);
                }
                build_v2_batch(&document, &spec, &mut facts)
                    .map(Some)
                    .map_err(invalid)
            })
            .collect::<Result<Vec<_>, String>>()?;
        let native = directive_contract_diagnostics(&document, &self.directives);
        Ok(Some(LoweredDocument {
            document,
            batches,
            native,
        }))
    }

    /// Whether any job has a batch for `documents`. Without one, no request
    /// is needed.
    pub fn crosses_for(&self, documents: &[&LoweredDocument]) -> bool {
        self.crosses()
            && documents
                .iter()
                .any(|lowered| lowered.batches.iter().any(Option::is_some))
    }

    /// One sidecar request carrying every job over `documents`. A job lists
    /// only the documents it has a batch for. v2 batches travel as JSON
    /// values; v1 batches keep their exact string packets.
    pub fn request(&self, documents: &[&LoweredDocument]) -> Result<Vec<u8>, String> {
        fn text(out: &mut Vec<u8>, value: &str) -> Result<(), String> {
            serde_json::to_writer(out, value).map_err(|error| cstr!("{error}"))
        }

        // Batches dominate the packet. Reserve their known bytes plus space
        // for the envelope, then escape strings directly into the final buffer.
        let bytes = documents
            .iter()
            .flat_map(|doc| {
                doc.batches
                    .iter()
                    .flatten()
                    .map(|batch| batch.json.len() + doc.document.filename.len() + 24)
            })
            .sum::<usize>();
        let mut request = Vec::with_capacity(bytes + self.digest.len() + 128 * self.jobs.len());
        request.extend_from_slice(b"{\"digest\":");
        text(&mut request, &self.digest)?;
        request.extend_from_slice(b",\"jobs\":[");
        for (position, job) in self.jobs.iter().enumerate() {
            if position > 0 {
                request.push(b',');
            }
            request.extend_from_slice(b"{\"capability\":");
            text(&mut request, job.capability)?;
            request.extend_from_slice(b",\"documents\":[");
            let mut first = true;
            for lowered in documents {
                let Some(Some(built)) = lowered.batches.get(position) else {
                    continue;
                };
                if !first {
                    request.push(b',');
                }
                first = false;
                request.extend_from_slice(b"{\"file\":");
                text(&mut request, &lowered.document.filename)?;
                request.extend_from_slice(b",\"batch\":");
                if job.capability == "lint.rule" {
                    request.extend_from_slice(built.json.as_bytes());
                } else {
                    text(&mut request, &built.json)?;
                }
                request.push(b'}');
            }
            request.extend_from_slice(b"],\"key\":");
            text(&mut request, &job.key)?;
            request.extend_from_slice(b",\"plugin\":");
            text(&mut request, &job.plugin)?;
            request.push(b'}');
        }
        request.extend_from_slice(b"]}");
        Ok(request)
    }

    /// Map the sidecar's answer to diagnostics, per job and then per document.
    pub fn answers(
        &self,
        response: &[u8],
        documents: &[&LoweredDocument],
    ) -> Result<Vec<JobAnswer>, String> {
        let response: Value = serde_json::from_slice(response)
            .map_err(|error| cstr!("[plugin/plan-invalid] unreadable sidecar response: {error}"))?;
        // A plan refusal or rule failure, answered instead of crashing the sidecar.
        if let Some(error) = field(&response, "error").as_str() {
            return Err(error.into());
        }
        let answered = field(&response, "jobs")
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        if answered.len() != self.jobs.len()
            || field(&response, "digest").as_str() != Some(&self.digest)
        {
            return Err("[plugin/plan-stale] plan: the sidecar answered a different plan".into());
        }
        self.jobs
            .iter()
            .zip(answered)
            .enumerate()
            .map(|(position, (job, answer))| {
                let mut replies = field(answer, "documents")
                    .as_array()
                    .map(Vec::as_slice)
                    .unwrap_or_default()
                    .iter();
                let missing = || {
                    cstr!(
                        "[plugin/plan-stale] {}: missing document reports",
                        job.plugin
                    )
                };
                let mapped = documents
                    .iter()
                    .map(|lowered| match lowered.batches.get(position) {
                        Some(Some(_)) => {
                            let reply = replies.next().ok_or_else(missing)?;
                            job.rules.map(&lowered.document, field(reply, "reports"))
                        }
                        _ => Ok(Vec::new()),
                    })
                    .collect::<Result<Vec<_>, _>>()?;
                if replies.next().is_some() {
                    return Err(missing());
                }
                Ok(JobAnswer {
                    js_ns: field(answer, "jsNs").as_f64().unwrap_or_default(),
                    documents: mapped,
                })
            })
            .collect()
    }
}

fn job_for(
    plugin: &PlannedPlugin,
    capability: &PlannedCapability,
    rules: Rules,
) -> Result<Job, String> {
    let strings = |value: &Value| -> Option<Vec<std::string::String>> {
        value
            .as_array()?
            .iter()
            .map(|item| item.as_str().map(std::string::String::from))
            .collect()
    };
    let data = &capability.data;
    let invalid = || {
        cstr!(
            "[plugin/plan-invalid] {}: malformed {}",
            plugin.name,
            capability.id
        )
    };
    Ok(Job {
        plugin: plugin.name.clone(),
        capability: if capability.id == "lint.rule" {
            "lint.rule"
        } else {
            "lint.plugin-v1"
        },
        key: capability.key.clone(),
        version: plugin.version.clone(),
        fingerprint: plugin.fingerprint.clone(),
        visit: if field(data, "visit").is_null() {
            None
        } else {
            Some(strings(field(data, "visit")).ok_or_else(invalid)?)
        },
        demands: strings(field(data, "demands")).ok_or_else(invalid)?,
        rules,
    })
}
