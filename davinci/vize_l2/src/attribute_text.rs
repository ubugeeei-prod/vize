//! Neutral rooted text views from a privately complete semantic owner.
//!
//! Raw Parts, equal headers, cloned attributes and arbitrary lookup indices
//! cannot construct these name/value capabilities. Projected text remains
//! unavailable. Grammar and original-source custody remain producer contracts.

use crate::op::{Attribute, Op, Region};
use vize_l0::js_string::JsStringValue;

pub use crate::artifact::{
    ClosedTextHeader, CompleteTextFile, CompleteTextTemplate, PreparedTextAttributes,
    RejectedTextTemplate, SemanticBuilder, SemanticRegion, TextBuildError,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AttributeTextValue<'a> {
    Boolean,
    Text(JsStringValue<'a>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ForeignAttribute;

/// No original-source or projected-channel authority is implied by this view.
#[derive(Clone, Copy)]
pub struct TextRoot<'o, 'a> {
    owner: TextOwner<'o, 'a>,
}

// Both variants retain a private complete owner. A public ordinary File/root
// cannot construct either variant or turn sparse absence into identity.
#[derive(Clone, Copy)]
enum TextOwner<'o, 'a> {
    Template(&'o CompleteTextTemplate<'a>),
    File(&'o CompleteTextFile<'a>),
}

impl<'o, 'a> TextOwner<'o, 'a> {
    fn template(self) -> &'o crate::artifact::L2Template<'a> {
        match self {
            Self::Template(owner) => owner.template(),
            Self::File(owner) => owner.file().artifact(),
        }
    }

    fn changed_name(self, attribute: &Attribute<'a>) -> Option<JsStringValue<'a>> {
        match self {
            Self::Template(owner) => owner.changed_name(attribute),
            Self::File(owner) => owner.changed_name(attribute),
        }
    }

    fn changed_value(self, attribute: &Attribute<'a>) -> Option<JsStringValue<'a>> {
        match self {
            Self::Template(owner) => owner.changed_value(attribute),
            Self::File(owner) => owner.changed_value(attribute),
        }
    }
}
#[derive(Clone, Copy)]
pub struct TextRegion<'o, 'a> {
    root: TextRoot<'o, 'a>,
    actual: &'o Region<'a>,
}
#[derive(Clone, Copy)]
pub struct TextOp<'o, 'a> {
    root: TextRoot<'o, 'a>,
    actual: &'o Op<'a>,
}
#[derive(Clone, Copy)]
pub struct TextHeader<'o, 'a> {
    root: TextRoot<'o, 'a>,
    actual: &'o [Attribute<'a>],
}
#[derive(Clone, Copy)]
/// Equal raw headers cannot manufacture a certified slot:
///
/// ```compile_fail
/// use vize_l0::{Allocator, Span};
/// use vize_l2::{attribute_text::{SemanticBuilder, TextSlot}, op::Attribute};
/// let arena = Allocator::new();
/// let complete = SemanticBuilder::new(&arena, "").unwrap().finish().unwrap();
/// let foreign = Attribute { name: "x", value: Some("&amp;"), span: Span::new(0, 0) };
/// let slot = TextSlot { root: complete.view(), actual: &foreign };
/// slot.value();
/// ```
pub struct TextSlot<'o, 'a> {
    root: TextRoot<'o, 'a>,
    actual: &'o Attribute<'a>,
}

impl<'a> CompleteTextTemplate<'a> {
    pub fn view(&self) -> TextRoot<'_, 'a> {
        TextRoot {
            owner: TextOwner::Template(self),
        }
    }
}

impl<'a> CompleteTextFile<'a> {
    pub fn view(&self) -> TextRoot<'_, 'a> {
        TextRoot {
            owner: TextOwner::File(self),
        }
    }
}

impl<'o, 'a> TextRoot<'o, 'a> {
    pub fn region(self) -> TextRegion<'o, 'a> {
        TextRegion {
            root: self,
            actual: self.owner.template().root(),
        }
    }
}

impl<'o, 'a> TextRegion<'o, 'a> {
    pub fn ops(self) -> impl Iterator<Item = TextOp<'o, 'a>> {
        self.actual.ops.iter().map(move |actual| TextOp {
            root: self.root,
            actual,
        })
    }
}

impl<'o, 'a> TextOp<'o, 'a> {
    pub fn raw(self) -> &'o Op<'a> {
        self.actual
    }

    pub fn header(self) -> Option<TextHeader<'o, 'a>> {
        let actual = match self.actual {
            Op::Element(op) => op.attributes.as_slice(),
            Op::Component(op) => op.attributes.as_slice(),
            _ => return None,
        };
        Some(TextHeader {
            root: self.root,
            actual,
        })
    }

    /// Only actual owned header children are currently admitted by the facade.
    pub fn children(self) -> Option<TextRegion<'o, 'a>> {
        let actual = match self.actual {
            Op::Element(op) => &op.children,
            Op::Component(op) => &op.children,
            _ => return None,
        };
        Some(TextRegion {
            root: self.root,
            actual,
        })
    }

    /// Slot/model/branch/fragment projected text has no certificate in this API.
    pub fn projected_text(self) -> Option<JsStringValue<'a>> {
        None
    }
}

impl<'o, 'a> TextHeader<'o, 'a> {
    pub fn attributes(self) -> impl Iterator<Item = TextSlot<'o, 'a>> {
        self.actual.iter().map(move |actual| TextSlot {
            root: self.root,
            actual,
        })
    }
}

impl<'o, 'a> TextSlot<'o, 'a> {
    pub fn attribute(self) -> &'o Attribute<'a> {
        self.actual
    }

    /// Semantic name from this exact rooted slot, including UTF16 code units.
    pub fn name(self) -> JsStringValue<'a> {
        self.root
            .owner
            .changed_name(self.actual)
            .unwrap_or(JsStringValue::Utf8(self.actual.name))
    }

    pub fn name_for(self, actual: &Attribute<'a>) -> Result<JsStringValue<'a>, ForeignAttribute> {
        if !core::ptr::eq(self.actual, actual) {
            return Err(ForeignAttribute);
        }
        Ok(self.name())
    }

    pub fn value(self) -> AttributeTextValue<'a> {
        match self.actual.value {
            None => AttributeTextValue::Boolean,
            Some(raw) => AttributeTextValue::Text(
                self.root
                    .owner
                    .changed_value(self.actual)
                    .unwrap_or(JsStringValue::Utf8(raw)),
            ),
        }
    }

    pub fn value_for(
        self,
        actual: &Attribute<'a>,
    ) -> Result<AttributeTextValue<'a>, ForeignAttribute> {
        if !core::ptr::eq(self.actual, actual) {
            return Err(ForeignAttribute);
        }
        Ok(self.value())
    }
}
