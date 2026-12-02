//! Original component-child use policy, independent of runtime value guesses.

use super::{
    Cx, JsxRefusal, children,
    render_expr::{self, HostUse},
    slot_policy::SlotPolicy,
    slots, span,
    syntax::SyntaxSink,
};
use oxc_ast::ast::{Expression, JSXChild, JSXExpression};
use oxc_span::GetSpan;
use vize_l0::{Box, Vec};
use vize_l2::artifact::OpFamily;
use vize_l2::op::{ComponentChildren, InterpolationOp, Op, render_expr::contains_typescript};

pub(super) fn lower<'a>(
    cx: &mut Cx<'a, '_, impl SyntaxSink>,
    children: &[JSXChild<'_>],
    policy: ComponentChildren,
    slots: &SlotPolicy<'_, '_>,
    ops: &mut Vec<'a, Op<'a>>,
) -> Result<(), JsxRefusal> {
    // Preserve the exact prior typed admission while retained-host erasure is
    // unavailable, including its historical trim-based surrounding-text rule.
    if legacy_typed_slot(children) && slots::slot_children(cx, children, ops)? {
        return append_slots(cx, slots, ops);
    }
    if let Some((expression, at)) = sole_expression(children) {
        let inner = expression.get_inner_expression();
        let slot_value = match inner {
            Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_) => {
                Some(HostUse::DefaultSlotValue)
            }
            Expression::ObjectExpression(_) => Some(HostUse::SlotObjectProperties),
            _ => None,
        };
        if !slots.has_value()
            && let Some(usage) = slot_value
            && !contains_typescript(expression)
        {
            ops.push(render_expr::lower_as(cx, expression, at, usage)?);
            return Ok(());
        }
        match inner {
            Expression::Identifier(_)
                if policy == ComponentChildren::Slots && !slots.has_value() =>
            {
                ops.push(scalar(cx, expression, at, ScalarUse::ProbeLate)?);
                return Ok(());
            }
            Expression::CallExpression(_) => {
                let jsx = children::contains_jsx(expression);
                if !jsx || !contains_typescript(expression) {
                    ops.push(
                        if policy == ComponentChildren::Slots && !slots.has_value() {
                            if jsx {
                                render_expr::lower_as(cx, expression, at, HostUse::SlotProbeOnce)?
                            } else {
                                scalar(cx, expression, at, ScalarUse::ProbeOnce)?
                            }
                        } else if jsx {
                            render_expr::lower_as(cx, expression, at, HostUse::Child)?
                        } else {
                            scalar(cx, expression, at, ScalarUse::Child)?
                        },
                    );
                    return append_slots(cx, slots, ops);
                }
            }
            Expression::Identifier(_)
            | Expression::StaticMemberExpression(_)
            | Expression::ComputedMemberExpression(_)
            | Expression::PrivateFieldExpression(_)
            | Expression::SequenceExpression(_)
            | Expression::ChainExpression(_) => {
                ops.push(if children::contains_jsx(expression) {
                    render_expr::lower_as(cx, expression, at, HostUse::Child)?
                } else {
                    scalar(cx, expression, at, ScalarUse::Child)?
                });
                return append_slots(cx, slots, ops);
            }
            _ => {}
        }
    }
    children::push_children(cx, children, ops)?;
    append_slots(cx, slots, ops)
}

fn legacy_typed_slot(children: &[JSXChild<'_>]) -> bool {
    let mut prior = children
        .iter()
        .filter(|child| !matches!(child, JSXChild::Text(text) if text.value.trim().is_empty()));
    let (Some(JSXChild::ExpressionContainer(container)), None) = (prior.next(), prior.next())
    else {
        return false;
    };
    container
        .expression
        .as_expression()
        .is_some_and(|expression| {
            matches!(
                expression.get_inner_expression(),
                Expression::ArrowFunctionExpression(_)
                    | Expression::FunctionExpression(_)
                    | Expression::ObjectExpression(_)
            ) && contains_typescript(expression)
        })
}

fn append_slots<'a>(
    cx: &mut Cx<'a, '_, impl SyntaxSink>,
    slots: &SlotPolicy<'_, '_>,
    ops: &mut Vec<'a, Op<'a>>,
) -> Result<(), JsxRefusal> {
    if let Some(expression) = slots.retained() {
        ops.push(render_expr::lower_as(
            cx,
            expression,
            expression.span(),
            HostUse::SlotObjectProperties,
        )?);
    }
    Ok(())
}

fn sole_expression<'e, 'x>(
    children: &'e [JSXChild<'x>],
) -> Option<(&'e Expression<'x>, oxc_span::Span)> {
    let mut meaningful = children.iter().filter(|child| match child {
        JSXChild::Text(text) => meaningful_text(text.value.as_str()),
        JSXChild::ExpressionContainer(container) => {
            !matches!(container.expression, JSXExpression::EmptyExpression(_))
        }
        JSXChild::Element(_) | JSXChild::Fragment(_) | JSXChild::Spread(_) => true,
    });
    let (Some(JSXChild::ExpressionContainer(container)), None) =
        (meaningful.next(), meaningful.next())
    else {
        return None;
    };
    Some((container.expression.as_expression()?, container.span))
}

// The exact nonempty predicate of Babel's fold, without allocating text:
// a single line retains spaces/tabs, while every multiline blank is omitted.
fn meaningful_text(raw: &str) -> bool {
    if raw.bytes().any(|byte| matches!(byte, b'\r' | b'\n')) {
        raw.bytes()
            .any(|byte| !matches!(byte, b' ' | b'\t' | b'\r' | b'\n'))
    } else {
        !raw.is_empty()
    }
}

enum ScalarUse {
    Child,
    ProbeLate,
    ProbeOnce,
}

fn scalar<'a>(
    cx: &mut Cx<'a, '_, impl SyntaxSink>,
    expression: &Expression<'_>,
    at: oxc_span::Span,
    usage: ScalarUse,
) -> Result<Op<'a>, JsxRefusal> {
    cx.mint();
    cx.observe(OpFamily::ChildValue);
    let payload = Box::new_in(
        InterpolationOp {
            expression: render_expr::original(cx, expression)?,
            raw_html: false,
            span: span(at),
        },
        &cx.allocator,
    );
    Ok(match usage {
        ScalarUse::Child => Op::ChildValue(payload),
        ScalarUse::ProbeLate => Op::SlotProbeLate(payload),
        ScalarUse::ProbeOnce => Op::SlotProbeOnce(payload),
    })
}
