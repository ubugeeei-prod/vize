//! Production Croquis facts projected from their registered producers.
//! The shared descriptor orchestrator remains the authority for split scripts,
//! Options API, scopes and offsets; this boundary adds no semantic classifier.
#![expect(clippy::disallowed_types, reason = "JSON and N-API own std strings")]
#![expect(clippy::disallowed_methods, reason = "JSON and N-API own std strings")]
#![expect(clippy::disallowed_macros, reason = "JSON values use serde macros")]

mod alpha;
#[cfg(test)]
mod alpha_tests;
#[cfg(test)]
mod binding_initializers_tests;
mod components;
mod flow;
mod reactivity;
#[cfg(test)]
mod tests;

use super::{document::PluginDocument, error::HostError};
use serde_json::{Map, Value, json};
use std::sync::{Mutex, OnceLock};
use vize_compiler_sfc::croquis::{
    SfcCroquisAnalysis, SfcCroquisOptions, analyze_sfc_descriptor_with_context,
};
// The compiler's descriptor: `<script vapor>` is the setup block there.
use vize_compiler_sfc::parse_sfc;
use vize_ir_l2::summary::{AlphaPages, Facet};
use vize_semantic::sfc::{SfcDescriptor, SfcParseOptions};
use vize_semantic::{
    Croquis,
    facts::{
        Analysis, AnalysisConsumer, AnalysisManager, BindingInitializers, BindingKey, Bindings,
        CROQUIS_FACTS, ComponentUsages, ProvideInject, RaceConditions, Reactivity, UndefinedRefs,
        UnusedBindings,
    },
};
use vize_shared_lib::Allocator;
use vize_shared_lib::analysis::Demand;

/// Production (Croquis) fact groups a plugin may demand.
pub const GROUPS: &[&str] = &[
    Bindings::NAME,
    BindingInitializers::NAME,
    UndefinedRefs::NAME,
    ComponentUsages::NAME,
    Reactivity::NAME,
    ProvideInject::NAME,
    RaceConditions::NAME,
    UnusedBindings::NAME,
    Facet::Signature.group(),
    Facet::Prop.group(),
    Facet::Emit.group(),
    Facet::Slot.group(),
    Facet::Reactivity.group(),
    Facet::Component.group(),
];

struct ProductionAnalysis {
    context: SfcCroquisAnalysis,
    descriptor: SfcDescriptor<'static>,
    generic: Option<String>,
}

/// The document's production analysis, computed on the first demand.
pub struct ProductionDocument {
    croquis: OnceLock<Result<Box<ProductionAnalysis>, HostError>>,
    initializer_croquis: OnceLock<Result<Box<ProductionAnalysis>, HostError>>,
    alpha: OnceLock<Result<AlphaPages, HostError>>,
    manager: Mutex<AnalysisManager<'static, Croquis>>,
}
impl Default for ProductionDocument {
    fn default() -> Self {
        Self {
            croquis: OnceLock::new(),
            initializer_croquis: OnceLock::new(),
            alpha: OnceLock::new(),
            manager: Mutex::new(AnalysisManager::new(&CROQUIS_FACTS)),
        }
    }
}
impl core::fmt::Debug for ProductionDocument {
    fn fmt(&self, formatter: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        formatter
            .debug_struct("ProductionDocument")
            .field(
                "initialized",
                &(self.croquis.get().is_some() || self.initializer_croquis.get().is_some()),
            )
            .finish()
    }
}
impl ProductionDocument {
    /// The Croquis analysis of `source`, computed once.
    ///
    /// # Errors
    ///
    /// Refuses sources the production analysis cannot read.
    pub fn get(&self, source: &str) -> Result<&Croquis, HostError> {
        self.analysis(source, false)
            .map(|analysis| &analysis.context.croquis)
    }

    fn pages(&self, source: &str, filename: &str) -> Result<&AlphaPages, HostError> {
        self.alpha
            .get_or_init(|| {
                let analysis = self.analysis(source, false)?;
                analysis
                    .context
                    .croquis
                    .alpha_pages(filename, analysis.generic.as_deref())
                    .map_err(|error| {
                        HostError::Split(format!("production alpha export failed: {error}"))
                    })
            })
            .as_ref()
            .map_err(Clone::clone)
    }

    fn analysis(&self, source: &str, initializers: bool) -> Result<&ProductionAnalysis, HostError> {
        // Keep the ordinary profile free of initializer collection. A later
        // explicit demand gets its own once-cell; an already rich profile can
        // also answer ordinary facts without parsing the same document again.
        let cache = if initializers || self.initializer_croquis.get().is_some() {
            &self.initializer_croquis
        } else {
            &self.croquis
        };
        cache
            .get_or_init(|| {
                let descriptor = parse_sfc(source, SfcParseOptions::default())
                    .map_err(|error| HostError::Split(error.message.to_string()))?;
                for script in descriptor
                    .script
                    .iter()
                    .chain(descriptor.script_setup.iter())
                {
                    if script
                        .lang
                        .as_deref()
                        .is_some_and(|lang| !matches!(lang, "js" | "ts" | "jsx" | "tsx"))
                    {
                        return Err(HostError::Split(
                            "production JS plugin facts require a JavaScript or TypeScript script"
                                .into(),
                        ));
                    }
                }
                let allocator = Allocator::new();
                let root = descriptor
                    .template
                    .as_ref()
                    .map(|template| vize_parser::parse(&allocator, template.content.as_ref()).0);
                let generic = descriptor
                    .script_setup
                    .as_ref()
                    .and_then(|script| script.attrs.get("generic"))
                    .map(|generic| generic.as_ref().to_owned());
                let options = SfcCroquisOptions::full().with_unused_bindings();
                let options = if initializers {
                    options.with_binding_initializers()
                } else {
                    options
                };
                let context =
                    analyze_sfc_descriptor_with_context(&descriptor, root.as_ref(), options);
                Ok(Box::new(ProductionAnalysis {
                    context,
                    descriptor: descriptor.into_owned(),
                    generic,
                }))
            })
            .as_ref()
            .map(Box::as_ref)
            .map_err(Clone::clone)
    }
}

struct PluginFacts;
impl AnalysisConsumer for PluginFacts {
    const NAME: &'static str = "js-plugin-production-facts";
    const DEMAND: Demand = Demand::NONE
        .with(Bindings::ID)
        .with(BindingInitializers::ID)
        .with(UndefinedRefs::ID)
        .with(ComponentUsages::ID)
        .with(Reactivity::ID)
        .with(ProvideInject::ID)
        .with(RaceConditions::ID)
        .with(UnusedBindings::ID);
}

/// Serialize the demanded production fact groups of `document`.
///
/// # Errors
///
/// Refuses demands the production analysis cannot answer.
pub fn project(
    document: &PluginDocument,
    names: &[String],
) -> Result<Map<String, Value>, HostError> {
    let mut output = Map::new();
    if names
        .iter()
        .any(|name| Facet::from_group_name(name).is_some())
    {
        output.extend(alpha::project(
            document
                .production
                .pages(&document.source, &document.filename)?,
            names,
        )?);
    }
    let mut demand = Demand::NONE;
    for name in names {
        if let Some(entry) = CROQUIS_FACTS
            .producers()
            .iter()
            .find(|entry| entry.desc.name == name)
        {
            demand = demand.with(entry.desc.id);
        }
    }
    if demand.is_empty() {
        return Ok(output);
    }
    let analysis = document
        .production
        .analysis(&document.source, demand.contains(BindingInitializers::ID))?;
    let croquis = &analysis.context.croquis;
    let authored_span = |(start, end)| {
        (
            analysis
                .context
                .script_source_offset(&analysis.descriptor, start),
            analysis
                .context
                .script_source_offset(&analysis.descriptor, end),
        )
    };
    let mut manager = document
        .production
        .manager
        .lock()
        .map_err(|_| HostError::Split("production fact manager lock poisoned".into()))?;
    manager.compute(croquis, demand).map_err(|error| {
        HostError::Split(format!("production fact computation failed: {error:?}"))
    })?;
    let view = manager.view::<PluginFacts>();
    macro_rules! group {
        ($group:ty, $project:expr) => {
            if demand.contains(<$group>::ID) {
                let table = view.get::<$group>().map_err(|error| {
                    HostError::Split(format!("production fact read failed: {error:?}"))
                })?;
                let rows: Vec<Value> = table.iter().map($project).collect();
                output.insert(<$group>::NAME.into(), Value::Array(rows));
            }
        };
    }
    group!(
        BindingInitializers,
        |(name, fact)| json!([name.as_str(), {"callee": fact.callee.as_str(), "span": authored_span(fact.span)}])
    );
    group!(Bindings, |(key, value)| match key {
        BindingKey::ScriptSetup => json!(["@script-setup", {"scriptSetup": true}]),
        BindingKey::Name(name) =>
            json!([name.as_str(), {"kind": value.kind, "span": value.span.map(authored_span), "propKey": value.prop_key.as_deref()}]),
    });
    group!(
        UndefinedRefs,
        |(key, value)| json!([key, {"name": value.name.as_str(), "offset": value.offset, "context": value.context.as_str()}])
    );
    group!(ComponentUsages, components::project);
    group!(Reactivity, reactivity::project);
    group!(ProvideInject, flow::provide);
    group!(RaceConditions, flow::race);
    group!(
        UnusedBindings,
        |(key, value)| json!([key, {"span": authored_span(value.span)}])
    );
    Ok(output)
}
