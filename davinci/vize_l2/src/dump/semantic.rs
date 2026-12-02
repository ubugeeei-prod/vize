//! Role-aware semantic identity, separate from the frozen raw transport.

use alloc::{string::ToString, vec::Vec};
use vize_l0::key::{KeySink, KeyedArtifact, schema};
use vize_l0::stage::Stage;
use vize_l0::{Span, ensure_sufficient_stack};

use super::Page;
use crate::op::{ComponentCallee, FrameworkSelectorKind, Op};

/// Owned semantic key input. The legacy page remains a one-way projection.
///
/// This carries current IR roles, never source or native-admission authority.
/// The retained expression payload/source/span is included in `transport` at
/// the direct callee's former synthetic binding position. `callees` preserves
/// the role and exact selector position that transport necessarily loses.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SemanticPage {
    transport: Page,
    callees: Vec<CalleeRole>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum CalleeRole {
    Asset,
    DirectValue(Span),
    FrameworkSelection(FrameworkSelectorKind, usize),
}

impl SemanticPage {
    /// Capture the current semantic roles in the same preorder as the page.
    pub fn of(ops: &[Op<'_>]) -> Self {
        let mut callees = Vec::new();
        collect(ops, &mut callees);
        Self {
            transport: Page::of(ops),
            callees,
        }
    }

    /// The frozen role-free transport; parsing it cannot restore these roles.
    pub fn transport(&self) -> &Page {
        &self.transport
    }

    /// Discard role metadata only after semantic identity has been consumed.
    /// The returned public transport cannot restore those roles.
    pub fn into_transport(self) -> Page {
        self.transport
    }

    /// Rebase one retained capture, preserving both roles and operand spans.
    /// No original-source or admission authority is created by this operation.
    pub fn shifted(&self, from: u32, to: u32) -> Option<Self> {
        let mut moved = self.clone();
        super::shift::try_shift_ops(&mut moved.transport.ops, from, to).ok()?;
        for role in &mut moved.callees {
            if let CalleeRole::DirectValue(span) = role {
                super::shift::offset_span(span, from, to).ok()?;
            }
        }
        Some(moved)
    }

    /// Concatenate independently captured regions without losing their roles.
    pub fn assemble<'s>(pages: impl IntoIterator<Item = &'s Self>) -> Self {
        let mut page = Self {
            transport: Page::default(),
            callees: Vec::new(),
        };
        for part in pages {
            page.transport
                .ops
                .extend(part.transport.ops.iter().cloned());
            page.callees.extend(part.callees.iter().cloned());
        }
        page
    }
}

impl KeyedArtifact for SemanticPage {
    const STAGE: Stage = Stage::Semantic;
    // Recipe 4 remains the historical role-free page's exact public contract.
    const SCHEMA_VERSION: u32 = schema::L2_SEMANTIC_PAGE;

    fn feed_key(&self, sink: &mut KeySink) {
        self.transport.feed_key(sink);
        sink.feed_str("vize.l2.component-callee-roles.v1");
        sink.feed_str(&self.callees.len().to_string());
        for role in &self.callees {
            match role {
                CalleeRole::Asset => sink.feed_tag(0),
                CalleeRole::DirectValue(span) => {
                    sink.feed_tag(1);
                    sink.feed_span(*span);
                }
                CalleeRole::FrameworkSelection(kind, index) => {
                    sink.feed_tag(2);
                    sink.feed_tag(match kind {
                        FrameworkSelectorKind::Attribute => 0,
                        FrameworkSelectorKind::Binding => 1,
                    });
                    sink.feed_str(&index.to_string());
                }
            }
        }
    }
}

fn collect(ops: &[Op<'_>], roles: &mut Vec<CalleeRole>) {
    ensure_sufficient_stack(|| {
        for op in ops {
            match op {
                Op::Component(component) => {
                    roles.push(match &component.callee {
                        ComponentCallee::Asset(_) => CalleeRole::Asset,
                        ComponentCallee::DirectValue(value) => CalleeRole::DirectValue(value.span),
                        ComponentCallee::FrameworkSelection(selection) => {
                            CalleeRole::FrameworkSelection(selection.kind(), selection.index())
                        }
                    });
                    collect(&component.children.ops, roles);
                }
                Op::Element(element) => collect(&element.children.ops, roles),
                Op::If(test) => {
                    for branch in &test.branches {
                        collect(&branch.region.ops, roles);
                    }
                }
                Op::And(and) => collect(&and.region.ops, roles),
                Op::RenderExpr(host) => {
                    for region in &host.regions {
                        collect(&region.region.ops, roles);
                    }
                }
                Op::For(iteration) => {
                    for region in iteration.regions() {
                        collect(&region.ops, roles);
                    }
                }
                Op::OriginalFor(iteration) => collect(&iteration.region.ops, roles),
                Op::Slot(slot) => collect(&slot.fallback.ops, roles),
                Op::Text(_) | Op::Interpolation(_) | Op::ChildValue(_) | Op::Comment(_) => {}
            }
        }
    });
}
