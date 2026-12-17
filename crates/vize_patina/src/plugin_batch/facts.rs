//! The facts a JS plugin can demand, served through the P4-1 fact API.
//!
//! A JS manifest declares its demands as a static list of group **names**
//! (`demands: ["templateScopes"]`). The host resolves each name against this
//! registry's [`GroupDesc`](vize_l0::analysis::GroupDesc) names into one
//! [`Demand`], computes exactly its closure with a [`AnalysisManager`] (each
//! group at most once per document, however many plugins demand it), and
//! serializes only the declared groups into the plugin's batch. The host is
//! the Rust-side [`AnalysisConsumer`]; the per-plugin declared set is enforced
//! twice — the batch never carries an undeclared group, and the SDK's
//! `ctx.facts(name)` throws on one (the TS-35 rule, on the JS side).
//!
//! `templateScopes` comes from L2. The production boundary separately serves
//! registered Croquis β groups and its six authoritative α interface pages.
//! This fixture registry never shares a manager with production groups
//! (`fact::ids`); an α-only demand does not compute any β registry group.

#![expect(
    clippy::disallowed_types,
    reason = "N-API values cross the boundary as std `String`s"
)]

use serde::Serialize;
use vize_l0::analysis::ids::FIXTURE_BASE;
use vize_l0::analysis::{
    Analysis, AnalysisConsumer, AnalysisManager, AnalysisProducer, AnalysisRegistry, AnalysisTable,
    AnalysisView, Demand, ProducerEntry,
};
use vize_l0::pass::AnalysisId;

use super::document::{InterpolationPart, PluginDocument, PluginNode};
use super::error::HostError;

/// `templateScopes` — for every binding-introducing op, the names it binds
/// and at which position (`value` / `key` / `index` for `ui.for`, `slot`
/// for scoped-slot parameters). Destructuring positions bind no entry.
pub struct TemplateScopes;

impl Analysis for TemplateScopes {
    const ID: AnalysisId = AnalysisId::new(FIXTURE_BASE);
    const NAME: &'static str = "templateScopes";
    const STRATUM: u8 = 0;
    const DEPENDS: Demand = Demand::NONE;
    type Key = u32;
    type Value = Vec<ScopeEntry>;
}

/// One name a scope binds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ScopeEntry {
    /// The bound name.
    pub name: String,
    /// `value`, `key`, `index` or `slot`.
    pub position: &'static str,
}

impl AnalysisProducer<PluginDocument> for TemplateScopes {
    fn produce(document: &PluginDocument, _: &AnalysisView<'_>) -> AnalysisTable<Self> {
        let entries = |node: &PluginNode| scope_entries(document, node).map(|e| (node.id, e));
        document.nodes.iter().filter_map(entries).collect()
    }
}

fn scope_entries(document: &PluginDocument, node: &PluginNode) -> Option<Vec<ScopeEntry>> {
    if let Some(alias) = &node.alias {
        let positions = [
            ("value", Some(&alias.value)),
            ("key", alias.key.as_ref()),
            ("index", alias.index.as_ref()),
        ];
        let bound = positions.into_iter().filter_map(|(position, text)| {
            let name = text?.trim();
            is_identifier(name).then(|| ScopeEntry {
                name: name.to_owned(),
                position,
            })
        });
        return Some(bound.collect());
    }
    let (_, names) = document.scopes.iter().find(|(id, _)| *id == node.id)?;
    let slot = |name: &String| ScopeEntry {
        name: name.clone(),
        position: "slot",
    };
    Some(names.iter().map(slot).collect())
}

/// `interpolation-parts` — for every `ui.interpolation` record, its parts in
/// document order: one dynamic part for a single mustache, and the static
/// text and expressions of a merged run, each with its own authored range.
pub struct InterpolationParts;

impl Analysis for InterpolationParts {
    const ID: AnalysisId = AnalysisId::new(FIXTURE_BASE + 1);
    const NAME: &'static str = "interpolation-parts";
    const STRATUM: u8 = 0;
    const DEPENDS: Demand = Demand::NONE;
    type Key = u32;
    type Value = Vec<InterpolationPart>;
}

impl AnalysisProducer<PluginDocument> for InterpolationParts {
    fn produce(document: &PluginDocument, _: &AnalysisView<'_>) -> AnalysisTable<Self> {
        let parts = |node: &PluginNode| Some((node.id, document.interpolation_parts(node)?));
        document.nodes.iter().filter_map(parts).collect()
    }
}

fn is_identifier(text: &str) -> bool {
    let mut chars = text.chars();
    let head = |c: char| c.is_alphabetic() || c == '_' || c == '$';
    chars.next().is_some_and(head) && chars.all(|c| head(c) || c.is_ascii_digit())
}

/// Every group a JS plugin may demand.
pub const REGISTRY: AnalysisRegistry<PluginDocument> = AnalysisRegistry::new(&[
    ProducerEntry::of::<TemplateScopes>(),
    ProducerEntry::of::<InterpolationParts>(),
]);

/// The names of [`REGISTRY`]'s groups, as the unknown-demand error lists them.
pub const JS_VISIBLE: &[&str] = &[
    TemplateScopes::NAME,
    "bindings",
    "undefined-refs",
    "component-usages",
    "reactivity",
    "provide-inject",
    "race-conditions",
    "unused-bindings",
    "component-signature",
    "prop-types",
    "emit-types",
    "slot-types",
    "reactivity-classes",
    "component-references",
    "binding-initializers",
    InterpolationParts::NAME,
];

/// The host reads facts on the plugins' behalf; its demand is every
/// JS-visible group.
pub struct JsPluginHost;

impl AnalysisConsumer for JsPluginHost {
    const NAME: &'static str = "js-plugin-host";
    const DEMAND: Demand = Demand::NONE
        .with(TemplateScopes::ID)
        .with(InterpolationParts::ID);
}

/// Resolve a manifest's demand names.
///
/// # Errors
///
/// [`HostError::UnknownFact`] for the first name no group carries.
pub fn resolve_demands(plugin: &str, names: &[String]) -> Result<Demand, HostError> {
    names.iter().try_fold(Demand::NONE, |demand, name| {
        let entry = REGISTRY.producers().iter().find(|e| e.desc.name == name);
        match entry {
            Some(entry) => Ok(demand.with(entry.desc.id)),
            None if super::production::GROUPS.contains(&name.as_str()) => Ok(demand),
            None => Err(HostError::UnknownFact {
                plugin: plugin.to_owned(),
                name: name.clone(),
                known: JS_VISIBLE,
            }),
        }
    })
}

/// Compute `demand` and serialize exactly its groups, keyed by name.
pub fn demanded_facts(
    manager: &mut AnalysisManager<'_, PluginDocument>,
    document: &PluginDocument,
    demand: Demand,
) -> serde_json::Map<String, serde_json::Value> {
    let mut facts = serde_json::Map::new();
    if demand.is_empty() {
        return facts;
    }
    // Every name was resolved against REGISTRY, so nothing is unregistered.
    let _ = manager.compute(document, demand);
    let view = manager.view::<JsPluginHost>();
    if demand.contains(TemplateScopes::ID)
        && let Ok(table) = view.get::<TemplateScopes>()
    {
        let rows: Vec<_> = table.iter().collect();
        facts.insert(TemplateScopes::NAME.to_owned(), serde_json::json!(rows));
    }
    if demand.contains(InterpolationParts::ID)
        && let Ok(table) = view.get::<InterpolationParts>()
    {
        let rows: Vec<_> = table.iter().collect();
        facts.insert(InterpolationParts::NAME.to_owned(), serde_json::json!(rows));
    }
    facts
}
