//! Unsealed access to the native callback host, for the tests of the linter.
//!
//! Outside tests only the drivers build a context or a checked view.

use vize_ir_l1::markup::{ComponentTagAnalysis, Element, ElementView, OwnedComponent};
use vize_shared_lib::{SmallVec, Span};

use super::NativeLintPolicy;
use super::sfc::{
    NativeSfcLintContext, NativeSfcLintOwner, NativeSfcTemplateLintContext, NativeSfcTemplateOwner,
};
use super::template::{
    NativeFirstOptionData, NativeTemplateAttribute, NativeTemplateAttributeProfile,
    NativeTemplateElement, NativeTemplateEventModifier, NativeTemplateFirstOption,
    NativeTemplateLintContext, NativeTemplateOwnerProfile,
};
use crate::lint_result::LintResult;

use header::{AttributeBinding, CheckedAttribute};

/// The one walk that admits owners and elements.
pub mod admission {
    pub use super::super::admission::{
        children, children_with_owner_profile, children_with_text_profile, component,
    };
}

/// The checks of an opening tag.
pub mod header {
    pub use super::super::header::{
        AttributeBinding, CheckedAttribute, event_binding, strict_binding, wide_binding,
    };
}

impl<'o, 'a> NativeTemplateLintContext<'o, 'a> {
    /// A context without a driver.
    pub fn for_test(
        policy: NativeLintPolicy<'o>,
        root: &'o ComponentTagAnalysis<'a>,
        filename: &'o str,
    ) -> Self {
        Self::new(policy, root, filename)
    }

    /// Report under this rule name from now on.
    pub fn set_rule(&mut self, name: &'static str) {
        self.current_rule = name;
    }

    /// Admit the owners of this profile from now on.
    pub fn set_owner_profile(&mut self, profile: NativeTemplateOwnerProfile) {
        self.current_owner_profile = profile;
    }

    /// Run as the callback of this rank from now on.
    pub fn set_callback(&mut self, ordinal: Option<usize>) {
        self.current_callback = ordinal;
    }

    /// What the driver returns.
    pub fn into_result(self) -> LintResult {
        self.finish()
    }
}

impl<'o, 'a> NativeSfcLintContext<'o, 'a> {
    /// A context without a driver.
    pub fn for_test(
        policy: NativeLintPolicy<'o>,
        owner: &'o NativeSfcLintOwner<'a>,
        filename: &'o str,
    ) -> Self {
        Self::new(policy, owner, filename)
    }

    /// Report under this rule name from now on.
    pub fn set_rule(&mut self, name: &'static str) {
        self.current_rule = name;
    }

    /// What the driver returns.
    pub fn into_result(self) -> LintResult {
        self.finish()
    }
}

impl<'o, 'a> NativeSfcTemplateLintContext<'o, 'a> {
    /// A context without a driver.
    pub fn for_test(
        policy: NativeLintPolicy<'o>,
        owner: &'o NativeSfcTemplateOwner<'a>,
        filename: &'o str,
    ) -> Self {
        Self::new(policy, owner, filename)
    }

    /// Report under this rule name from now on.
    pub fn set_rule(&mut self, name: &'static str) {
        self.current_rule = name;
    }

    /// Whether no rule reported yet.
    pub fn is_clean(&self) -> bool {
        self.diagnostics.is_empty()
    }

    /// What the driver returns.
    pub fn into_result(self) -> LintResult {
        self.finish()
    }
}

impl<'s, 'e, 'a> NativeTemplateEventModifier<'s, 'e, 'a> {
    /// The byte range of the token.
    pub fn range(&self) -> Span {
        self.range
    }

    /// A forged copy that claims another attribute and range.
    pub fn forged(&self, attribute: &'s NativeTemplateAttribute<'e, 'a>, range: Span) -> Self {
        Self {
            attribute,
            issuer: self.issuer,
            range,
            text: self.text,
        }
    }

    /// The attribute that the token was read from.
    pub fn attribute(&self) -> &'s NativeTemplateAttribute<'e, 'a> {
        self.attribute
    }
}

impl<'s, 'o, 'a> NativeTemplateFirstOption<'s, 'o, 'a> {
    /// The record behind the proof.
    pub fn data(&self) -> &'s NativeFirstOptionData<'o, 'a> {
        self.data
    }

    /// A forged proof over another record.
    pub fn forged(&self, data: &'s NativeFirstOptionData<'o, 'a>) -> Self {
        Self {
            data,
            issuer: self.issuer,
        }
    }
}

impl<'o, 'a> NativeFirstOptionData<'o, 'a> {
    /// The component and the select that the record belongs to.
    pub fn owners(&self) -> (&'o OwnedComponent<'a>, &'o Element<'a>) {
        (self.component, self.select)
    }
}

impl<'o, 'a> NativeTemplateAttribute<'o, 'a> {
    /// The view of an attribute that passed the header check.
    pub fn for_test(
        checked: CheckedAttribute<'o, 'a>,
        binding: AttributeBinding<'a>,
        profile: NativeTemplateAttributeProfile,
    ) -> Result<Self, Span> {
        Self::from_checked(checked, binding, profile)
    }
}

impl<'o, 'a> NativeTemplateElement<'o, 'a> {
    /// The view of an element over its checked attributes.
    pub fn for_test(
        original: ElementView<'o, 'a>,
        attributes: SmallVec<[NativeTemplateAttribute<'o, 'a>; 8]>,
    ) -> Self {
        Self::new(original, attributes)
    }
}
