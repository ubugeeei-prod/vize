//! Genuine public Full/default-false consumer; full capture and minimal sink.
use super::{
    cases::Case,
    sink::{Sink, Summary},
    traffic,
};
use serde_json::{Value, json};
use std::hint::black_box;
use vize_l0::Allocator;
use vize_patina::{
    LintContext,
    ir::{ByteRange, TemplateSyntax},
    markup::{
        L2Markup, LintL2Template, MarkupBinding, MarkupConditional, MarkupContext, MarkupDirective,
        MarkupDocument, MarkupElement, MarkupList, MarkupNode, MarkupRule, MarkupText,
    },
};

struct Query<'s>(&'s Sink, u32);
fn emit(sink: &Sink, kind: u32, range: ByteRange, text: &str) {
    sink.emit(kind, range.start, range.end, text);
}
impl MarkupRule for Query<'_> {
    fn name(&self) -> &'static str {
        "observer/ordinary-query"
    }
    // Default Full and default-false requirements on both exact sources.
    fn enter_document(&self, _: &mut MarkupContext<'_, '_>, _document: &MarkupDocument) {
        self.0.emit(1, 0, self.1, "document");
    }
    fn enter_element<'a>(&self, _: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        emit(self.0, 2, element.range(), element.tag());
        element.walk_children(&mut |child| match child {
            MarkupNode::Element(node) => emit(self.0, 10, node.range(), node.tag()),
            MarkupNode::Text(node) => emit(self.0, 11, node.range(), node.content()),
            MarkupNode::Comment(range) => emit(self.0, 12, range, ""),
            MarkupNode::Interpolation(range) => emit(self.0, 13, range, ""),
            MarkupNode::If(range) => emit(self.0, 14, range, ""),
            MarkupNode::For(range) => emit(self.0, 15, range, ""),
            MarkupNode::Other(range) => emit(self.0, 16, range, ""),
        });
    }
    fn enter_binding<'a>(
        &self,
        _: &mut MarkupContext<'_, 'a>,
        _: &MarkupElement<'a>,
        binding: &MarkupBinding<'a>,
    ) {
        let kind = match binding.kind() {
            vize_patina::markup::MarkupBindingKind::Attribute => 20,
            vize_patina::markup::MarkupBindingKind::Bind => 21,
            vize_patina::markup::MarkupBindingKind::On => 22,
            vize_patina::markup::MarkupBindingKind::Model => 23,
            vize_patina::markup::MarkupBindingKind::Custom => 24,
        };
        emit(
            self.0,
            kind,
            binding.range(),
            binding.arg_name().unwrap_or(""),
        );
    }
    fn enter_text<'a>(&self, _: &mut MarkupContext<'_, 'a>, text: &MarkupText<'a>) {
        emit(self.0, 3, text.range(), text.content());
    }
    fn enter_interpolation(&self, _: &mut MarkupContext<'_, '_>, range: ByteRange) {
        emit(self.0, 4, range, "");
    }
    fn enter_conditional<'a>(&self, _: &mut MarkupContext<'_, 'a>, node: &MarkupConditional<'a>) {
        emit(self.0, 5, node.range(), "");
    }
    fn enter_list<'a>(&self, _: &mut MarkupContext<'_, 'a>, node: &MarkupList<'a>) {
        emit(self.0, 6, node.range(), "");
    }
    fn enter_directive<'a>(
        &self,
        _: &mut MarkupContext<'_, 'a>,
        _: &MarkupElement<'a>,
        node: &MarkupDirective<'a>,
    ) {
        emit(self.0, 7, node.range(), node.name());
    }
    fn exit_element<'a>(&self, _: &mut MarkupContext<'_, 'a>, node: &MarkupElement<'a>) {
        emit(self.0, 8, node.range(), node.tag());
    }
}
fn input<'a>(case: Case, arena: &'a Allocator, source: &'a str) -> LintL2Template<'a> {
    if case.dom {
        LintL2Template::lower_in_dom(arena, source)
    } else {
        LintL2Template::lower(arena, source)
    }
}
fn one<'a>(
    arena: &'a Allocator,
    source: &'a str,
    input: &'a LintL2Template<'a>,
    sink: &Sink,
    recording: bool,
) -> (L2Markup<'a>, Summary) {
    sink.reset(recording);
    let markup = black_box(input.markup());
    let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
    let mut lint = LintContext::new(arena, source, "OrdinaryObserver.vue");
    let mut context = MarkupContext::new(&mut lint, &document);
    document.visit_with(
        black_box(&Query(
            sink,
            u32::try_from(source.len()).expect("bounded fixture"),
        )),
        black_box(&mut context),
    );
    (markup, sink.summary.get())
}
pub fn capture(case: Case, source: &str) -> (Value, Value, Summary, Value) {
    let arena = Allocator::new();
    let input = input(case, &arena, source);
    let parser_errors = input.surface_errors().len();
    let sink = Sink::default();
    let (view, cold_summary) = one(&arena, source, &input, &sink, true);
    black_box(&view);
    let cold = json!(sink.events.borrow().as_slice());
    let (view, repeat_summary) = one(&arena, source, &input, &sink, true);
    black_box(&view);
    let repeat = json!(sink.events.borrow().as_slice());
    let elements = sink
        .events
        .borrow()
        .iter()
        .filter(|event| event.kind == 2)
        .count();
    let text = sink
        .events
        .borrow()
        .iter()
        .filter(|event| event.kind == 3)
        .count();
    (
        cold,
        repeat,
        cold_summary,
        json!({"elements":elements,"text":text,"parser_errors":parser_errors,"repeat_summary":repeat_summary}),
    )
}
pub fn count(case: Case, source: &str) -> Value {
    let arena = Allocator::new();
    let input = input(case, &arena, source);
    let sink = Sink::default();
    // First ordinary facade construction in this process; returned view lives
    // through the cold allocation snapshot. Arena growth is not reset/hidden.
    let ((view, cold), cold_metrics) =
        traffic::window(|| one(&arena, source, &input, &sink, false));
    black_box(&view);
    let (warm, warm_metrics) = traffic::window(|| {
        let mut total = Summary::default();
        for _ in 0..15 {
            let (view, observed) = one(&arena, source, &input, &sink, false);
            black_box(&view);
            total.add(observed);
        }
        total
    });
    assert!(sink.events.borrow().is_empty());
    json!({"cold":{"summary":cold,"metrics":cold_metrics},"warm":{"calls":15,"summary":warm,"metrics":warm_metrics}})
}
