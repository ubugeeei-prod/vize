//! Sealed temporary observations from the single original admitted header.

use vize_ir_l1::markup::{AttributeView, DirectiveName, ElementView};
use vize_shared_lib::{SmallVec, Span};

use super::super::header::{AttributeBinding, CheckedAttribute};
use super::NativeTemplateAttributeProfile;

/// Source syntax only. Dynamic expressions and all values remain opaque.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeTemplateAttributeKind<'a> {
    /// Plain authored attribute syntax with an optional opaque literal value.
    Static {
        /// Exact authored attribute name.
        name: &'a str,
        /// Exact authored value content, when a value is present.
        value: Option<&'a str>,
    },
    /// A fixed, nonempty `v-bind` argument.
    Bind {
        /// Exact checked binding argument.
        name: &'a str,
        /// Original argument range.
        argument_range: Span,
    },
    /// A dynamic `v-bind` argument whose expression remains opaque.
    DynamicBind {
        /// Original dynamic argument range.
        argument_range: Span,
    },
    /// A fixed event argument whose handler expression remains opaque.
    On {
        /// Original event argument range.
        argument_range: Span,
    },
}

/// A genuine checked attribute; callers cannot construct raw-parts proofs.
/// Its actual component, element, ordinal and authored range remain owned.
///
/// ```compile_fail
/// use vize_linter_rule::native::template::NativeTemplateAttribute;
/// let proof = NativeTemplateAttribute {};
/// ```
/// A callback's retained proof cannot escape its actual short owner borrow:
/// ```compile_fail
/// use vize_linter_rule::native::template::{NativeTemplateAttribute, NativeTemplateElement};
/// fn escape<'a>(view: &NativeTemplateElement<'_, 'a>)
///     -> &'static NativeTemplateAttribute<'static, 'a> {
///     &view.attributes()[0]
/// }
/// ```
pub struct NativeTemplateAttribute<'o, 'a> {
    checked: CheckedAttribute<'o, 'a>,
    kind: NativeTemplateAttributeKind<'a>,
}

impl<'o, 'a> NativeTemplateAttribute<'o, 'a> {
    pub(in crate::native) fn from_checked(
        checked: CheckedAttribute<'o, 'a>,
        binding: AttributeBinding<'a>,
        profile: NativeTemplateAttributeProfile,
    ) -> Result<Self, Span> {
        let kind = match binding {
            AttributeBinding::Static { name, value }
                if name.bytes().all(|byte| {
                    byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b':' | b'.')
                }) =>
            {
                NativeTemplateAttributeKind::Static { name, value }
            }
            AttributeBinding::Bind { name, argument }
                if profile == NativeTemplateAttributeProfile::Bindings =>
            {
                NativeTemplateAttributeKind::Bind {
                    name,
                    argument_range: argument,
                }
            }
            AttributeBinding::DynamicBind { argument }
                if profile == NativeTemplateAttributeProfile::Bindings =>
            {
                NativeTemplateAttributeKind::DynamicBind {
                    argument_range: argument,
                }
            }
            AttributeBinding::On { argument }
                if profile == NativeTemplateAttributeProfile::Events =>
            {
                NativeTemplateAttributeKind::On {
                    argument_range: argument,
                }
            }
            _ => return Err(checked.range()),
        };
        Ok(Self { checked, kind })
    }

    /// Returns the original attribute observation retained by the checked header.
    #[must_use]
    pub fn original(&self) -> &AttributeView<'o, 'a> {
        self.checked.original()
    }
    /// Returns the complete original attribute range.
    #[must_use]
    pub fn range(&self) -> Span {
        self.checked.range()
    }
    pub(in crate::native) fn name_range(&self) -> Span {
        self.checked.name_range()
    }
    /// The exact once-computed original name/prefix/argument/modifier record.
    #[must_use]
    pub fn directive(&self) -> Option<DirectiveName> {
        self.checked.directive()
    }
    /// Returns the admitted source-syntax category.
    #[must_use]
    pub fn kind(&self) -> NativeTemplateAttributeKind<'a> {
        self.kind
    }
    /// Returns the original attribute value content, if one was authored.
    #[must_use]
    pub fn value(&self) -> Option<&'a str> {
        self.original()
            .surface()
            .value
            .as_ref()
            .map(|value| value.content.text)
    }
}

/// One actual element and its ordered checked header, valid only during dispatch.
/// Reading retained observations adds no original source/header walk.
/// The temporary SmallVec may spill; the driver drops it before child recursion.
///
/// ```compile_fail
/// use vize_linter_rule::native::template::NativeTemplateElement;
/// let proof = NativeTemplateElement {};
/// ```
pub struct NativeTemplateElement<'o, 'a> {
    original: ElementView<'o, 'a>,
    attributes: SmallVec<[NativeTemplateAttribute<'o, 'a>; 8]>,
    closed_select: bool,
    closed_textarea: bool,
    first_option: Option<super::NativeFirstOptionData<'o, 'a>>,
}

impl<'o, 'a> NativeTemplateElement<'o, 'a> {
    pub(in crate::native) fn new(
        original: ElementView<'o, 'a>,
        attributes: SmallVec<[NativeTemplateAttribute<'o, 'a>; 8]>,
    ) -> Self {
        Self {
            original,
            attributes,
            closed_select: false,
            closed_textarea: false,
            first_option: None,
        }
    }

    pub(in crate::native) fn admit_closed_select(
        &mut self,
        first: Option<super::NativeFirstOptionData<'o, 'a>>,
    ) -> Result<(), super::NativeTemplateLintRefusal> {
        if first.as_ref().is_some_and(|data| {
            !core::ptr::eq(data.component, self.original.component())
                || !core::ptr::eq(data.select, self.original.surface())
        }) {
            return Err(super::NativeTemplateLintRefusal::SourceMismatch);
        }
        self.first_option = first;
        self.closed_select = true;
        Ok(())
    }

    pub(super) fn first_option_data(&self) -> Option<&super::NativeFirstOptionData<'o, 'a>> {
        self.first_option.as_ref()
    }

    pub(in crate::native) fn admit_closed_textarea(&mut self) {
        self.closed_textarea = true;
    }

    /// Returns a closed-textarea capability after the bounded body was admitted.
    #[must_use]
    pub fn closed_textarea_owner(&self) -> Option<super::NativeTemplateClosedTextarea<'_, 'o, 'a>> {
        self.closed_textarea
            .then_some(super::NativeTemplateClosedTextarea { element: self })
    }

    /// Present only after this exact select's bounded children were checked.
    #[must_use]
    pub fn closed_select_owner(&self) -> Option<super::NativeTemplateClosedSelect<'_, 'o, 'a>> {
        self.closed_select
            .then_some(super::NativeTemplateClosedSelect { element: self })
    }

    /// Returns the original element observation.
    #[must_use]
    pub fn original(&self) -> &ElementView<'o, 'a> {
        &self.original
    }
    /// Returns the ordered checked attributes retained from the original header.
    #[must_use]
    pub fn attributes(&self) -> &[NativeTemplateAttribute<'o, 'a>] {
        &self.attributes
    }
}
