//! Original host syntax and lazy render regions, without callback extraction.

use oxc_allocator::CloneIn;
use oxc_ast::ast::{Expression, JSXElement, JSXFragment, Statement};
use oxc_ast_visit::{Visit, walk};
use oxc_span::GetSpan;
use vize_l0::recursion::with_stack_for_script;
use vize_l0::{Box, Vec, ensure_sufficient_stack};
use vize_l2::artifact::OpFamily;
use vize_l2::expr::js::JsCoordinates;
use vize_l2::expr::{ExprRef, JsExpr};
use vize_l2::op::render_expr::{
    RetainedSlotRole, validate_render_regions, validate_retained_slot_regions,
};
use vize_l2::op::{Op, Region, RenderExprOp, RenderExprRegion};

use super::{Cx, JsxRefusal, children, span, syntax::SyntaxSink};

pub(super) fn lower<'a>(
    cx: &mut Cx<'a, '_, impl SyntaxSink>,
    expression: &Expression<'_>,
    at: oxc_span::Span,
) -> Result<Op<'a>, JsxRefusal> {
    let length = cx.slice(expression.span())?.len();
    // OXC's derived clone has no per-node visitor hook. Use the owning script
    // stack policy for it and the lazy region lowering, without a new limit.
    with_stack_for_script(length, || {
        let retained = retain(cx, expression.clone_in(cx.allocator.as_oxc()))?;
        build(cx, retained, at, HostUse::Child, |roots| {
            roots.visit_expression(expression)
        })
    })
}

/// Explicit uses preserve the original AST and IDs; no callback is extracted.
#[derive(Clone, Copy)]
pub(super) enum HostUse {
    Child,
    SlotProbeOnce,
    DefaultSlotValue,
    SlotObjectProperties,
}

pub(super) fn lower_as<'a>(
    cx: &mut Cx<'a, '_, impl SyntaxSink>,
    expression: &Expression<'_>,
    at: oxc_span::Span,
    usage: HostUse,
) -> Result<Op<'a>, JsxRefusal> {
    with_stack_for_script(cx.slice(expression.span())?.len(), || {
        let retained = retain(
            cx,
            expression.clone_in_with_semantic_ids(cx.allocator.as_oxc()),
        )?;
        build(cx, retained, at, usage, |roots| {
            roots.visit_expression(expression)
        })
    })
}

pub(super) fn original<'a>(
    cx: &Cx<'a, '_, impl SyntaxSink>,
    expression: &Expression<'_>,
) -> Result<ExprRef<'a>, JsxRefusal> {
    with_stack_for_script(cx.slice(expression.span())?.len(), || {
        retain(
            cx,
            expression.clone_in_with_semantic_ids(cx.allocator.as_oxc()),
        )
    })
}

pub(super) fn fragment<'a>(
    cx: &mut Cx<'a, '_, impl SyntaxSink>,
    fragment: &JSXFragment<'_>,
) -> Result<Op<'a>, JsxRefusal> {
    let length = cx.slice(fragment.span)?.len();
    with_stack_for_script(length, || {
        let retained = retain(
            cx,
            Expression::JSXFragment(oxc_allocator::Box::new_in(
                fragment.clone_in(cx.allocator.as_oxc()),
                &cx.allocator.as_oxc(),
            )),
        )?;
        build(cx, retained, fragment.span, HostUse::Child, |roots| {
            roots.visit_jsx_fragment(fragment)
        })
    })
}

pub(super) fn retain<'a>(
    cx: &Cx<'a, '_, impl SyntaxSink>,
    ast: Expression<'a>,
) -> Result<ExprRef<'a>, JsxRefusal> {
    let source = cx.slice(ast.span())?;
    let authored = span(ast.span());
    let coordinates = JsCoordinates::checked(cx.file.source, source, authored, authored.start, &[])
        .map_err(|_| JsxRefusal::Span)?;
    // The source parse arena is independent of this public lowering's output
    // arena. Clone all AST-owned strings and children before retaining syntax.
    Ok(ExprRef::Js(
        JsExpr::from_retained_in(
            cx.allocator,
            cx.allocator.alloc(ast),
            source,
            authored,
            coordinates,
        )
        .map_err(|_| JsxRefusal::Span)?,
    ))
}

fn build<'a, 's, S: SyntaxSink>(
    cx: &mut Cx<'a, 's, S>,
    expression: ExprRef<'a>,
    at: oxc_span::Span,
    usage: HostUse,
    visit: impl FnOnce(&mut Roots<'_, 'a, 's, S>),
) -> Result<Op<'a>, JsxRefusal> {
    cx.mint();
    let previous = cx.in_render_expr;
    cx.in_render_expr = true;
    let mut roots = Roots {
        regions: Vec::new_in(&cx.allocator),
        error: None,
        cx,
    };
    // Resolve JSX lexical bindings against the original semantic IDs. The
    // retained clone deliberately has no authority over that separate table.
    visit(&mut roots);
    roots.cx.in_render_expr = previous;
    if let Some(error) = roots.error {
        return Err(error);
    }
    let spans = roots.regions.iter().map(|part| part.span);
    match usage {
        HostUse::Child | HostUse::SlotProbeOnce => validate_render_regions(expression, spans),
        HostUse::DefaultSlotValue => {
            validate_retained_slot_regions(expression, spans, RetainedSlotRole::DefaultValue)
        }
        HostUse::SlotObjectProperties => {
            validate_retained_slot_regions(expression, spans, RetainedSlotRole::ObjectProperties)
        }
    }
    .map_err(|_| JsxRefusal::Child)?;
    roots.cx.observe(OpFamily::RenderExpr);
    let payload = Box::new_in(
        RenderExprOp {
            expression,
            regions: roots.regions,
            span: span(at),
        },
        &roots.cx.allocator,
    );
    Ok(match usage {
        HostUse::Child => Op::RenderExpr(payload),
        HostUse::SlotProbeOnce => Op::RenderSlotProbeOnce(payload),
        HostUse::DefaultSlotValue => Op::DefaultSlotValue(payload),
        HostUse::SlotObjectProperties => Op::SlotObjectProperties(payload),
    })
}

struct Roots<'c, 'a, 's, S: SyntaxSink> {
    cx: &'c mut Cx<'a, 's, S>,
    regions: Vec<'a, RenderExprRegion<'a>>,
    error: Option<JsxRefusal>,
}

impl<'a, S: SyntaxSink> Roots<'_, 'a, '_, S> {
    fn root(&mut self, at: oxc_span::Span, region: Result<Region<'a>, JsxRefusal>) {
        match region {
            Ok(region) => self.regions.push(RenderExprRegion {
                span: span(at),
                region,
            }),
            Err(error) => self.error = Some(error),
        }
    }
}

impl<'x, S: SyntaxSink> Visit<'x> for Roots<'_, '_, '_, S> {
    fn visit_expression(&mut self, expression: &Expression<'x>) {
        if self.error.is_none() {
            ensure_sufficient_stack(|| walk::walk_expression(self, expression));
        }
    }

    fn visit_statement(&mut self, statement: &Statement<'x>) {
        if self.error.is_none() {
            ensure_sufficient_stack(|| walk::walk_statement(self, statement));
        }
    }

    fn visit_jsx_element(&mut self, element: &JSXElement<'x>) {
        if self.error.is_some() {
            return;
        }
        let region = children::element(self.cx, element).map(|op| {
            let mut ops = Vec::new_in(&self.cx.allocator);
            ops.push(op);
            Region { ops }
        });
        self.root(element.span, region);
    }

    fn visit_jsx_fragment(&mut self, fragment: &JSXFragment<'x>) {
        if self.error.is_some() {
            return;
        }
        let mut ops = Vec::new_in(&self.cx.allocator);
        let region =
            children::push_children(self.cx, &fragment.children, &mut ops).map(|()| Region { ops });
        self.root(fragment.span, region);
    }
}
