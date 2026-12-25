//! The refusal catalogue is closed: every bucket is either source-covered,
//! direct-L2-covered, a defensive guard around an already-filtered helper, or a
//! retired bucket kept stable for census output. Original providers remain
//! explicitly unavailable until their actual File-qualified receipt joins them.

use std::vec::Vec;

use vize_compiler_emitter::targets::dom::artifact::UnsupportedReason as Reason;

const SOURCE: &[Reason] = &[
    Reason::ArrayBuiltinCannotUseSlotObject,
    Reason::BindNameNotJs,
    Reason::BindValueNotJs,
    Reason::CustomDirectiveExprNotJs,
    Reason::DuplicateClassBinding,
    Reason::DuplicateStyleBinding,
    Reason::ForSourceNotJs,
    Reason::HtmlExpressionNotJs,
    Reason::IfConditionNotJs,
    Reason::MemoExpressionNotJs,
    Reason::ModelArgumentNotJs,
    Reason::ObjectOnHandlerNotJs,
    Reason::OnHandlerNotJs,
    Reason::OnNameNotJs,
    Reason::ShowExpressionNotJs,
    Reason::SlotDefaultShape,
    Reason::SlotNameUnderscore,
    Reason::SlotOutletNameNotJs,
    Reason::SlotsSpreadShape,
    Reason::SlotsSpreadValueNotJs,
    Reason::TextDirectiveExpressionNotJs,
    Reason::TextExpressionNotEmittable,
    Reason::UnsupportedBindingKind,
];

const DIRECT: &[Reason] = &[
    Reason::EmptyCompoundText,
    Reason::ForAliasNotEmittable,
    Reason::ForItemShape,
    Reason::HostForLoop,
    Reason::IfBranchShape,
    Reason::IfWithoutBranches,
    Reason::MissingTextFacts,
    Reason::ModelExpressionNotJs,
    Reason::SlotFactsMissingGroup,
    Reason::TemplateDynamicKeyEmpty,
];

const GUARD_ONLY: &[Reason] = &[
    Reason::ArrayChildTextRun,
    Reason::BindRequiresStaticName,
    Reason::EmptyTextRun,
    Reason::LoneObjectArgument,
    Reason::OnNameNotStatic,
    Reason::SlotOutletPropKind,
    Reason::TemplateUnwrapShape,
    Reason::TextRunContainsNonText,
    Reason::WalkIdOverflow,
];

/// `prefix_identifiers` lane refusals: the shipped lane reports a
/// non-recoverable diagnostic or has no behavior to mirror.
const PREFIX_LANE: &[Reason] = &[
    Reason::PrefixExpressionKind,
    Reason::PrefixExpressionRejected,
];

/// Inline render-function refusals (P3-17), covered by `emit_hoist_gap.rs`
/// under the production SFC option shape. `_unref` across reordered slots
/// now registers at the authored read, so that bucket is retired.
const INLINE_LANE: &[Reason] = &[Reason::HoistConstantGap];

/// Build-shape refusals: the option is real but this build cannot honour
/// it (`--no-default-features` drops the `std`-only TS lane).
const PORTABILITY: &[Reason] = &[Reason::TypeScriptLaneUnavailable];

/// Original For emission awaits the actual File-qualified header provider.
/// Its private constructor belongs to the original File factory laws; the
/// neutral emitter cannot create a direct fixture by fabricating its ID.
const ORIGINAL_PROVIDER: &[Reason] = &[Reason::OriginalForProviderUnavailable];

const RETIRED: &[Reason] = &[
    Reason::BareStyleAttributeWithDynamicStyle,
    Reason::CreateSlotsMissingSlotTemplate,
    Reason::DynamicOnHasModifiers,
    Reason::ObjectBindHasModifiers,
    Reason::ObjectOnHasModifiers,
    Reason::UnrefAcrossReorderedSlots,
];

#[test]
fn reason_catalogue_is_fully_accounted_for() {
    let mut accounted = Vec::new();
    accounted.extend_from_slice(SOURCE);
    accounted.extend_from_slice(DIRECT);
    accounted.extend_from_slice(GUARD_ONLY);
    accounted.extend_from_slice(RETIRED);
    accounted.extend_from_slice(PREFIX_LANE);
    accounted.extend_from_slice(PORTABILITY);
    accounted.extend_from_slice(INLINE_LANE);
    accounted.extend_from_slice(ORIGINAL_PROVIDER);

    let mut accounted_codes = accounted
        .iter()
        .map(|reason| reason.code())
        .collect::<Vec<_>>();
    accounted_codes.sort_unstable();
    accounted_codes.dedup();
    assert_eq!(
        accounted_codes.len(),
        accounted.len(),
        "reason coverage contains a duplicate bucket"
    );

    let mut expected_codes = Reason::ALL
        .iter()
        .map(|reason| reason.code())
        .collect::<Vec<_>>();
    expected_codes.sort_unstable();
    assert_eq!(accounted_codes, expected_codes);
}
