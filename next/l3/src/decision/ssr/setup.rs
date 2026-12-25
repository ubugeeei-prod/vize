//! SSR reads retain the normal original setup and its completed template File.

use super::{SsrAnalysis, SsrTemplateBuildError};
use crate::decision::{DecisionAnalysis, DecisionTables, build};
use vize_ir_l2::{
    artifact::L2Template,
    file::{BindingRef, L2Ir, L2IrResolution},
    lang::js::{NativeSelectedSetup, NativeTemplateL2Ir, NativeTemplateView},
    resolution::Occurrence,
};
use vize_shared_lib::id::NodeId;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SsrSetupReadKind {
    SetupConst,
    SetupLet,
}

/// One immutable actual occurrence, not a name-based access policy.
pub struct SsrSetupRead<'owner, 'arena> {
    pub(super) occurrence: &'owner Occurrence<'arena>,
    pub(super) binding: BindingRef<'owner, 'arena>,
    pub(super) kind: SsrSetupReadKind,
}
impl<'owner, 'arena> SsrSetupRead<'owner, 'arena> {
    #[must_use]
    pub fn occurrence(&self) -> &'owner Occurrence<'arena> {
        self.occurrence
    }
    #[must_use]
    pub const fn binding(&self) -> BindingRef<'owner, 'arena> {
        self.binding
    }
    #[must_use]
    pub const fn kind(&self) -> SsrSetupReadKind {
        self.kind
    }
}

/// Complete original resolution and read list published together or absent.
pub struct SsrSetupExpression<'owner, 'arena> {
    pub(super) resolution: L2IrResolution<'owner, 'arena>,
    pub(super) access: SsrSetupAccess<'owner, 'arena>,
}

/// A Model retains its real ReadWrite occurrence without granting a normal
/// interpolation read. Only the dedicated Model value receiver consumes it.
pub(super) enum SsrSetupAccess<'owner, 'arena> {
    Literal,
    Read(SsrSetupRead<'owner, 'arena>),
    ModelValue,
}
impl core::fmt::Debug for SsrSetupExpression<'_, '_> {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.debug_struct("SsrSetupExpression")
            .field("node", &self.resolution.node())
            .field("read_count", &self.reads().len())
            .finish_non_exhaustive()
    }
}
impl<'owner, 'arena> SsrSetupExpression<'owner, 'arena> {
    #[must_use]
    pub const fn resolution(&self) -> L2IrResolution<'owner, 'arena> {
        self.resolution
    }
    #[must_use]
    pub fn reads(&self) -> &[SsrSetupRead<'owner, 'arena>] {
        match &self.access {
            SsrSetupAccess::Read(read) => core::slice::from_ref(read),
            SsrSetupAccess::Literal | SsrSetupAccess::ModelValue => &[],
        }
    }
    pub(super) fn is_model(&self) -> bool {
        matches!(self.access, SsrSetupAccess::ModelValue)
    }
}

/// Only the normally owned setup derives this same-File SSR analysis.
/// No neutral analysis, source, binding list or runtime policy can be paired.
/// ```compile_fail
/// use vize_ir_l2::lang::js::{NativeSelectedSetup, NativeTemplateView};
/// use vize_ir_l3::decision::{DecisionAnalysis, ssr::SelectedSetupSsrAnalysis};
/// fn forge<'v,'o,'a>(setup: &'v NativeSelectedSetup<'o,'a>,
///     template: NativeTemplateView<'o,'a>, analysis: DecisionAnalysis<'o,'a>) {
///     let _ = SelectedSetupSsrAnalysis { setup, template, analysis };
/// }
/// ```
/// ```compile_fail
/// use vize_ir_l2::lang::js::NativeSelectedSetup;
/// use vize_ir_l3::decision::ssr::build_selected_setup_ssr_decisions;
/// fn discard(setup: NativeSelectedSetup<'_, '_>) {
///     let result = build_selected_setup_ssr_decisions(&setup).unwrap();
///     drop(setup);
///     let _ = result.setup();
/// }
/// ```
pub struct SelectedSetupSsrAnalysis<'view, 'owner, 'arena> {
    setup: &'view NativeSelectedSetup<'owner, 'arena>,
    template: NativeTemplateView<'owner, 'arena>,
    analysis: DecisionAnalysis<'owner, 'arena>,
}
impl<'view, 'owner, 'arena> SelectedSetupSsrAnalysis<'view, 'owner, 'arena> {
    #[must_use]
    pub fn setup(&self) -> &'view NativeSelectedSetup<'owner, 'arena> {
        self.setup
    }
    #[must_use]
    pub fn l2ir(&self) -> &'owner L2Ir<'arena> {
        self.setup.l2ir()
    }
    #[must_use]
    pub fn owner(&self) -> &'owner NativeTemplateL2Ir<'arena> {
        self.template.owner()
    }
    #[must_use]
    pub fn original_attributes(
        &self,
    ) -> Option<&crate::decision::OriginalAttributeAnalysis<'owner, 'arena>> {
        self.analysis.original_attributes()
    }
    #[must_use]
    pub fn artifact(&self) -> &'owner L2Template<'arena> {
        self.l2ir().artifact()
    }
    #[must_use]
    pub fn tables(&self) -> &DecisionTables {
        self.analysis.tables()
    }
    #[must_use]
    pub fn ssr(&self) -> Option<&SsrAnalysis<'owner, 'arena>> {
        self.analysis.ssr()
    }
    #[must_use]
    pub fn expression(&self, node: NodeId) -> Option<&SsrSetupExpression<'owner, 'arena>> {
        self.ssr()?.expression(node)
    }
}

/// Join original immutable reads in the existing sole canonical Enter stream.
/// Scope roles retain their actual IDs, which share the current setup root.
pub fn build_selected_setup_ssr_decisions<'view, 'owner, 'arena>(
    setup: &'view NativeSelectedSetup<'owner, 'arena>,
) -> Result<SelectedSetupSsrAnalysis<'view, 'owner, 'arena>, SsrTemplateBuildError> {
    let template = setup.owner().view().map_err(|_| {
        SsrTemplateBuildError::Decision(crate::decision::DecisionBuildError::IncompleteFile)
    })?;
    if template.owner().selected().has_styles() {
        return Err(SsrTemplateBuildError::StyledSource {
            span: vize_shared_lib::Span::new(0, setup.l2ir().artifact().source().len() as u32),
        });
    }
    let file = template.file().ok_or(SsrTemplateBuildError::Decision(
        crate::decision::DecisionBuildError::IncompleteFile,
    ))?;
    if !core::ptr::eq(file, setup.l2ir()) {
        return Err(SsrTemplateBuildError::Decision(
            crate::decision::DecisionBuildError::IncompleteFile,
        ));
    }
    let analysis = build::build_with_ssr_setup(setup).map_err(SsrTemplateBuildError::Decision)?;
    Ok(SelectedSetupSsrAnalysis {
        setup,
        template,
        analysis,
    })
}
