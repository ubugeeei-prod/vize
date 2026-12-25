use vize_ir_l1::markup::TagAnalysisKind;
use vize_shared_lib::{
    Span,
    analysis::{
        Analysis, AnalysisConsumer, AnalysisProducer, AnalysisRegistry, AnalysisTable,
        AnalysisView, Demand, ProducerEntry, ids,
    },
    diag::verify::{WitnessCheck, WitnessChecks, WitnessGroup},
    pass::AnalysisId,
};

use crate::rules::a11y::helpers::ARIA_UNSUPPORTED_ELEMENTS;

use super::{
    Evidence, NativeAttributeFact, NativeBindingKind, NativeHeaderFact, NativeUnsupportedAriaFact,
};

/// Original authored header fact group, scoped to one genuine element.
pub struct NativeLintHeaders;
impl Analysis for NativeLintHeaders {
    const ID: AnalysisId = ids::ORIGINAL_LINT_HEADERS;
    const NAME: &'static str = "native-lint-headers";
    const STRATUM: u8 = 0;
    const DEPENDS: Demand = Demand::NONE;
    type Key = u32;
    type Value = NativeHeaderFact;
}
impl AnalysisProducer<Evidence> for NativeLintHeaders {
    fn produce(evidence: &Evidence, _: &AnalysisView<'_>) -> AnalysisTable<Self> {
        [(evidence.header_key, evidence.header.clone())]
            .into_iter()
            .collect()
    }
}
impl WitnessGroup for NativeLintHeaders {
    fn fact_span(_: &u32, header: &NativeHeaderFact) -> Span {
        header.span
    }
}

/// Checked original authored attributes, with their real attribute ordinals.
pub struct NativeLintAttributes;
impl Analysis for NativeLintAttributes {
    const ID: AnalysisId = ids::ORIGINAL_LINT_ATTRIBUTES;
    const NAME: &'static str = "native-lint-attributes";
    const STRATUM: u8 = 0;
    const DEPENDS: Demand = Demand::NONE;
    type Key = u32;
    type Value = NativeAttributeFact;
}
impl AnalysisProducer<Evidence> for NativeLintAttributes {
    fn produce(evidence: &Evidence, _: &AnalysisView<'_>) -> AnalysisTable<Self> {
        evidence.attributes.iter().cloned().collect()
    }
}
impl WitnessGroup for NativeLintAttributes {
    fn fact_span(_: &u32, attribute: &NativeAttributeFact) -> Span {
        attribute.span
    }
}

/// Authored rule counterexamples, derived solely from genuine header and attrs.
pub struct NativeUnsupportedAria;
impl Analysis for NativeUnsupportedAria {
    const ID: AnalysisId = ids::ORIGINAL_UNSUPPORTED_ARIA;
    const NAME: &'static str = "native-unsupported-aria";
    const STRATUM: u8 = 1;
    const DEPENDS: Demand = Demand::NONE
        .with(ids::ORIGINAL_LINT_HEADERS)
        .with(ids::ORIGINAL_LINT_ATTRIBUTES);
    type Key = u32;
    type Value = NativeUnsupportedAriaFact;
}
impl AnalysisProducer<Evidence> for NativeUnsupportedAria {
    fn produce(_: &Evidence, inputs: &AnalysisView<'_>) -> AnalysisTable<Self> {
        let (Ok(headers), Ok(attributes)) = (
            inputs.get::<NativeLintHeaders>(),
            inputs.get::<NativeLintAttributes>(),
        ) else {
            return AnalysisTable::default();
        };
        let Some((header_key, header)) = headers.iter().next() else {
            return AnalysisTable::default();
        };
        // This is the exact registered lint rule's authored-name contract, not
        // a DOM/runtime classification or a legacy semantic helper invocation.
        if header.kind == TagAnalysisKind::Component
            || !ARIA_UNSUPPORTED_ELEMENTS.contains(&header.tag.as_str())
            || attributes.iter().any(|(_, attr)| {
                attr.kind == NativeBindingKind::Static
                    && attr.name.eq_ignore_ascii_case("is")
                    && attr
                        .value
                        .as_deref()
                        .is_some_and(|value| value.starts_with("vue:"))
            })
        {
            return AnalysisTable::default();
        }
        attributes
            .iter()
            .filter(|(_, attr)| {
                attr.kind != NativeBindingKind::Other
                    && (attr
                        .name
                        .get(..5)
                        .is_some_and(|prefix| prefix.eq_ignore_ascii_case("aria-"))
                        || attr.name.eq_ignore_ascii_case("role"))
            })
            .map(|(key, attr)| {
                (
                    *key,
                    NativeUnsupportedAriaFact {
                        header: *header_key,
                        span: attr.span,
                    },
                )
            })
            .collect()
    }
}
impl WitnessGroup for NativeUnsupportedAria {
    fn fact_span(_: &u32, fact: &NativeUnsupportedAriaFact) -> Span {
        fact.span
    }
}

/// The complete demand for the future witnessed rule consumer.
pub struct UnsupportedAriaDemand;
impl AnalysisConsumer for UnsupportedAriaDemand {
    const NAME: &'static str = "a11y/aria-unsupported-elements";
    const DEMAND: Demand = Demand::NONE
        .with(ids::ORIGINAL_LINT_HEADERS)
        .with(ids::ORIGINAL_LINT_ATTRIBUTES)
        .with(ids::ORIGINAL_UNSUPPORTED_ARIA);
}

pub(super) static REGISTRY: AnalysisRegistry<Evidence> = AnalysisRegistry::new(&[
    ProducerEntry::of::<NativeLintHeaders>(),
    ProducerEntry::of::<NativeLintAttributes>(),
    ProducerEntry::of::<NativeUnsupportedAria>(),
]);
pub(super) static CHECKS: WitnessChecks = WitnessChecks::new(&[
    WitnessCheck::of::<NativeLintHeaders>(),
    WitnessCheck::of::<NativeLintAttributes>(),
    WitnessCheck::of::<NativeUnsupportedAria>(),
]);
