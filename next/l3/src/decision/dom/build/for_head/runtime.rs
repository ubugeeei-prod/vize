//! Root For tracking modes on the existing authentic rows and frames.

use super::super::{DomBuilder, DomChild, DomChildren, DomExpressionAnalysis, DomFrame};
use crate::decision::dom::{
    DomDependency, DomL2IrForHead, DomUnsupported,
    vue::{VueReadKind, policy::FileReads},
};
use oxc_ast::ast::Expression;
use vize_ir_l2::{op::Op, walk::NodeRef};
use vize_shared_lib::id::NodeId;

impl<'owner, 'arena, F: DomExpressionAnalysis, R: FileReads<'owner, 'arena>>
    DomBuilder<'_, 'owner, 'arena, F, R>
{
    pub(super) fn prepare_for_runtime(
        &mut self,
        node: NodeId,
        row: &DomL2IrForHead<'owner, 'arena>,
    ) -> bool {
        if !R::ORIGINAL_FOR {
            return false;
        }
        let kind = match row.collection_read().map(|read| read.kind) {
            Some(kind @ (VueReadKind::SetupConst | VueReadKind::SetupLet)) => kind,
            _ => return false,
        };
        let span = row.original().span;
        if !self.frames.is_empty() || self.root_count != 1 {
            self.reject(node, span, DomUnsupported::ForShape);
            return false;
        }
        let occurrence = row.resolution().collection_occurrence();
        let Expression::Identifier(identifier) = row.resolution().input().collection() else {
            self.reject(node, span, DomUnsupported::ForCollectionRuntime);
            return false;
        };
        let authored = row.resolution().collection_authored_span();
        let source = row.collection().l2ir().artifact().source();
        // The policy holds the actual selected setup and checks same-File/unit/
        // direct-declaration membership. PrimitiveLiteral is not a numeric type.
        if self.reads.classify(occurrence, row.collection()) != Some(kind)
            || identifier.name.as_str() != occurrence.name
            || source.get(authored.start as usize..authored.end as usize) != Some(occurrence.name)
        {
            self.reject(node, authored, DomUnsupported::ForCollectionRuntime);
            return false;
        }
        let alias = row.resolution().value_declaration();
        let authored = alias.authored_span();
        if source.get(authored.start as usize..authored.end as usize) != Some(alias.fact().name()) {
            self.reject(node, authored, DomUnsupported::ForShape);
            return false;
        }
        if let Some(key) = row.resolution().key_declaration() {
            let authored = key.authored_span();
            if source.get(authored.start as usize..authored.end as usize) != Some(key.fact().name())
            {
                self.reject(node, authored, DomUnsupported::ForShape);
                return false;
            }
        }
        // Pinned transform order precedes the existing carrier's closure.
        self.demand(DomDependency::CollectionIteration);
        self.demand(DomDependency::FragmentValue);
        self.demand(DomDependency::BlockBoundary);
        self.demand(DomDependency::NativeElementBlock);
        true
    }

    pub(in crate::decision::dom::build) fn in_original_for_body(&self) -> bool {
        R::ORIGINAL_FOR
            && self.frames.first().is_some_and(|(_, frame)| {
                frame.node.block_eligible && matches!(frame.node.op, Op::OriginalFor(_))
            })
    }

    pub(in crate::decision::dom::build) fn prepare_for_body(
        &mut self,
        node: NodeId,
        op: &Op<'arena>,
    ) -> bool {
        if !self.in_original_for_body() {
            return false;
        }
        let carrier = self
            .frames
            .last()
            .is_some_and(|(_, frame)| matches!(frame.node.op, Op::OriginalFor(_)));
        match op {
            Op::Element(element) if carrier && element.attributes.is_empty() => {
                // Stable lists track their direct vnodes in the outer Fragment;
                // mutable lists disable tracking and each carrier is a block.
                !self.frames.first().is_some_and(|(root, _)| {
                    self.facts.file_for_heads.get(*root).is_some_and(|row| {
                        row.collection_read().map(|read| read.kind) == Some(VueReadKind::SetupConst)
                    })
                })
            }
            Op::Text(_) if !carrier => false,
            // The original interpolation must still pass the same-scope alias
            // receipt and single-node closure below; this grants no outer read.
            Op::Interpolation(_) if !carrier && self.frames.len() == 2 => false,
            _ => {
                self.reject(node, NodeRef::Op(op).span(), DomUnsupported::ForBody);
                false
            }
        }
    }

    pub(in crate::decision::dom::build) fn complete_for_body(
        &mut self,
        node: NodeId,
        frame: &mut DomFrame<'owner, 'arena>,
    ) {
        if !frame.node.block_eligible || !matches!(frame.node.op, Op::OriginalFor(_)) {
            return;
        }
        let stable = self.facts.file_for_heads.get(node).is_some_and(|row| {
            row.collection_read().map(|read| read.kind) == Some(VueReadKind::SetupConst)
        });
        let key = self
            .facts
            .file_for_heads
            .get(node)
            .is_some_and(|row| row.resolution().key_declaration().is_some());
        let kind = if key {
            VueReadKind::ForKey
        } else {
            VueReadKind::ForValue
        };
        // The direct Element already closed on this same walk; these are
        // existing table lookups, never another body or child traversal.
        let valid = match frame.children.as_slice() {
            [DomChild::Node(body)] => self.facts.node(*body).is_some_and(|fact| {
                fact.block_eligible != stable
                    && matches!(fact.op(), Op::Element(element) if element.attributes.is_empty())
                    && match &fact.children {
                        DomChildren::Empty => !key,
                        DomChildren::Text(text) if !text.dynamic => !key,
                        DomChildren::Text(text) => match text.nodes.as_slice() {
                            [node] => self.facts.vue_expressions.get(*node).is_some_and(
                                |row| matches!(row.reads(), [read] if read.kind() == kind),
                            ),
                            _ => false,
                        },
                        DomChildren::Array(_) => false,
                    }
            }),
            _ => false,
        };
        if !valid {
            frame.node.block_eligible = false;
            self.reject(
                node,
                NodeRef::Op(frame.node.op).span(),
                if key {
                    DomUnsupported::ForShape
                } else {
                    DomUnsupported::ForBody
                },
            );
        }
    }
}

#[cfg(test)]
mod tests;
