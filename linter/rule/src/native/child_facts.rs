//! Presence-only SDK facts from one authentic supplied direct child.
//!
//! This artifact does not walk siblings, parse expressions, or certify that a
//! whole body has no markers. Its sealed constructor retains original custody.

use vize_ir_l1::markup::ChildView;
use vize_shared_lib::{
    analysis::{AnalysisConsumer, AnalysisError, AnalysisManager, AnalysisTable, AnalysisView},
    diag::{
        WitnessChain, WitnessLink,
        verify::{WitnessError, verify_chain},
    },
};

use super::{
    NativeLintRefusal,
    header_facts::{NativeHeaderFact, NativeHeaderFacts, NativeLintHeaders},
};

mod groups;
mod marker;
mod observations;

use groups::{CHECKS, REGISTRY};
pub use groups::{NativeDirectInterpolations, NativeTextareaMustache, TextareaMustacheDemand};
pub use observations::{NativeInterpolationFact, NativeTextareaMustacheFact};

/// Typed failures produced while admitting one original direct child.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeChildFactError {
    /// The child belongs to a different selected component.
    ForeignChild,
    /// The child is not a direct child of the authenticated header.
    WrongParent,
    /// The child exposes an unclosed or otherwise raw interpolation marker.
    RawInterpolation,
    /// The original surface child is an unsupported or malformed syntax fragment.
    UnexpectedChild,
    /// The selected component or child syntax failed native admission.
    Admission(NativeLintRefusal),
    /// A required SDK fact table or entry is unavailable.
    Fact(AnalysisError),
}
impl From<NativeLintRefusal> for NativeChildFactError {
    fn from(error: NativeLintRefusal) -> Self {
        Self::Admission(error)
    }
}
impl From<AnalysisError> for NativeChildFactError {
    fn from(error: AnalysisError) -> Self {
        Self::Fact(error)
    }
}

struct Evidence {
    header_key: u32,
    header: NativeHeaderFact,
    marker: Option<(u32, NativeInterpolationFact)>,
}

/// Non-cloneable, owner/parent/ordinal-bound facts for exactly one supplied child.
/// Empty tables say only that this child has no admitted interpolation marker.
///
/// ```compile_fail
/// use vize_linter_rule::native::child_facts::NativeChildFacts;
/// fn cloneable<T: Clone>() {}
/// cloneable::<NativeChildFacts<'static, 'static, 'static>>();
/// ```
pub struct NativeChildFacts<'s, 'o, 'a> {
    header: &'s NativeHeaderFacts<'o, 'a>,
    original: ChildView<'s, 'a>,
    manager: AnalysisManager<'static, Evidence>,
}

impl<'o, 'a> NativeHeaderFacts<'o, 'a> {
    /// Observe one original direct child at the caller's existing traversal.
    /// No caller key, source, span, category or arbitrary body tree is accepted.
    pub fn child_facts<'s>(
        &'s self,
        child: ChildView<'s, 'a>,
    ) -> Result<NativeChildFacts<'s, 'o, 'a>, NativeChildFactError> {
        if !core::ptr::eq(self.owner().component(), child.component()) {
            return Err(NativeChildFactError::ForeignChild);
        }
        if child
            .parent_element()
            .is_none_or(|parent| !core::ptr::eq(parent, self.original()))
        {
            return Err(NativeChildFactError::WrongParent);
        }
        if self
            .original()
            .children
            .get(child.ordinal())
            .is_none_or(|original| !core::ptr::eq(original, child.surface()))
        {
            return Err(NativeLintRefusal::SourceMismatch.into());
        }
        let inputs = self.facts::<groups::HeaderDemand>();
        let (header_key, header) = inputs
            .get::<NativeLintHeaders>()?
            .iter()
            .next()
            .ok_or(NativeLintRefusal::SourceMismatch)?;
        let marker = marker::observe(self, &child, *header_key)?;
        let evidence = Evidence {
            header_key: *header_key,
            header: header.clone(),
            marker,
        };
        let mut manager = AnalysisManager::new(&REGISTRY);
        manager.prepare::<TextareaMustacheDemand>(&evidence)?;
        Ok(NativeChildFacts {
            header: self,
            original: child,
            manager,
        })
    }
}

impl<'s, 'o, 'a> NativeChildFacts<'s, 'o, 'a> {
    /// Returns the authenticated parent header facts.
    #[must_use]
    pub fn header(&self) -> &'s NativeHeaderFacts<'o, 'a> {
        self.header
    }
    /// Reborrows the original supplied direct child.
    #[must_use]
    pub fn original(&self) -> ChildView<'_, 'a> {
        self.original.reborrow()
    }
    /// Opens the fact view declared by the consumer's demand.
    #[must_use]
    pub fn facts<C: AnalysisConsumer>(&self) -> AnalysisView<'_> {
        self.manager.view::<C>()
    }
    /// Returns the admitted direct interpolation markers for this child.
    pub fn markers(&self) -> Result<&AnalysisTable<NativeDirectInterpolations>, AnalysisError> {
        self.facts::<TextareaMustacheDemand>()
            .get::<NativeDirectInterpolations>()
    }
    /// Returns textarea counterexamples derived for this direct child.
    pub fn textarea_mustache(
        &self,
    ) -> Result<&AnalysisTable<NativeTextareaMustache>, AnalysisError> {
        self.facts::<TextareaMustacheDemand>()
            .get::<NativeTextareaMustache>()
    }
    /// The actual original header, marker and derived counterexample ranges.
    pub fn textarea_mustache_chain(
        &self,
        child: u32,
    ) -> Result<Option<WitnessChain>, AnalysisError> {
        let facts = self.facts::<TextareaMustacheDemand>();
        let Some(counterexample) = facts.get::<NativeTextareaMustache>()?.get(&child) else {
            return Ok(None);
        };
        let Some(header) = facts
            .get::<NativeLintHeaders>()?
            .get(&counterexample.header)
        else {
            return Ok(None);
        };
        let Some(marker) = facts.get::<NativeDirectInterpolations>()?.get(&child) else {
            return Ok(None);
        };
        Ok(Some(
            WitnessChain::new(WitnessLink::of::<NativeLintHeaders>(
                &counterexample.header,
                header.span(),
            ))
            .then(WitnessLink::of::<NativeDirectInterpolations>(
                &child,
                marker.span,
            ))
            .then(WitnessLink::of::<NativeTextareaMustache>(
                &child,
                counterexample.span,
            )),
        ))
    }
    /// Verifies a causal chain against this child's declared fact view.
    pub fn verify(&self, chain: &WitnessChain) -> Result<(), WitnessError> {
        verify_chain(chain, &self.facts::<TextareaMustacheDemand>(), &CHECKS)
    }
}
