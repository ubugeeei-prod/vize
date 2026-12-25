//! One native Vue component owner with complete default parser observations.
//! Reader admission remains separate from these source-backed observations.

use super::{ChildrenView, ElementView, OwnedComponent, SelectedTemplateComponent};
use crate::container::vue::AdmittedDescriptor;
use crate::markup::htmlish::surface::TagKindInfo;
use crate::markup::{ComponentSourceError, DirectiveAdmission, SurfaceError};
use vize_shared_lib::{Allocator, SourceBlock, Vec};

/// The ordinary default parser category before an own-pre header is removed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiagnosticTagKind {
    Element,
    Component,
    Slot,
    Template,
}

/// An observation cannot borrow an element from a different native owner.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiagnosticElementRefusal {
    DifferentOwner,
    IncompleteHeader,
    Unavailable,
}

/// A genuinely parsed bare template. It grants no Descriptor or File admission.
///
/// ```compile_fail
/// use vize_ir_l1::markup::{ComponentParse, DiagnosticComponent};
/// fn detached<'a>(carrier: ComponentParse<'a>) -> DiagnosticComponent<'a> {
///     DiagnosticComponent::from(carrier)
/// }
/// ```
#[derive(Debug)]
pub struct DiagnosticComponent<'a> {
    component: OwnedComponent<'a>,
    diagnostics: Vec<'a, SurfaceError>,
}

impl<'a> DiagnosticComponent<'a> {
    /// Parse this exact block once; no SFC wrapper or alternate tree is made.
    pub fn parse_in(
        allocator: &'a Allocator,
        block: SourceBlock<'a>,
    ) -> Result<Self, ComponentSourceError> {
        let (component, diagnostics) = OwnedComponent::parse_diagnostics_in(allocator, block)?;
        Ok(Self {
            component,
            diagnostics,
        })
    }

    #[must_use]
    pub fn view(&self) -> DiagnosticComponentView<'_, 'a> {
        DiagnosticComponentView {
            component: &self.component,
            diagnostics: &self.diagnostics,
        }
    }
}

/// The existing selected template owner plus full diagnostics from its same parse.
/// Names readers borrow `selected()` and keep their existing admission policy.
///
/// ```compile_fail
/// use vize_ir_l1::markup::DiagnosticTemplateComponent;
/// fn cloneable<T: Clone>() {}
/// cloneable::<DiagnosticTemplateComponent<'static>>();
/// ```
#[derive(Debug)]
pub struct DiagnosticTemplateComponent<'a> {
    selected: SelectedTemplateComponent<'a>,
    diagnostics: Vec<'a, SurfaceError>,
}

impl<'a> DiagnosticTemplateComponent<'a> {
    pub fn parse_in(
        allocator: &'a Allocator,
        descriptor: AdmittedDescriptor<'_, 'a>,
    ) -> Result<Option<Self>, ComponentSourceError> {
        Ok(
            SelectedTemplateComponent::parse_diagnostics_in(allocator, descriptor)?.map(
                |(selected, diagnostics)| Self {
                    selected,
                    diagnostics,
                },
            ),
        )
    }

    #[must_use]
    pub fn selected(&self) -> &SelectedTemplateComponent<'a> {
        &self.selected
    }

    #[must_use]
    pub fn diagnostic_component(&self) -> DiagnosticComponentView<'_, 'a> {
        DiagnosticComponentView {
            component: self.selected.component(),
            diagnostics: &self.diagnostics,
        }
    }
}

/// A short sealed join of original source, tree and diagnostics from one parse.
/// No public constructor can pair a carrier with detached diagnostics.
#[derive(Debug, Clone, Copy)]
pub struct DiagnosticComponentView<'o, 'a> {
    component: &'o OwnedComponent<'a>,
    diagnostics: &'o [SurfaceError],
}

impl<'o, 'a> DiagnosticComponentView<'o, 'a> {
    #[must_use]
    pub fn component(self) -> &'o OwnedComponent<'a> {
        self.component
    }
    #[must_use]
    pub fn block(self) -> SourceBlock<'a> {
        self.component.block()
    }
    #[must_use]
    pub fn children(self) -> ChildrenView<'o, 'a> {
        self.component.children()
    }
    /// Component-relative coordinates; use only this view's block to rebase.
    #[must_use]
    pub fn full_diagnostics(self) -> &'o [SurfaceError] {
        self.diagnostics
    }
    /// Unsupported syntax is a separate reader decision, not a clean-tree flag.
    #[must_use]
    pub fn unsupported(self) -> &'o [DirectiveAdmission] {
        &self.component.carrier().unsupported
    }

    fn check(self, element: &ElementView<'_, 'a>) -> Result<(), DiagnosticElementRefusal> {
        if !core::ptr::eq(self.component, element.component()) {
            return Err(DiagnosticElementRefusal::DifferentOwner);
        }
        let open = &element.surface().open;
        if open.lt_name.is_missing() || open.gt.is_missing() {
            return Err(DiagnosticElementRefusal::IncompleteHeader);
        }
        Ok(())
    }

    pub fn default_kind(
        self,
        element: &ElementView<'_, 'a>,
    ) -> Result<DiagnosticTagKind, DiagnosticElementRefusal> {
        self.check(element)?;
        Ok(match element.surface().open.tag_facts() {
            Some(
                TagKindInfo::Element
                | TagKindInfo::InheritedTemplate
                | TagKindInfo::DiagnosticAmbiguousElement,
            ) => DiagnosticTagKind::Element,
            Some(TagKindInfo::Component | TagKindInfo::DiagnosticAmbiguousComponent) => {
                DiagnosticTagKind::Component
            }
            Some(TagKindInfo::Slot | TagKindInfo::DiagnosticAmbiguousSlot) => {
                DiagnosticTagKind::Slot
            }
            Some(TagKindInfo::Template | TagKindInfo::DiagnosticAmbiguousTemplate) => {
                DiagnosticTagKind::Template
            }
            Some(TagKindInfo::AmbiguousVerbatim) | None => {
                return Err(DiagnosticElementRefusal::Unavailable);
            }
        })
    }

    /// The header was already literal before its own attributes were read.
    pub fn header_verbatim(
        self,
        element: &ElementView<'_, 'a>,
    ) -> Result<bool, DiagnosticElementRefusal> {
        self.check(element)?;
        Ok(element.surface().open.header_is_literal())
    }

    /// Resolved lexical pre mode for this element's authored body.
    pub fn body_verbatim(
        self,
        element: &ElementView<'_, 'a>,
    ) -> Result<bool, DiagnosticElementRefusal> {
        self.check(element)?;
        Ok(element.surface().open.is_verbatim())
    }
}

#[cfg(test)]
mod tests;
