//! The genuine File receiver alone supplies an original whole iteration head.

use super::{Builder, Frame, L2TemplateError, Owner, check};
use crate::op::{OriginalForId, OriginalForOp};
use crate::resolution::ForResolution;
use crate::scope::{ScopeAnalysis, ScopeBinding, ScopeOrigin, ScopeTag};
use vize_shared_lib::{Span, id::NodeId};

impl<'a> Builder<'a> {
    pub(super) fn begin_original_for(
        &mut self,
        head: &ForResolution<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        let id = self.prepare(span)?;
        let operand = head.input().operand();
        let source = operand.syntax().source();
        if !core::ptr::eq(source.authored_root(), self.parts.source) {
            return Err(L2TemplateError::MismatchedJsSource {
                node: id,
                span: source.span(),
            });
        }
        check::owned_span(self.parts.source, id, operand.name_span(), Some(span))?;
        check::owned_span(self.parts.source, id, source.span(), Some(span))?;
        check::owned_span(
            self.parts.source,
            id,
            head.collection_authored_span(),
            Some(span),
        )?;
        let tag = ScopeTag::from_index(
            u32::try_from(self.parts.scopes.len()).map_err(|_| L2TemplateError::NodeLimit)?,
        );
        let key = head.key_declaration();
        let mut bindings = alloc::vec::Vec::with_capacity(1 + usize::from(key.is_some()));
        for declaration in core::iter::once(head.value_declaration()).chain(key) {
            let authored = declaration.authored_span();
            check::owned_span(self.parts.source, id, authored, Some(span))?;
            bindings.push(ScopeBinding {
                name: vize_shared_lib::String::from(declaration.fact().name()),
                origin: ScopeOrigin::Authored { span: authored },
            });
        }
        self.mint();
        let _ = self
            .parts
            .scopes
            .insert(id, ScopeAnalysis { tag, bindings });
        self.frames.push(Frame {
            id,
            owner: Owner::OriginalFor(OriginalForId(id)),
            span,
            bindings: vize_shared_lib::Vec::new_in(&self.allocator),
            children_started: false,
            ops: vize_shared_lib::Vec::new_in(&self.allocator),
        });
        Ok(id)
    }

    pub(super) fn finish_original_for(
        &mut self,
        node: NodeId,
    ) -> Result<core::ptr::NonNull<OriginalForOp<'a>>, L2TemplateError> {
        let frame = self
            .frames
            .last()
            .ok_or(L2TemplateError::UnfinishedOwner { node })?;
        if frame.id != node || !matches!(&frame.owner, Owner::OriginalFor(id) if id.node() == node)
        {
            return Err(L2TemplateError::UnfinishedOwner { node: frame.id });
        }
        if !frame.bindings.is_empty() {
            return Err(L2TemplateError::BindingWithoutOwner { span: frame.span });
        }
        let frame = self
            .frames
            .pop()
            .ok_or(L2TemplateError::UnfinishedOwner { node })?;
        self.close(frame)
            .original_for
            .ok_or(L2TemplateError::UnfinishedOwner { node })
    }
}

#[cfg(test)]
mod tests;
