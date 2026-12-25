//! Per-shape lane tallies and the `[reach]` budget floors.
#![expect(
    clippy::expect_used,
    clippy::panic,
    reason = "tests assert by panicking"
)]

use std::collections::BTreeMap;

use vize_shared_lib::profiler::CounterSummary;

use super::refusal::RefusalCensus;
use super::vapor_surface;
use vize_compiler_emitter::targets::dom::artifact::EmitError;
use vize_compiler_sfc::dom_differential::shapes::Shape;
use vize_compiler_sfc::{SfcDescriptor, SfcError};

/// The selection reason of a template the L2 DOM emitter attempted and refused.
pub const EMIT_REFUSED: &str = "emit_refused";
/// The Vapor bridge kept the template off native L3 after lowering it.
pub const SURFACE_SEMANTICS: &str = "surface_semantics";

/// The lane one template compile took, read from its selection counters.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Lane {
    /// The Davinci stage emitted the module.
    Accepted,
    /// An explicit `<script vapor>` declaration routed a requested DOM shape
    /// through the Vapor backend, which recorded its own selection counter.
    RoutedVapor,
    /// The legacy lane emitted it, for the named reason.
    Legacy(String),
    /// The Davinci artifact broke an invariant and the legacy lane emitted.
    Rejected,
    /// The backend recorded no selection counter at all: its lane has no
    /// production selector yet (a witness-only bridge, for instance).
    Unrecorded,
}

/// Classify one compile from the counters it recorded, enforcing the
/// one-selection-per-template law.
pub fn classify(shape: Shape, counters: &CounterSummary) -> Result<Lane, String> {
    let namespace = shape.namespace();
    let mut lanes = Vec::new();
    for entry in &counters.entries {
        let Some(name) = entry.name.strip_prefix(namespace) else {
            continue;
        };
        let lane = if name == "accepted" {
            Lane::Accepted
        } else if name == "rejected" {
            Lane::Rejected
        } else if let Some(reason) = name.strip_prefix("legacy.") {
            Lane::Legacy(reason.to_owned())
        } else {
            continue;
        };
        for _ in 0..entry.total {
            lanes.push(lane.clone());
        }
    }
    match lanes.len() {
        0 => Ok(Lane::Unrecorded),
        1 => Ok(lanes.remove(0)),
        _ => Err(format!(
            "{} recorded {} selection counters for one template: {lanes:?}",
            shape.id(),
            lanes.len()
        )),
    }
}

/// An explicit Vapor SFC overrides the adapter's DOM request. Require one
/// Vapor backend selection before accounting for that route; a genuinely
/// missing DOM/Vapor selection stays `Unrecorded` and fails the reach gate.
pub fn classify_route(
    shape: Shape,
    counters: &CounterSummary,
    explicit_vapor: bool,
) -> Result<Lane, String> {
    let lane = classify(shape, counters)?;
    if !shape.is_dom() || !explicit_vapor {
        return Ok(lane);
    }
    let vapor_lane = classify(Shape::Vapor, counters)?;
    match (lane, vapor_lane) {
        (Lane::Unrecorded, Lane::Unrecorded) => Ok(Lane::Unrecorded),
        (Lane::Unrecorded, _) => Ok(Lane::RoutedVapor),
        (dom, vapor) => Err(format!(
            "explicit Vapor source recorded a DOM selection {dom:?} and Vapor selection {vapor:?}"
        )),
    }
}

/// One shape's tally over a corpus.
#[derive(Debug, Default)]
pub struct Tally {
    /// Templates the shape compiled successfully.
    pub templates: u64,
    /// Templates whose module the Davinci stage emitted.
    pub accepted: u64,
    /// Explicit Vapor SFCs that overrode this shape's requested DOM backend.
    pub routed_vapor: u64,
    /// Legacy-lane templates per reason.
    pub legacy: BTreeMap<String, u64>,
    /// Artifact rejections (the legacy lane emitted).
    pub rejected: u64,
    /// Templates with no selection counter.
    pub unrecorded: u64,
    /// The first few unrecorded template files.
    pub unrecorded_samples: Vec<String>,
    /// `compile_sfc` errors per error code (not templates this shape reached).
    pub sfc_errors: BTreeMap<String, u64>,
    /// Original inputs and complete diagnostics rejected before backend selection.
    pub prebackend_rejections: Vec<(String, Vec<SfcError>)>,
    /// Croquis-refused DOM templates L2 emits under the projection
    /// (`with_croquis_projection`): parity-ready, not yet selected.
    pub ready: u64,
    /// DOM templates (accepted or parity-ready) compared against the forced
    /// legacy lane.
    pub compared: u64,
    /// Byte divergences between the selected and the forced legacy lane.
    pub divergences: Vec<String>,
    /// Selection-law violations.
    pub violations: Vec<String>,
    /// DOM `emit_refused` templates per typed L2 refusal bucket.
    pub refusals: RefusalCensus,
}

impl Tally {
    /// Record `lane`, keeping the first few unrecorded file names.
    pub fn note(&mut self, name: &str, lane: Lane) {
        if lane == Lane::Unrecorded && self.unrecorded_samples.len() < 5 {
            self.unrecorded_samples.push(name.to_owned());
        }
        self.record(lane);
    }

    /// Attribute a DOM `emit_refused` template to its typed L2 bucket.
    pub fn note_refusal(
        &mut self,
        shape: Shape,
        name: &str,
        lane: &Lane,
        refusal: Option<EmitError>,
    ) {
        if shape.is_dom() && *lane == Lane::Legacy(EMIT_REFUSED.to_owned()) {
            self.refusals.note(name, refusal);
        }
    }

    /// Attribute a Vapor `surface_semantics` template to its first lowering cause.
    pub fn note_vapor_surface(
        &mut self,
        shape: Shape,
        name: &str,
        lane: &Lane,
        descriptor: &SfcDescriptor<'_>,
    ) {
        if shape != Shape::Vapor || *lane != Lane::Legacy(SURFACE_SEMANTICS.to_owned()) {
            return;
        }
        let Some(template) = descriptor.template.as_ref() else {
            return;
        };
        let cause = match template.lang.as_deref() {
            None | Some("html") => vapor_surface::first_cause(&template.content),
            Some(lang) => format!("template_lang:{lang}"),
        };
        self.refusals.note_code(name, cause, None);
    }

    pub fn record(&mut self, lane: Lane) {
        self.templates += 1;
        match lane {
            Lane::Accepted => self.accepted += 1,
            Lane::RoutedVapor => self.routed_vapor += 1,
            Lane::Legacy(reason) => *self.legacy.entry(reason).or_default() += 1,
            Lane::Rejected => self.rejected += 1,
            Lane::Unrecorded => self.unrecorded += 1,
        }
    }

    /// Accepted templates per thousand compiled templates (floor).
    pub fn permille(&self) -> u64 {
        (self.accepted * 1000)
            .checked_div(self.templates)
            .unwrap_or(0)
    }

    pub fn line(&self, shape: Shape) -> String {
        format!(
            "davinci production reach: shape={} stage={:?} templates={} accepted={} permille={} ready={} legacy={:?} rejected={} routed_vapor={} unrecorded={} sfc_errors={:?} compared={} divergences={}",
            shape.id(),
            shape.stage(),
            self.templates,
            self.accepted,
            self.permille(),
            self.ready,
            self.legacy,
            self.rejected,
            self.routed_vapor,
            self.unrecorded,
            self.sfc_errors,
            self.compared,
            self.divergences.len(),
        )
    }
}

/// The committed `[reach]` floor for one shape.
#[derive(Debug, Clone, Copy)]
pub struct Floor {
    pub accepted_min: u64,
    pub ready_min: u64,
    pub templates_min: u64,
}

/// Read the `[reach]` section of `docs/next/plan/reach-budgets.toml`.
pub fn floors() -> BTreeMap<String, Floor> {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../docs/next/plan/reach-budgets.toml"
    );
    let text = std::fs::read_to_string(path).expect("read docs/next/plan/reach-budgets.toml");
    let budgets: toml::Table = text.parse().expect("parse reach-budgets.toml");
    let reach = budgets
        .get("reach")
        .and_then(toml::Value::as_table)
        .expect("reach-budgets.toml must carry a [reach] section");
    let field = |entry: &toml::Table, id: &str, key: &str| -> u64 {
        let value = entry
            .get(key)
            .and_then(toml::Value::as_integer)
            .unwrap_or_else(|| panic!("[reach].{id} must carry an integer `{key}`"));
        u64::try_from(value).unwrap_or_else(|_| panic!("[reach].{id}.{key} must be >= 0"))
    };
    let mut floors = BTreeMap::new();
    for (id, entry) in reach {
        let Some(entry) = entry.as_table() else {
            continue;
        };
        floors.insert(
            id.clone(),
            Floor {
                accepted_min: field(entry, id, "accepted_min"),
                ready_min: field(entry, id, "ready_min"),
                templates_min: field(entry, id, "templates_min"),
            },
        );
    }
    floors
}
