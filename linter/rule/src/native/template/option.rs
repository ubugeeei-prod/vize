//! Original first-option header observations, never decoded text/value facts.

use super::{NativeTemplateAttributeKind, NativeTemplateElement, NativeTemplateLintRefusal};
use vize_ir_l1::markup::{Element, OwnedComponent};
use vize_shared_lib::Span;

/// Raw authored attribute syntax. `Absent` does not establish a text value.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeTemplateOptionValue<'a> {
    /// No `value` attribute was authored on the option.
    Absent,
    /// A plain static `value` attribute with opaque authored content.
    Static {
        /// Exact authored value content, when present.
        value: Option<&'a str>,
        /// Complete original attribute range.
        range: Span,
    },
    /// A bound value whose expression remains opaque.
    Bound {
        /// Complete original binding range.
        range: Span,
    },
}

/// A header candidate becomes observable only inside the completed select.
/// The one walk creates only the first direct option's constant-size record.
#[derive(Clone, Copy)]
pub struct NativeFirstOptionData<'o, 'a> {
    pub(in crate::native) component: &'o OwnedComponent<'a>,
    pub(in crate::native) select: &'o Element<'a>,
    pub(super) opening: Span,
    pub(super) value: NativeTemplateOptionValue<'a>,
}

impl<'o, 'a> NativeFirstOptionData<'o, 'a> {
    pub(in crate::native) fn from_checked(
        view: &NativeTemplateElement<'o, 'a>,
        opening: Span,
    ) -> Result<Self, NativeTemplateLintRefusal> {
        let original = view.original();
        let select = original
            .parent_element()
            .ok_or(NativeTemplateLintRefusal::SourceMismatch)?;
        if original.surface().tag() != "option" || select.tag() != "select" {
            return Err(NativeTemplateLintRefusal::SourceMismatch);
        }
        let mut value = NativeTemplateOptionValue::Absent;
        for attribute in view.attributes() {
            match attribute.kind() {
                NativeTemplateAttributeKind::Static {
                    name: "value",
                    value: raw,
                } if matches!(value, NativeTemplateOptionValue::Absent) => {
                    value = NativeTemplateOptionValue::Static {
                        value: raw,
                        range: attribute.range(),
                    };
                }
                NativeTemplateAttributeKind::Bind { name: "value", .. }
                | NativeTemplateAttributeKind::DynamicBind { .. } => {
                    value = NativeTemplateOptionValue::Bound {
                        range: attribute.range(),
                    };
                }
                _ => {}
            }
        }
        Ok(Self {
            component: original.component(),
            select,
            opening,
            value,
        })
    }
}

/// A borrowed first-header token issued to one actual frozen callback.
/// Its component/select and current stored-first identity are checked again
/// before observing a value or issuing an opening-only diagnostic.
///
/// ```compile_fail
/// use vize_linter_rule::native::template::NativeTemplateFirstOption;
/// let proof = NativeTemplateFirstOption {};
/// ```
pub struct NativeTemplateFirstOption<'s, 'o, 'a> {
    pub(in crate::native) data: &'s NativeFirstOptionData<'o, 'a>,
    pub(in crate::native) issuer: (usize, usize),
}
