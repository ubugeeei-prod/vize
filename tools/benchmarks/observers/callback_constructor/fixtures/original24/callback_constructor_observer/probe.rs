//! Minimal timed consumer and complete untimed callback recording.
use crate::catalog::{Case, Mode};
use serde::{Deserialize, Serialize};
use std::cell::{Cell, RefCell};
use vize_patina::ir::ByteRange;
use vize_patina::markup::{
    MarkupBinding, MarkupConditional, MarkupContext, MarkupDirective, MarkupDocument,
    MarkupElement, MarkupList, MarkupRule, MarkupRuleRequirements, MarkupText, MarkupTraversal,
    RankedMarkupRule,
};

pub const NAME: &str = "test/callback-constructor-observer";
pub const SOURCE: &str = "<div id='雪😀' v-probe='value'>雪😀{{ expr }}<template v-if='ok'></template><template v-else></template><i v-for='item in items'></i></div>";

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Hook {
    Document,
    Element,
    Attributes,
    Binding,
    Directive,
    Text,
    Interpolation,
    Conditional,
    List,
    Exit,
}

impl Hook {
    pub const ALL: [Self; 10] = [
        Self::Document,
        Self::Element,
        Self::Attributes,
        Self::Binding,
        Self::Directive,
        Self::Text,
        Self::Interpolation,
        Self::Conditional,
        Self::List,
        Self::Exit,
    ];
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Event {
    pub rule: usize,
    pub hook: Hook,
    pub owner: u32,
    pub start: u32,
    pub end: u32,
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Summary {
    pub count: usize,
    pub checksum: u32,
}

impl Summary {
    pub fn append(&mut self, event: Event) {
        self.count += 1;
        // The complete packet is the oracle. This small fixed consumer merely
        // keeps every timed callback observable on both 32-bit and 64-bit.
        for word in [
            event.rule as u32,
            event.hook as u32,
            event.owner,
            event.start,
            event.end,
        ] {
            self.checksum = (self.checksum ^ word).wrapping_mul(16_777_619);
        }
    }
}

#[derive(Default)]
pub struct Sink {
    pub recording: Cell<bool>,
    pub events: RefCell<Vec<Event>>,
    pub summary: Cell<Summary>,
}

impl Sink {
    pub fn reset(&self, recording: bool) {
        self.events.borrow_mut().clear();
        self.summary.set(Summary::default());
        self.recording.set(recording);
    }
    fn record(&self, event: Event) {
        if self.recording.get() {
            self.events.borrow_mut().push(event);
        }
        let mut summary = self.summary.get();
        summary.append(event);
        self.summary.set(summary);
    }
}

pub struct Probe<'s> {
    pub id: usize,
    pub mode: Mode,
    pub original_element: bool,
    pub original_listener: bool,
    pub sink: &'s Sink,
}

impl Probe<'_> {
    fn record(&self, ctx: &mut MarkupContext<'_, '_>, hook: Hook, owner: u32, range: ByteRange) {
        if self.sink.recording.get() {
            assert_eq!(ctx.lint().current_rule, NAME);
        }
        self.sink.record(Event {
            rule: self.id,
            hook,
            owner,
            start: range.start,
            end: range.end,
        });
    }
}

impl MarkupRule for Probe<'_> {
    fn name(&self) -> &'static str {
        NAME
    }
    fn traversal(&self) -> MarkupTraversal {
        self.mode.traversal()
    }
    fn markup_requirements(&self, _: MarkupTraversal) -> MarkupRuleRequirements {
        let mut packet = MarkupRuleRequirements::default();
        packet.original_element_syntax = self.original_element;
        packet.original_listener_syntax = self.original_listener;
        packet
    }
    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, _: &MarkupDocument) {
        self.record(ctx, Hook::Document, 0, ByteRange::new(0, 0));
    }
    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, node: &MarkupElement<'a>) {
        self.record(ctx, Hook::Element, node.range().start, node.range());
    }
    fn enter_attributes<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, node: &MarkupElement<'a>) {
        self.record(ctx, Hook::Attributes, node.range().start, node.range());
    }
    fn enter_binding<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        node: &MarkupElement<'a>,
        binding: &MarkupBinding<'a>,
    ) {
        self.record(ctx, Hook::Binding, node.range().start, binding.range());
    }
    fn enter_directive<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        node: &MarkupElement<'a>,
        directive: &MarkupDirective<'a>,
    ) {
        self.record(ctx, Hook::Directive, node.range().start, directive.range());
    }
    fn enter_text<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, node: &MarkupText<'a>) {
        self.record(ctx, Hook::Text, node.range().start, node.range());
    }
    fn enter_interpolation(&self, ctx: &mut MarkupContext<'_, '_>, range: ByteRange) {
        self.record(ctx, Hook::Interpolation, range.start, range);
    }
    fn enter_conditional<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, node: &MarkupConditional<'a>) {
        self.record(ctx, Hook::Conditional, node.range().start, node.range());
    }
    fn enter_list<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, node: &MarkupList<'a>) {
        self.record(ctx, Hook::List, node.range().start, node.range());
    }
    fn exit_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, node: &MarkupElement<'a>) {
        self.record(ctx, Hook::Exit, node.range().start, node.range());
    }
}

pub fn pool<'s>(case: &Case, sink: &'s Sink) -> Vec<Probe<'s>> {
    case.modes()
        .into_iter()
        .enumerate()
        .map(|(id, mode)| Probe {
            id,
            mode,
            original_element: case.original_element,
            original_listener: case.original_listener,
            sink,
        })
        .collect()
}

pub fn entries(count: usize, repeats: usize) -> Vec<usize> {
    let mut ids: Vec<_> = (0..count).rev().collect();
    if repeats != 0 {
        let first = *ids.first().expect("duplicate recipe must have a rule");
        ids.extend(std::iter::repeat_n(first, repeats));
    }
    ids
}

pub fn ranked<'r>(pool: &'r [Probe<'_>], entries: &[usize]) -> Vec<RankedMarkupRule<'r>> {
    entries
        .iter()
        .map(|id| RankedMarkupRule::new(id % 5, pool.get(*id).expect("declared rule instance")))
        .collect()
}
