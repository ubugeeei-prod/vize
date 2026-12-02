//! Role-aware semantic identity, separate from the frozen raw transport.

use alloc::{string::ToString, vec::Vec};
use vize_l0::key::{KeySink, KeyedArtifact, schema};
use vize_l0::stage::Stage;
use vize_l0::{Span, ensure_sufficient_stack};

use super::Page;
use crate::op::{
    ComponentCallee, ComponentChildren, ComponentRuntimeValue, FrameworkSelectorKind, Op,
};

/// Owned semantic key input. The legacy page remains a one-way projection.
///
/// This carries current IR roles, never source or native-admission authority.
/// The retained expression payload/source/span is included in `transport` at
/// the direct callee's former synthetic binding position. `roles` preserves
/// the role and exact selector position that transport necessarily loses.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SemanticPage {
    transport: Page,
    roles: Vec<SemanticRole>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum SemanticRole {
    ComponentAsset,
    ComponentDirectValue(Span, ComponentChildren),
    ComponentFrameworkSelection(FrameworkSelectorKind, usize),
    ChildValue,
    SlotProbeLate,
    SlotProbeOnce,
    RenderExpr,
    RenderSlotProbeOnce,
    DefaultSlotValue,
    SlotObjectProperties,
    ComponentResolvedAsset(ComponentChildren),
    ComponentRuntimeValue(ComponentRuntimeValue, ComponentChildren),
}

impl SemanticPage {
    /// Capture the current semantic roles in the same preorder as the page.
    pub fn of(ops: &[Op<'_>]) -> Self {
        let mut roles = Vec::new();
        collect(ops, &mut roles);
        Self {
            transport: Page::of(ops),
            roles,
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
        for role in &mut moved.roles {
            if let SemanticRole::ComponentDirectValue(span, _) = role {
                super::shift::offset_span(span, from, to).ok()?;
            }
        }
        Some(moved)
    }

    /// Concatenate independently captured regions without losing their roles.
    pub fn assemble<'s>(pages: impl IntoIterator<Item = &'s Self>) -> Self {
        let mut page = Self {
            transport: Page::default(),
            roles: Vec::new(),
        };
        for part in pages {
            page.transport
                .ops
                .extend(part.transport.ops.iter().cloned());
            page.roles.extend(part.roles.iter().cloned());
        }
        page
    }
}

impl KeyedArtifact for SemanticPage {
    const STAGE: Stage = Stage::Semantic;
    // Recipe 4 remains frozen. This still-unpublished recipe 5 uses the complete
    // ordered use-role stream, including default child/host uses.
    const SCHEMA_VERSION: u32 = schema::L2_SEMANTIC_PAGE;

    fn feed_key(&self, sink: &mut KeySink) {
        self.transport.feed_key(sink);
        sink.feed_str("vize.l2.use-roles.v2");
        sink.feed_str(&self.roles.len().to_string());
        for role in &self.roles {
            match role {
                SemanticRole::ComponentAsset => sink.feed_tag(0),
                SemanticRole::ComponentDirectValue(span, children) => {
                    sink.feed_tag(1);
                    sink.feed_span(*span);
                    feed_children(sink, *children);
                }
                SemanticRole::ComponentFrameworkSelection(kind, index) => {
                    sink.feed_tag(2);
                    sink.feed_tag(match kind {
                        FrameworkSelectorKind::Attribute => 0,
                        FrameworkSelectorKind::Binding => 1,
                    });
                    sink.feed_str(&index.to_string());
                }
                SemanticRole::ChildValue => sink.feed_tag(3),
                SemanticRole::SlotProbeLate => sink.feed_tag(4),
                SemanticRole::SlotProbeOnce => sink.feed_tag(5),
                SemanticRole::RenderExpr => sink.feed_tag(6),
                SemanticRole::RenderSlotProbeOnce => sink.feed_tag(7),
                SemanticRole::DefaultSlotValue => sink.feed_tag(8),
                SemanticRole::SlotObjectProperties => sink.feed_tag(9),
                SemanticRole::ComponentResolvedAsset(children) => {
                    sink.feed_tag(10);
                    feed_children(sink, *children);
                }
                SemanticRole::ComponentRuntimeValue(value, children) => {
                    sink.feed_tag(11);
                    sink.feed_tag(match value {
                        ComponentRuntimeValue::Fragment => 0,
                    });
                    feed_children(sink, *children);
                }
            }
        }
    }
}

fn feed_children(sink: &mut KeySink, children: ComponentChildren) {
    sink.feed_tag(match children {
        ComponentChildren::Slots => 0,
        ComponentChildren::Array => 1,
    });
}

fn collect(ops: &[Op<'_>], roles: &mut Vec<SemanticRole>) {
    ensure_sufficient_stack(|| {
        for op in ops {
            match op {
                Op::Component(component) => {
                    roles.push(match &component.callee {
                        ComponentCallee::Asset(_) => SemanticRole::ComponentAsset,
                        ComponentCallee::ResolvedAssetSlots(_) => {
                            SemanticRole::ComponentResolvedAsset(ComponentChildren::Slots)
                        }
                        ComponentCallee::ResolvedAssetArray(_) => {
                            SemanticRole::ComponentResolvedAsset(ComponentChildren::Array)
                        }
                        ComponentCallee::RuntimeValue(value, children) => {
                            SemanticRole::ComponentRuntimeValue(*value, *children)
                        }
                        ComponentCallee::DirectValue(value, children) => {
                            SemanticRole::ComponentDirectValue(value.span, *children)
                        }
                        ComponentCallee::FrameworkSelection(selection) => {
                            SemanticRole::ComponentFrameworkSelection(
                                selection.kind(),
                                selection.index(),
                            )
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
                    roles.push(SemanticRole::RenderExpr);
                    for region in &host.regions {
                        collect(&region.region.ops, roles);
                    }
                }
                Op::RenderSlotProbeOnce(host) => {
                    roles.push(SemanticRole::RenderSlotProbeOnce);
                    for region in &host.regions {
                        collect(&region.region.ops, roles);
                    }
                }
                Op::DefaultSlotValue(host) => {
                    roles.push(SemanticRole::DefaultSlotValue);
                    for region in &host.regions {
                        collect(&region.region.ops, roles);
                    }
                }
                Op::SlotObjectProperties(host) => {
                    roles.push(SemanticRole::SlotObjectProperties);
                    for region in &host.regions {
                        collect(&region.region.ops, roles);
                    }
                }
                Op::ChildValue(_) => roles.push(SemanticRole::ChildValue),
                Op::SlotProbeLate(_) => roles.push(SemanticRole::SlotProbeLate),
                Op::SlotProbeOnce(_) => roles.push(SemanticRole::SlotProbeOnce),
                Op::For(iteration) => {
                    for region in iteration.regions() {
                        collect(&region.ops, roles);
                    }
                }
                Op::OriginalFor(iteration) => collect(&iteration.region.ops, roles),
                Op::Slot(slot) => collect(&slot.fallback.ops, roles),
                Op::Text(_) | Op::Interpolation(_) | Op::Comment(_) => {}
            }
        }
    });
}
