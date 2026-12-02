//! Per-emission imports carry actual aliases without changing the fixed-mask ABI.
use super::super::{DomEmitMode, UnsupportedReason, helper::Helper};
use super::{DomEmitOptions, EmitError, L2Analyses, Lowered, emit_dom_observed_into_with_aliases};
use crate::{
    targets::dom::artifact::{DomEmitSections, buf::DomRecorded},
    write::{NoLinks, SpanLink},
};
use alloc::vec::Vec;
use vize_l0::String;

/// Ordinary aliases supplied by the original owning frontend's binding analysis.
/// They carry no source, cooked-text or native-admission certificate.
#[derive(Debug, Clone, Copy)]
pub struct SlotProbeAliases<'a> {
    pub is_slot: &'a str,
    pub is_vnode: &'a str,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct DomEmitAliases<'a> {
    pub slot_probe: Option<SlotProbeAliases<'a>>,
    pub helpers: &'a [DomHelperAlias<'a>],
}

/// An explicit per-export alias request; this carries no source authority.
#[derive(Debug, Clone, Copy)]
pub struct DomHelperAlias<'a> {
    pub export: &'a str,
    pub alias: &'a str,
}

pub(in crate::targets::dom::artifact) const SUPPORTED_HELPERS: [Helper; 4] = [
    Helper::ResolveComponent,
    Helper::Fragment,
    Helper::CreateVNode,
    Helper::IsVNode,
];

/// Canonical names to reserve before emission, not the used-import set.
pub fn canonical_dom_helpers() -> impl Iterator<Item = (&'static str, &'static str)> {
    Helper::ALL
        .into_iter()
        .map(|helper| (helper.name(), helper.alias()))
}

/// Exports whose typed writes support an override in this additive entry.
pub fn supported_dom_helper_aliases() -> impl Iterator<Item = (&'static str, &'static str)> {
    SUPPORTED_HELPERS
        .into_iter()
        .map(|helper| (helper.name(), helper.alias()))
}

/// An actual ordered import from the selected Vue runtime module/global.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DomRuntimeImport {
    pub export: &'static str,
    pub alias: String,
}

/// The actual source of all helper imports/destructures in this emission.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DomRuntimeSource {
    Module(String),
    Global(String),
}

/// The additive emission result for frontends that own custom lexical aliases.
/// This is distinct from `DomEmit`, whose helper mask keeps its fixed-alias ABI.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DomEmitWithImports {
    pub preamble: String,
    pub code: String,
    pub sections: DomEmitSections,
    pub imports: Vec<DomRuntimeImport>,
    pub runtime: DomRuntimeSource,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedDomEmitWithImports {
    pub emit: DomEmitWithImports,
    pub links: Vec<SpanLink>,
    pub composed: Vec<(usize, SpanLink)>,
}

pub fn emit_dom_with_imports<'f, P>(
    lowered: &'f Lowered<'_, P>,
    facts: &'f L2Analyses,
    options: &DomEmitOptions<'f>,
    aliases: DomEmitAliases<'_>,
) -> Result<DomEmitWithImports, EmitError> {
    validate_aliases(aliases)?;
    let observed = emit_dom_observed_into_with_aliases::<_, _, true>(
        lowered,
        facts,
        options,
        false,
        false,
        true,
        aliases,
        &mut NoLinks,
    )?;
    Ok(complete(observed, options))
}

pub fn emit_dom_recorded_with_imports<'f, P>(
    lowered: &'f Lowered<'_, P>,
    facts: &'f L2Analyses,
    options: &DomEmitOptions<'f>,
    aliases: DomEmitAliases<'_>,
) -> Result<RecordedDomEmitWithImports, EmitError> {
    validate_aliases(aliases)?;
    let mut recorded = DomRecorded::default();
    let observed = emit_dom_observed_into_with_aliases::<_, _, true>(
        lowered,
        facts,
        options,
        false,
        false,
        true,
        aliases,
        &mut recorded,
    )?;
    let (links, composed) =
        recorded.into_parts(lowered.artifact.source, observed.emit.code.as_str());
    Ok(RecordedDomEmitWithImports {
        emit: complete(observed, options),
        links: links.into_links(),
        composed,
    })
}

fn complete(
    observed: super::DomEmitObservation,
    options: &DomEmitOptions<'_>,
) -> DomEmitWithImports {
    DomEmitWithImports {
        preamble: observed.emit.preamble,
        code: observed.emit.code,
        sections: observed.emit.sections,
        imports: observed.actual_imports,
        runtime: match options.mode {
            DomEmitMode::Module => DomRuntimeSource::Module(options.runtime_module_name.into()),
            DomEmitMode::Function => DomRuntimeSource::Global(options.runtime_global_name.into()),
        },
    }
}

fn validate_aliases(aliases: DomEmitAliases<'_>) -> Result<(), EmitError> {
    if aliases.helpers.is_empty()
        && aliases
            .slot_probe
            .is_none_or(|probe| probe.is_slot == "_isSlot" && probe.is_vnode == "_isVNode")
    {
        return Ok(());
    }
    let invalid = || EmitError::unsupported(UnsupportedReason::RenderExpressionContract);
    let valid = |name: &str| {
        (name.starts_with('_') || name.starts_with('$'))
            && oxc_syntax::identifier::is_identifier_name(name)
    };
    for (index, requested) in aliases.helpers.iter().enumerate() {
        if !SUPPORTED_HELPERS
            .iter()
            .any(|helper| helper.name() == requested.export)
            || !valid(requested.alias)
            || aliases.helpers[..index]
                .iter()
                .any(|earlier| earlier.export == requested.export)
        {
            return Err(invalid());
        }
    }
    if let Some(probe) = aliases.slot_probe {
        if !valid(probe.is_slot)
            || !valid(probe.is_vnode)
            || probe.is_slot == "_slotValue"
            || aliases
                .helpers
                .iter()
                .any(|requested| requested.export == "isVNode" && requested.alias != probe.is_vnode)
        {
            return Err(invalid());
        }
    }
    let actual = |helper: Helper| {
        aliases
            .helpers
            .iter()
            .find(|request| request.export == helper.name())
            .map(|request| request.alias)
            .or_else(|| {
                matches!(helper, Helper::IsVNode)
                    .then(|| aliases.slot_probe.map(|probe| probe.is_vnode))
                    .flatten()
            })
            .unwrap_or_else(|| helper.alias())
    };
    for (index, helper) in Helper::ALL.into_iter().enumerate() {
        let name = actual(helper);
        if Helper::ALL[..index]
            .iter()
            .any(|earlier| actual(*earlier) == name)
            || aliases.slot_probe.map_or("_isSlot", |probe| probe.is_slot) == name
        {
            return Err(invalid());
        }
    }
    Ok(())
}
