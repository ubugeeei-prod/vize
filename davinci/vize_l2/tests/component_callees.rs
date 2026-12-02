//! Explicit callee roles preserve dense ids, authored props and raw transport.

use vize_l0::{
    Allocator, Box, Span, Vec,
    dump::{Dump, Mode},
    key::ArtifactKey,
};
use vize_l2::{
    artifact::{Builder, CalleeRoot, L2Template, L2TemplateError, L2TemplateParts},
    dump::{Page, SemanticPage},
    expr::{ExprRef, JsExpr},
    op::{
        Attribute, BindOp, BindingOp, CalleeValue, ComponentCallee, ComponentOp, DynamicName,
        FrameworkSelection, InvalidCallee, Op, Region, RenderExprOp, RenderExprRegion,
    },
    walk::{NodeEvent, PageWalk},
};

fn at(source: &str, text: &str) -> Span {
    let start = u32::try_from(source.find(text).unwrap()).unwrap();
    Span::new(start, start + u32::try_from(text.len()).unwrap())
}

fn whole(source: &str) -> Span {
    Span::new(0, u32::try_from(source.len()).unwrap())
}

fn expression<'a>(arena: &'a Allocator, source: &'a str, text: &'a str) -> ExprRef<'a> {
    ExprRef::Js(JsExpr::parse_in(arena, text, at(source, text)).unwrap())
}

fn direct<'a>(arena: &'a Allocator, value: ExprRef<'a>) -> ComponentCallee<'a> {
    ComponentCallee::DirectValue(
        Box::new_in(
            CalleeValue {
                expression: value,
                span: value.span(),
            },
            &arena,
        ),
        vize_l2::op::ComponentChildren::Slots,
    )
}

fn binding<'a>(arena: &'a Allocator, value: ExprRef<'a>) -> BindingOp<'a> {
    BindingOp::Bind(Box::new_in(
        BindOp {
            name: Some(DynamicName::Static("is")),
            modifiers: Vec::new_in(&arena),
            value: Some(value),
            span: value.span(),
        },
        &arena,
    ))
}

fn component<'a>(
    arena: &'a Allocator,
    callee: ComponentCallee<'a>,
    bindings: Vec<'a, BindingOp<'a>>,
    span: Span,
) -> Op<'a> {
    Op::Component(Box::new_in(
        ComponentOp {
            callee,
            attributes: Vec::new_in(&arena),
            bindings,
            children: Region {
                ops: Vec::new_in(&arena),
            },
            span,
        },
        &arena,
    ))
}

mod analysis;
mod builder;
mod identity;
mod spelling;
mod transport;
mod validation;
