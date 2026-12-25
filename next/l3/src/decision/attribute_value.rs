//! Original value rows consumed at the sole actual Element attribute visit.

use super::DecisionBuildError;
use vize_ir_l2::{
    artifact::L2Template,
    file::{L2Ir, L2IrAttributeValue, NativeL2IrAttributeValueState},
    op::ElementOp,
};
use vize_shared_lib::id::NodeId;

/// Complete original value custody from the actual selected File's sole walk.
/// This keeps the whole normal observations and maps borrowed from that File;
/// it is not a new attribute table, target-name policy or decoded-source factory.
/// ```compile_fail
/// use vize_ir_l2::file::L2Ir;
/// use vize_ir_l3::decision::OriginalAttributeAnalysis;
/// fn forge<'f,'a>(l2ir: &'f L2Ir<'a>) {
///     let _ = OriginalAttributeAnalysis { l2ir, consumed: 0 };
/// }
/// ```
pub struct OriginalAttributeAnalysis<'owner, 'arena> {
    l2ir: &'owner L2Ir<'arena>,
    consumed: usize,
}
impl<'owner, 'arena> OriginalAttributeAnalysis<'owner, 'arena> {
    #[must_use]
    pub const fn l2ir(&self) -> &'owner L2Ir<'arena> {
        self.l2ir
    }
    #[must_use]
    pub const fn len(&self) -> usize {
        self.consumed
    }
    #[must_use]
    pub const fn is_empty(&self) -> bool {
        self.consumed == 0
    }
    /// Readback still requires the same actual Element and canonical slot.
    #[must_use]
    pub fn value(
        &self,
        index: usize,
        element: &'owner ElementOp<'arena>,
        slot: usize,
    ) -> Option<L2IrAttributeValue<'owner, 'arena>> {
        if index >= self.consumed {
            return None;
        }
        self.l2ir.native_attribute_value_for(index, element, slot)
    }
}

pub(super) struct OriginalAttributeCursor<'owner, 'arena> {
    l2ir: &'owner L2Ir<'arena>,
    next: usize,
    failure: Option<DecisionBuildError>,
}
impl<'owner, 'arena> OriginalAttributeCursor<'owner, 'arena> {
    pub(super) fn new(
        l2ir: &'owner L2Ir<'arena>,
        artifact: &'owner L2Template<'arena>,
    ) -> Result<Self, DecisionBuildError> {
        if !l2ir.is_complete() {
            return Err(DecisionBuildError::IncompleteFile);
        }
        if !core::ptr::eq(l2ir.artifact(), artifact) {
            return Err(DecisionBuildError::OriginalAttributeValue {
                node: None,
                slot: 0,
            });
        }
        Ok(Self {
            l2ir,
            next: 0,
            failure: None,
        })
    }

    // Called only from the current target's existing attribute loop. A bare
    // attribute has no preparation row and retains its separate target policy.
    pub(super) fn observe(
        &mut self,
        node: NodeId,
        element: &'owner ElementOp<'arena>,
        slot: usize,
    ) {
        if self.failure.is_some() {
            return;
        }
        let valid = (|| {
            let attribute = element.attributes.get(slot)?;
            if attribute.value.is_none() {
                return Some(true);
            }
            let joined = self
                .l2ir
                .native_attribute_value_for(self.next, element, slot)?;
            let record = self.l2ir.native_attribute_values().get(self.next)?;
            if record.state() != (NativeL2IrAttributeValueState::Attached { node, slot }) {
                return None;
            }
            let value = joined.observation()?;
            let source = value.source();
            if !core::ptr::eq(source.authored_root(), self.l2ir.artifact().source())
                || source.span() != value.value_span()
                || attribute.span.start != value.name_span().start
                || attribute.span.end != value.full_value_span().end
                || !core::ptr::eq(
                    value.raw_value(),
                    self.l2ir
                        .artifact()
                        .source()
                        .get(value.value_span().start as usize..value.value_span().end as usize)?,
                )
            {
                return None;
            }
            // The sealed whole observation retains its complete unchanged
            // decode map. No map scan, source decode or expression parse occurs.
            self.next = self.next.checked_add(1)?;
            Some(true)
        })();
        if valid != Some(true) {
            self.failure = Some(DecisionBuildError::OriginalAttributeValue {
                node: Some(node),
                slot,
            });
        }
    }

    pub(super) fn finish(
        self,
    ) -> Result<OriginalAttributeAnalysis<'owner, 'arena>, DecisionBuildError> {
        if let Some(error) = self.failure {
            return Err(error);
        }
        if self.next != self.l2ir.native_attribute_values().len() {
            return Err(DecisionBuildError::OriginalAttributeValue {
                node: None,
                slot: self.next,
            });
        }
        Ok(OriginalAttributeAnalysis {
            l2ir: self.l2ir,
            consumed: self.next,
        })
    }
}

pub(super) fn observe<'owner, 'arena>(
    cursor: &mut Option<OriginalAttributeCursor<'owner, 'arena>>,
    node: NodeId,
    element: &'owner ElementOp<'arena>,
    slot: usize,
) {
    if let Some(cursor) = cursor {
        cursor.observe(node, element, slot);
    }
}

#[cfg(test)]
mod tests;
