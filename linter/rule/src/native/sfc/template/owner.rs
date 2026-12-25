//! Retain the real Descriptor and its original selected content block together.

use super::super::{NativeSfcLintRefusal as Refusal, envelope};
use vize_ir_l1::{
    container::{
        Vue,
        vue::{DescriptorOptions, L1Ir},
    },
    markup::{SelectedTemplateComponent, SurfaceParseOptions},
};
use vize_shared_lib::{
    Allocator, SourceRoot,
    config::{VueDialect, VueVersion},
};

/// A normal original-SFC owner; callers cannot supply raw content spans or
/// replace it with a same-buffer bare template or setup owner.
///
/// ```compile_fail
/// use vize_linter_rule::native::sfc::NativeSfcTemplateOwner;
/// let owner = NativeSfcTemplateOwner {};
/// ```
/// ```compile_fail
/// use vize_linter_rule::native::sfc::NativeSfcTemplateOwner;
/// fn cloneable<T: Clone>() {}
/// cloneable::<NativeSfcTemplateOwner<'static>>();
/// ```
pub struct NativeSfcTemplateOwner<'a> {
    l1ir: L1Ir<'a>,
    template: SelectedTemplateComponent<'a>,
}

impl<'a> NativeSfcTemplateOwner<'a> {
    /// Parse `source`, or say why the native engine does not take it.
    pub fn parse_in(allocator: &'a Allocator, source: &'a str) -> Result<Self, Refusal> {
        SourceRoot::new(source).map_err(Refusal::Source)?;
        let descriptor = Vue.observe_descriptor(
            allocator,
            source,
            DescriptorOptions {
                version: VueVersion::V3,
                dialect: VueDialect::Vue,
                template: SurfaceParseOptions::default(),
            },
        );
        envelope::check_template_only(&descriptor)?;
        let admitted = descriptor.admitted().map_err(|_| Refusal::SourceMismatch)?;
        let original = admitted.template().ok_or(Refusal::SourceMismatch)?;
        let template = SelectedTemplateComponent::parse_in(allocator, admitted)
            .map_err(Refusal::Parse)?
            .ok_or(Refusal::SourceMismatch)?;
        if original.container_index() != template.template_index()
            || original.block().span() != template.component().block().span()
            || !core::ptr::eq(
                original.block().source(),
                template.component().block().source(),
            )
            || !core::ptr::eq(source, template.component().block().root_source())
        {
            return Err(Refusal::SourceMismatch);
        }
        crate::native::admission::selected_component(&template).map_err(Refusal::Template)?;
        Ok(Self {
            l1ir: descriptor,
            template,
        })
    }

    /// Returns the complete original SFC source.
    #[must_use]
    pub fn source(&self) -> &'a str {
        self.l1ir.source()
    }

    /// Returns the original descriptor observation.
    #[must_use]
    pub fn l1ir(&self) -> &L1Ir<'a> {
        &self.l1ir
    }

    /// Deprecated spelling of [`Self::l1ir`], borrowing the same original descriptor.
    #[deprecated(note = "use `l1ir` instead")]
    #[must_use]
    pub fn descriptor(&self) -> &L1Ir<'a> {
        self.l1ir()
    }

    /// Returns the original selected template component.
    #[must_use]
    pub fn template(&self) -> &SelectedTemplateComponent<'a> {
        &self.template
    }
}
