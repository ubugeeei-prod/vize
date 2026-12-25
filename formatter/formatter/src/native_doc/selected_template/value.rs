//! Original selected-block custody for the attribute visitor's explicit policy.

use vize_ir_l1::markup::Token;
use vize_shared_lib::SourceBlock;

use super::super::template::AttributeValuePolicy;
use super::{NativeTemplateRefusal, TemplateRefusal};

/// Whether typed directive values may remain opaque authored source.
/// The first two policies keep their original opaque/strict contracts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeTemplateValuePolicy {
    /// Keep directive values byte-for-byte when no formatter is authorized.
    PreserveOpaque,
    /// Reject directives with values instead of preserving them opaquely.
    RefuseValuedDirectives,
    /// Observe quoted original conditional expressions at the same header event.
    /// All other valued directives still refuse; this grants no L2 semantics.
    FormatConditionals,
    /// Observe original conditionals and complete static binding expressions.
    /// This is explicit; default refusal and opaque policies remain unchanged.
    FormatConditionalsAndStaticBindings,
}

pub(super) struct ValuePolicy<'a> {
    block: SourceBlock<'a>,
    policy: NativeTemplateValuePolicy,
}

impl<'a> ValuePolicy<'a> {
    pub(super) fn new(block: SourceBlock<'a>, policy: NativeTemplateValuePolicy) -> Self {
        Self { block, policy }
    }
    pub(super) fn formats_conditionals(&self) -> bool {
        matches!(
            self.policy,
            NativeTemplateValuePolicy::FormatConditionals
                | NativeTemplateValuePolicy::FormatConditionalsAndStaticBindings
        )
    }
    pub(super) fn formats_bindings(&self) -> bool {
        self.policy == NativeTemplateValuePolicy::FormatConditionalsAndStaticBindings
    }
}

impl<'a> AttributeValuePolicy<'a> for ValuePolicy<'a> {
    type Refusal = NativeTemplateRefusal;

    fn value(
        &self,
        directive: bool,
        content: &Token<'a>,
        offset: usize,
    ) -> Result<(), Self::Refusal> {
        if !directive || self.policy == NativeTemplateValuePolicy::PreserveOpaque {
            return Ok(());
        }
        let mismatch = || TemplateRefusal::SourceMismatch { offset };
        let span = self.block.span_of(content.text).ok_or_else(mismatch)?;
        if !self.block.contains_block_span(span) {
            return Err(mismatch().into());
        }
        let authored = self
            .block
            .root_source()
            .get(span.start as usize..span.end as usize)
            .ok_or_else(mismatch)?;
        if !core::ptr::eq(authored, content.text) {
            return Err(mismatch().into());
        }
        Err(NativeTemplateRefusal::DirectiveValue { span })
    }
}
