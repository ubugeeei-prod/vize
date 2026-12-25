//! Original attribute-value preparation without expression or target admission.

use super::origin::Origin;
use super::{AttributeOperandError, AttributeView, SelectedTemplateComponent};
use crate::embed::{EmbedSource, prepare_attribute_value};
use vize_shared_lib::Span;

mod failure;
mod frame;
pub use failure::AttributeValueFailure;
use frame::Frame;

/// A normally owned receipt from one original attribute preparation event.
/// Its source and complete decode map are kept unchanged. Neither caller source
/// coordinates nor an ordinary `EmbedSource` can manufacture this receipt.
/// It does not classify a directive, validate a target name or complete a File.
///
/// ```compile_fail
/// use vize_ir_l1::markup::AttributeValueOperand;
/// fn requires_clone<T: Clone>() {}
/// requires_clone::<AttributeValueOperand<'static>>();
/// ```
///
/// ```compile_fail
/// use vize_ir_l1::{embed::EmbedSource, markup::AttributeValueOperand};
/// fn fabricated(source: EmbedSource<'static>) -> AttributeValueOperand<'static> {
///     AttributeValueOperand { origin: panic!(), frame: panic!(), source }
/// }
/// ```
pub struct AttributeValueOperand<'a> {
    origin: Origin<'a>,
    frame: Frame,
    source: EmbedSource<'a>,
}

impl<'a> SelectedTemplateComponent<'a> {
    /// Prepare the complete value during this actual opening-header visit.
    /// Original membership, recovery and complete token geometry are checked
    /// before the existing attribute-context decoder is called exactly once.
    /// No JavaScript parse or target-specific name policy is involved.
    pub fn observe_attribute_value(
        &self,
        attribute: AttributeView<'_, 'a>,
    ) -> Result<AttributeValueOperand<'a>, AttributeValueFailure<'a>> {
        let prepare = || {
            Origin::check_original_header(self, &attribute)?;
            let origin = Origin::from_attribute(self, &attribute)?;
            let frame = Frame::original(&origin, &attribute)?;
            let source = prepare_attribute_value(
                self.component().allocator(),
                origin.block.root_source(),
                origin.value_span,
            )
            .map_err(AttributeOperandError::Source)?;
            Ok(AttributeValueOperand {
                origin,
                frame,
                source,
            })
        };
        prepare().map_err(|kind| AttributeValueFailure::original(kind, &attribute))
    }
}

impl<'a> AttributeValueOperand<'a> {
    /// Readonly source coordinates alone do not transfer original-token authority.
    #[must_use]
    pub const fn source(&self) -> EmbedSource<'a> {
        self.source
    }
    #[must_use]
    pub const fn raw_value(&self) -> &'a str {
        self.origin.raw_value
    }
    #[must_use]
    pub const fn name_span(&self) -> Span {
        self.origin.name_span
    }
    /// Complete authored content, excluding quote bytes.
    #[must_use]
    pub const fn value_span(&self) -> Span {
        self.origin.value_span
    }
    /// Complete original value frame, including quotes when present.
    #[must_use]
    pub const fn full_value_span(&self) -> Span {
        self.frame.value
    }
    #[must_use]
    pub const fn equals_span(&self) -> Span {
        self.frame.equals
    }
    #[must_use]
    pub const fn quote_spans(&self) -> Option<(Span, Span)> {
        self.frame.quotes
    }
    /// Short join with the same original selected Component and Attribute token.
    /// Equal authored bytes, ranges or copied source maps cannot mint this view.
    pub fn admitted_for<'s>(
        &'s self,
        selected: &'s SelectedTemplateComponent<'a>,
        attribute: AttributeView<'s, 'a>,
    ) -> Option<AttributeValueView<'s, 'a>> {
        self.origin
            .matches(selected, &attribute)
            .then_some(AttributeValueView {
                owner: self,
                selected,
                attribute,
            })
    }
    /// Consuming transfer deliberately discards the original header receipt.
    #[must_use]
    pub fn into_source(self) -> EmbedSource<'a> {
        self.source
    }
}

/// An original value observation at its actual current header event.
/// The borrowed join has no File, Element factory or target eligibility authority.
pub struct AttributeValueView<'s, 'a> {
    owner: &'s AttributeValueOperand<'a>,
    selected: &'s SelectedTemplateComponent<'a>,
    attribute: AttributeView<'s, 'a>,
}
impl<'s, 'a> AttributeValueView<'s, 'a> {
    #[must_use]
    pub fn selected(&self) -> &'s SelectedTemplateComponent<'a> {
        self.selected
    }
    #[must_use]
    pub fn attribute(&self) -> &AttributeView<'s, 'a> {
        &self.attribute
    }
    #[must_use]
    pub fn observation(&self) -> &'s AttributeValueOperand<'a> {
        self.owner
    }
}

#[cfg(test)]
mod tests;
