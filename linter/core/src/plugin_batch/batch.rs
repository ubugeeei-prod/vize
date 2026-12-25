//! One plugin's visit batch, its content key, and its reports (P4-16).
//!
//! A batch is **one** serialized crossing per plugin per document: the
//! nodes of the kinds the manifest visits (page order), the dense parent
//! array for every node (so ancestor walks never call back), and exactly the
//! demanded fact groups. JS answers with one report array; the host maps
//! each report's node id back to its own span, so a plugin can never report
//! a range the document does not have.

#![expect(
    clippy::disallowed_types,
    reason = "N-API values cross the boundary as std `String`s"
)]
#![expect(
    clippy::disallowed_methods,
    reason = "N-API values cross the boundary as std `String`s"
)]
#![expect(
    clippy::disallowed_macros,
    reason = "N-API values cross the boundary as std `String`s"
)]

use serde::{Deserialize, Serialize};
use vize_shared_lib::analysis::AnalysisManager;

use super::document::{PluginDocument, PluginNode};
use super::error::HostError;
use super::facts::{demanded_facts, resolve_demands};

/// The batch wire format's version; part of every content key.
pub const BATCH_SCHEMA: u32 = 1;

/// Every L2 mnemonic a manifest may visit.
pub const NODE_KINDS: &[&str] = &[
    "ui.element",
    "ui.component",
    "ui.text",
    "ui.interpolation",
    "ui.comment",
    "ui.if",
    "ui.for",
    "ui.slot",
    "ui.bind",
    "ui.on",
    "ui.model",
    "ui.slot-content",
    "vue.directive",
    "vue.css-bind",
    "vue.sync",
    "vue.slot-scope",
    "vue.once",
    "vue.memo",
    "vue.show",
    "vue.html",
    "vue.text",
    "vue.cloak",
    "script.call",
    "sfc.custom-block",
];

/// A plugin manifest as the host reads it.
#[derive(Debug, Clone, Copy)]
pub struct PluginSpec<'p> {
    /// Plugin name; rule IDs are `<name>/<rule>`.
    pub name: &'p str,
    /// Plugin version, part of every content key.
    pub version: &'p str,
    /// The SDK's digest of the plugin's own code (rule sources).
    pub fingerprint: &'p str,
    /// Node kinds to batch; `None` batches every kind.
    pub visit: Option<&'p [String]>,
    /// Fact groups the batch carries.
    pub demands: &'p [String],
}

#[derive(Serialize)]
struct Batch<'d, N> {
    schema: u32,
    plugin: &'d str,
    file: &'d str,
    parents: Vec<i64>,
    nodes: Vec<N>,
    facts: serde_json::Map<String, serde_json::Value>,
}

/// A built batch: the JSON text and how many nodes it carries.
#[derive(Debug)]
pub struct BuiltBatch {
    /// The serialized batch delivered to the plugin.
    pub json: String,
    /// Records in the batch.
    pub nodes: u32,
}

/// Build `spec`'s batch over `document`, computing its demanded facts.
///
/// # Errors
///
/// An unknown node kind or fact name in the manifest.
pub fn build_batch(
    document: &PluginDocument,
    spec: &PluginSpec<'_>,
    manager: &mut AnalysisManager<'_, PluginDocument>,
) -> Result<BuiltBatch, HostError> {
    build(document, spec, manager, template_nodes(document), |node| {
        node
    })
}

/// Build an API v2 rule's batch: every record serialized under the public
/// record schema ([`super::records`]), so required fields are always present
/// and interpolation records carry their parts.
///
/// # Errors
///
/// An unknown node kind or fact name, or a record its schema refuses.
pub fn build_v2_batch(
    document: &PluginDocument,
    spec: &PluginSpec<'_>,
    manager: &mut AnalysisManager<'_, PluginDocument>,
) -> Result<BuiltBatch, HostError> {
    build(document, spec, manager, &document.nodes, |node| {
        super::records::V2Record { document, node }
    })
}

// v2 appends its projections after the template. A v1 wildcard, parent
// array and report lookup must all keep exactly the original template IDs.
fn template_nodes(document: &PluginDocument) -> &[PluginNode] {
    let end = document
        .nodes
        .partition_point(|node| !matches!(node.kind, "script.call" | "sfc.custom-block"));
    document.nodes.get(..end).unwrap_or_default()
}

fn build<'d, N: Serialize>(
    document: &'d PluginDocument,
    spec: &PluginSpec<'_>,
    manager: &mut AnalysisManager<'_, PluginDocument>,
    records: &'d [PluginNode],
    record: impl Fn(&'d PluginNode) -> N,
) -> Result<BuiltBatch, HostError> {
    let demand = validate_spec(spec)?;
    let visited = |node: &&PluginNode| {
        spec.visit
            .is_none_or(|kinds| kinds.iter().any(|k| k == node.kind))
    };
    let nodes: Vec<N> = records.iter().filter(visited).map(record).collect();
    let parent = |node: &PluginNode| node.parent.map_or(-1, i64::from);
    let mut facts = demanded_facts(manager, document, demand);
    facts.extend(super::production::project(document, spec.demands)?);
    let batch = Batch {
        schema: BATCH_SCHEMA,
        plugin: spec.name,
        file: &document.filename,
        parents: records.iter().map(parent).collect(),
        nodes,
        facts,
    };
    let count = batch.nodes.len() as u32;
    let json =
        serde_json::to_string(&batch).map_err(|error| HostError::Split(error.to_string()))?;
    Ok(BuiltBatch { json, nodes: count })
}

/// Reject unknown manifest inputs before a cache hit can skip batch building.
pub fn validate_spec(
    spec: &PluginSpec<'_>,
) -> Result<vize_shared_lib::analysis::Demand, HostError> {
    if let Some(kind) = spec
        .visit
        .into_iter()
        .flatten()
        .find(|k| !NODE_KINDS.contains(&k.as_str()))
    {
        return Err(HostError::UnknownKind {
            plugin: spec.name.to_owned(),
            kind: kind.clone(),
        });
    }
    resolve_demands(spec.name, spec.demands)
}

/// One report as a plugin returns it.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Report {
    rule: String,
    node: u32,
    message: String,
    #[serde(default)]
    attribute: Option<String>,
    #[serde(default)]
    fix: Option<String>,
}

/// One plugin diagnostic, anchored on the host's own span for the node.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PluginDiagnostic {
    /// `<plugin>/<rule>`.
    pub rule_id: String,
    /// The reporting plugin.
    pub plugin: String,
    /// The rendered message.
    pub message: String,
    /// Replacement text for the whole reported span.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fix: Option<String>,
    /// Authored UTF-8 byte range start.
    pub start: u32,
    /// Authored UTF-8 byte range end.
    pub end: u32,
    /// One-based start line.
    pub line: u32,
    /// One-based start column.
    pub column: u32,
    /// One-based end line.
    pub end_line: u32,
    /// One-based end column.
    pub end_column: u32,
}

/// Map a plugin's report array onto diagnostics, in (start, end, rule,
/// message) order.
///
/// # Errors
///
/// A malformed report array, or a report naming a node the document lacks.
pub fn diagnostics(
    document: &PluginDocument,
    plugin: &str,
    reports: &str,
) -> Result<Vec<PluginDiagnostic>, HostError> {
    if reports.len() > 4 * 1024 * 1024 {
        return Err(HostError::BadReports {
            plugin: plugin.to_owned(),
            detail: "report array exceeds 4 MiB".into(),
        });
    }
    let reports: Vec<Report> =
        serde_json::from_str(reports).map_err(|error| HostError::BadReports {
            plugin: plugin.to_owned(),
            detail: error.to_string(),
        })?;
    if reports.len() > 4096 {
        return Err(HostError::BadReports {
            plugin: plugin.to_owned(),
            detail: "report array exceeds 4096 entries".into(),
        });
    }
    let mut out = Vec::with_capacity(reports.len());
    for report in reports {
        let Some(node) = template_nodes(document).get(report.node as usize) else {
            return Err(HostError::UnknownNode {
                plugin: plugin.to_owned(),
                rule: report.rule,
                node: report.node,
            });
        };
        let span = node
            .report_span(report.attribute.as_deref())
            .ok_or_else(|| HostError::BadReports {
                plugin: plugin.to_owned(),
                detail: format!(
                    "node {} has no static attribute `{}`",
                    node.id,
                    report.attribute.as_deref().unwrap_or_default()
                ),
            })?;
        let (line, column) = document.position(span.start);
        let (end_line, end_column) = document.position(span.end);
        out.push(PluginDiagnostic {
            rule_id: format!("{plugin}/{}", report.rule),
            plugin: plugin.to_owned(),
            message: report.message,
            fix: report.fix,
            start: span.start,
            end: span.end,
            line,
            column,
            end_line,
            end_column,
        });
    }
    sort(&mut out);
    Ok(out)
}

/// The host's one diagnostic order.
pub fn sort(diagnostics: &mut [PluginDiagnostic]) {
    diagnostics.sort_by(|a, b| {
        (a.start, a.end, &a.rule_id, &a.message).cmp(&(b.start, b.end, &b.rule_id, &b.message))
    });
}

/// A cache entry must retain the exact host-owned anchors of this document.
pub fn valid_cached(document: &PluginDocument, plugin: &str, found: &[PluginDiagnostic]) -> bool {
    found.len() <= 4096
        && found.iter().all(|diagnostic| {
            diagnostic.plugin == plugin
                && diagnostic
                    .rule_id
                    .strip_prefix(plugin)
                    .is_some_and(|rule| rule.starts_with('/') && rule.len() > 1)
                && document.nodes.iter().any(|node| {
                    (node.start == diagnostic.start && node.end == diagnostic.end)
                        || node.attribute_spans.iter().any(|span| {
                            span.start == diagnostic.start && span.end == diagnostic.end
                        })
                })
                && document
                    .source
                    .get(diagnostic.start as usize..diagnostic.end as usize)
                    .is_some()
                && document.position(diagnostic.start) == (diagnostic.line, diagnostic.column)
                && document.position(diagnostic.end) == (diagnostic.end_line, diagnostic.end_column)
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fixes_use_host_spans_and_unknown_report_fields_refuse() {
        let source = "<template>日本語😀<button :disabled=\"true\" /></template>";
        let document = PluginDocument::build(source, "Button.vue").unwrap();
        let binding = document
            .nodes
            .iter()
            .find(|node| node.kind == "ui.bind")
            .unwrap();
        let reports = serde_json::json!([{"rule": "boolean", "node": binding.id, "message": "Use literal", "fix": "disabled"}]).to_string();
        let found = diagnostics(&document, "team", &reports).unwrap();
        let [diagnostic] = found.as_slice() else {
            panic!("one diagnostic")
        };
        assert_eq!(diagnostic.fix.as_deref(), Some("disabled"));
        assert_eq!(
            source.get(diagnostic.start as usize..diagnostic.end as usize),
            Some(":disabled=\"true\"")
        );
        assert_eq!(diagnostic.line, 1);
        let invalid =
        serde_json::json!([{"rule": "boolean", "node": binding.id, "message": "x", "start": 0}])
            .to_string();
        assert!(diagnostics(&document, "team", &invalid).is_err());
    }
    #[test]
    fn malformed_and_oversized_report_arrays_refuse() {
        let document = PluginDocument::build("<template>Hi</template>", "Hi.vue").unwrap();
        for reports in [
            "null",
            "{}",
            "[{\"rule\":\"x\",\"node\":0,\"message\":\"x\",\"fix\":{}}]",
        ] {
            assert!(diagnostics(&document, "team", reports).is_err());
        }
        let reports = serde_json::json!(vec![
            serde_json::json!({"rule":"x","node":0,"message":"x"});
            4097
        ])
        .to_string();
        assert!(diagnostics(&document, "team", &reports).is_err());
    }

    #[test]
    fn poisoned_cached_anchors_refuse_before_they_can_cross_to_js() {
        let document = PluginDocument::build("<template>Hi</template>", "Hi.vue").unwrap();
        let mut found = diagnostics(
            &document,
            "team",
            r#"[{"rule":"x","node":0,"message":"x"}]"#,
        )
        .unwrap();
        assert!(valid_cached(&document, "team", &found));
        let Some(diagnostic) = found.first_mut() else {
            panic!("one diagnostic")
        };
        diagnostic.end = u32::MAX;
        assert!(!valid_cached(&document, "team", &found));
    }
}

#[cfg(test)]
mod attribute_report_tests;
