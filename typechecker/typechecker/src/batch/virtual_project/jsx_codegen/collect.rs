//! Walking the lowered JSX tree and gathering every re-emitted unit.
//!
//! Split out of [`super`] so the render pass and the tree walk stay separately
//! readable. The walk collects, in source order, every dynamic (non-static)
//! expression's source text and byte range, plus the two structured forms that
//! need their own scope (`v-for` bodies and scoped-slot bodies) and the semantic
//! component calls that carry the props contract.

use vize_ast::{
    ElementNode, ExpressionNode, RootNode, TemplateChildNode,
    elements::PropNode,
    expressions::{CompoundExpressionChild, CompoundExpressionNode},
};
use vize_carton::{String as CompactString, ToCompactString};

use super::{JsxEmit, JsxExpr, component, slot};
use vize_compiler_jsx::StyleExprSpan;

pub(super) fn collect_root_expressions(
    root: &RootNode<'_>,
    out: &mut Vec<JsxEmit>,
    check_native_props: bool,
) {
    collect_children(&root.children, out, None, check_native_props);
}

/// Append a component's `<style scoped>` template-literal interpolations as
/// plain reads.
///
/// The style block is extracted out of the rendered tree (#1495), so its
/// `${expr}` interpolations are recovered separately on
/// [`LoweredRoot::scoped_style_exprs`](vize_compiler_jsx::LoweredRoot). Each
/// references script values in the component scope (`props`, setup-scope
/// bindings, the `Ctx` context), so re-emitting it through the same sink and
/// scope as the root's JSX expressions type-checks it, with its mapping pointing
/// diagnostics back at the original `${…}` byte range (#1497).
///
/// CSS `v-bind(expr)` references are *not* handled here (see the deferral note in
/// the module docs): they live in the cooked CSS text whose offsets no longer map
/// to source bytes, so recovering their spans needs dedicated extraction infra.
pub(super) fn collect_style_expressions(style_exprs: &[StyleExprSpan], out: &mut Vec<JsxEmit>) {
    for style_expr in style_exprs {
        if let Some(expr) = jsx_expr(&style_expr.content, style_expr.start, style_expr.end) {
            out.push(JsxEmit::Expr(expr));
        }
    }
}

/// Collect one child. `host` is the enclosing component's tag expression, which
/// lets a scoped slot type its parameter from that component's declared
/// `$slots`. It is set for a component's children and *forwarded* through the
/// structural `v-if`/`v-for` arms, because JSX control flow inside a component's
/// children lowers into those nodes, so a synthesized `<template v-slot>` can
/// sit under them and still belong to the same component.
pub(super) fn collect_child(
    child: &TemplateChildNode<'_>,
    out: &mut Vec<JsxEmit>,
    host: Option<&JsxExpr>,
    check_native_props: bool,
) {
    match child {
        TemplateChildNode::Element(element) => {
            collect_element(element, out, host, check_native_props, None);
        }
        TemplateChildNode::Interpolation(interpolation) => {
            collect_expression(&interpolation.content, out);
        }
        TemplateChildNode::CompoundExpression(compound) => {
            collect_compound(compound, out);
        }
        TemplateChildNode::If(node) => {
            // Keep authored guards in batch mode so a checked native attribute
            // sees the same narrowed type as the JSX branch. A synthetic or
            // recovered condition without authored text keeps the flat path.
            if check_native_props
                && let Some(branches) = node
                    .branches
                    .iter()
                    .map(|branch| {
                        let condition = match &branch.condition {
                            Some(condition) => Some(expr_of(condition)?),
                            None => None,
                        };
                        let mut body = Vec::new();
                        collect_children(&branch.children, &mut body, host, check_native_props);
                        Some((condition, body))
                    })
                    .collect::<Option<Vec<_>>>()
                && !branches.is_empty()
            {
                out.push(JsxEmit::ConditionalScope(branches));
                return;
            }
            for branch in &node.branches {
                if let Some(condition) = &branch.condition {
                    collect_expression(condition, out);
                }
                collect_children(&branch.children, out, host, check_native_props);
            }
        }
        TemplateChildNode::IfBranch(branch) => {
            if let Some(condition) = &branch.condition {
                collect_expression(condition, out);
            }
            collect_children(&branch.children, out, host, check_native_props);
        }
        TemplateChildNode::For(node) => {
            // The loop body is re-emitted *inside* the `.map()` callback so its
            // aliases (`value`, `key`) bind with their inferred element types,
            // both fixing a spurious "Cannot find name '<alias>'" and checking
            // the body against the real type. The `source` is the iterated value.
            let Some(source) = expr_of(&node.source) else {
                // A static/empty source cannot be iterated meaningfully; fall
                // back to just walking the body so nothing is silently dropped.
                collect_children(&node.children, out, host, check_native_props);
                return;
            };
            // The runtime represents a value-returning JSX `&&` as a
            // synthetic match scope to preserve the falsy value. In the
            // checker, keep the authored left operand as the true-arm guard:
            // testing the synthetic alias cannot narrow the original value.
            if check_native_props
                && node.parse_result.match_scope
                && let [TemplateChildNode::If(branches)] = node.children.as_slice()
                && let Some(truthy) = branches.branches.first()
            {
                let mut body = Vec::new();
                collect_children(&truthy.children, &mut body, host, check_native_props);
                out.push(JsxEmit::ConditionalScope(vec![(Some(source), body)]));
                return;
            }
            let mut body = Vec::new();
            collect_children(&node.children, &mut body, host, check_native_props);
            out.push(JsxEmit::ForScope {
                source,
                value_alias: node.value_alias.as_ref().and_then(alias_expr),
                key_alias: node.key_alias.as_ref().and_then(alias_expr),
                body,
            });
        }
        TemplateChildNode::TextCall(node) => {
            collect_text_call(&node.content, out);
        }
        TemplateChildNode::Text(_)
        | TemplateChildNode::Comment(_)
        | TemplateChildNode::Hoisted(_) => {}
    }
}

/// Collect adjacent authored conditional directives like the runtime's
/// structural transform, but leave orphaned/malformed branches as plain reads.
pub(super) fn collect_children(
    children: &[TemplateChildNode<'_>],
    out: &mut Vec<JsxEmit>,
    host: Option<&JsxExpr>,
    check_native_props: bool,
) {
    let mut siblings = children.iter().peekable();
    while let Some(child) = siblings.next() {
        if check_native_props
            && let TemplateChildNode::Element(element) = child
            && let Some((index, Some(guard))) = authored_branch(element, "if")
        {
            let mut body = Vec::new();
            collect_element(element, &mut body, host, check_native_props, Some(index));
            let mut branches = vec![(Some(guard), body)];
            while let Some(sibling) = siblings.peek() {
                let next = match sibling {
                    TemplateChildNode::Comment(_) => None,
                    TemplateChildNode::Text(text) if text.content.trim().is_empty() => None,
                    TemplateChildNode::Element(element) => {
                        let Some((index, condition)) = authored_branch(element, "else-if")
                            .filter(|(_, guard)| guard.is_some())
                            .or_else(|| {
                                authored_branch(element, "else")
                                    .filter(|(_, guard)| guard.is_none())
                            })
                        else {
                            break;
                        };
                        Some((element, index, condition))
                    }
                    _ => break,
                };
                siblings.next();
                if let Some((element, index, condition)) = next {
                    let terminal = condition.is_none();
                    let mut body = Vec::new();
                    collect_element(element, &mut body, host, check_native_props, Some(index));
                    branches.push((condition, body));
                    if terminal {
                        break;
                    }
                }
            }
            out.push(JsxEmit::ConditionalScope(branches));
        } else {
            collect_child(child, out, host, check_native_props);
        }
    }
}

fn authored_branch(element: &ElementNode<'_>, name: &str) -> Option<(usize, Option<JsxExpr>)> {
    element.props.iter().enumerate().find_map(|(index, prop)| {
        let PropNode::Directive(directive) = prop else {
            return None;
        };
        if directive.name != name || directive.arg.is_some() || !directive.modifiers.is_empty() {
            return None;
        }
        let guard = match &directive.exp {
            Some(expr) => Some(expr_of(expr)?),
            None => None,
        };
        Some((index, guard))
    })
}

fn collect_element(
    element: &ElementNode<'_>,
    out: &mut Vec<JsxEmit>,
    host: Option<&JsxExpr>,
    check_native_props: bool,
    guard_index: Option<usize>,
) {
    // A scoped slot binds its parameter pattern over the slot body, so
    // it owns both the pattern and the body; collecting them through the
    // ordinary prop/child walk would re-emit the pattern as a bare read
    // and evaluate the body outside the scope it introduces (#4042).
    if let Some(host) = host
        && let Some(scope) = slot::collect(element, host, check_native_props)
    {
        out.push(JsxEmit::SlotScope(scope));
        return;
    }
    let semantic_component = component::collect(element);
    let has_semantic_component = semantic_component.is_some();
    let slot_host = semantic_component
        .as_ref()
        .map(|component| component.tag().clone());
    if let Some(component) = semantic_component {
        out.push(JsxEmit::Component(component));
    }
    let native = check_native_props
        && element.tag_type == vize_ast::ElementType::Element
        && vize_carton::is_native_tag(element.tag);
    for (index, prop) in element.props.iter().enumerate() {
        if Some(index) == guard_index {
            continue;
        }
        if native && let Some(prop) = native_prop(element.tag, prop) {
            out.push(prop);
        } else if !has_semantic_component || !component::captures_prop(element, prop) {
            collect_prop(prop, out);
        }
    }
    collect_children(
        &element.children,
        out,
        slot_host.as_ref(),
        check_native_props,
    );
}

fn collect_text_call(content: &vize_ast::TextCallContent<'_>, out: &mut Vec<JsxEmit>) {
    use vize_ast::TextCallContent;
    match content {
        TextCallContent::Interpolation(interpolation) => {
            collect_expression(&interpolation.content, out);
        }
        TextCallContent::Compound(compound) => collect_compound(compound, out),
        TextCallContent::Text(_) => {}
    }
}

fn native_prop(tag: &str, prop: &PropNode<'_>) -> Option<JsxEmit> {
    let (name, value) = match prop {
        PropNode::Attribute(attribute) => {
            let value = match attribute.value.as_ref() {
                Some(text) => JsxExpr {
                    content: if (vize_shared_lib::is_boolean_attr(attribute.name)
                        && (text.content.is_empty()
                            || text.content.eq_ignore_ascii_case(attribute.name)))
                        || (attribute.name.eq_ignore_ascii_case("contenteditable")
                            && text.content.is_empty())
                    {
                        CompactString::from("true")
                    } else {
                        serde_json::to_string(text.content).ok()?.into()
                    },
                    start: text.loc.span.start,
                    end: text.loc.span.end,
                },
                None => JsxExpr {
                    content: CompactString::from(
                        if vize_shared_lib::is_boolean_attr(attribute.name)
                            || attribute.name.eq_ignore_ascii_case("contenteditable")
                        {
                            "true"
                        } else {
                            "\"\""
                        },
                    ),
                    start: attribute.name_loc.span.start,
                    end: attribute.name_loc.span.end,
                },
            };
            (attribute.name, value)
        }
        PropNode::Directive(directive) if directive.name == "bind" => {
            // Ordinary JSX attributes such as title={value} and onClick={handler}
            // lower to a named bind. Spreads keep the existing expression path.
            let ExpressionNode::Simple(name) = directive.arg.as_ref()? else {
                return None;
            };
            if !name.is_static {
                return None;
            }
            (name.content, expr_of(directive.exp.as_ref()?)?)
        }
        PropNode::Directive(_) => return None,
    };
    if matches!(name, "key" | "ref") {
        return None;
    }
    Some(JsxEmit::NativeProp {
        tag: tag.to_compact_string(),
        name: name.to_compact_string(),
        value,
    })
}

pub(super) fn collect_prop(prop: &PropNode<'_>, out: &mut Vec<JsxEmit>) {
    match prop {
        // Static `class="a"` style attributes carry only literal text.
        PropNode::Attribute(_) => {}
        PropNode::Directive(directive) => {
            // `v-model`'s value expression is the binding target: re-emit it as
            // an assignment so a `const`/`readonly`/non-lvalue binding is reported
            // at the binding. Other directive values (`v-show`, `v-if`, custom
            // `v-x:arg={…}`, `v-on` handlers, bound attributes) are plain reads.
            match directive.name {
                "model" => {
                    if let Some(exp) = &directive.exp
                        && let Some(target) = expr_of(exp)
                    {
                        out.push(JsxEmit::ModelTarget(target));
                    }
                }
                // A `v-slot` expression is a binding *pattern*, not a readable
                // value. A scoped slot whose host is known is re-emitted as its
                // own scope by [`slot::collect`], so reaching here means no host
                // was available (e.g. a native-mode dashed tag carrying
                // `v-slots`, which is not a semantic component), and re-emitting
                // the pattern as a read would fabricate `TS2304` (#4042).
                "slot" => {}
                _ => {
                    if let Some(exp) = &directive.exp {
                        collect_expression(exp, out);
                    }
                }
            }
            if let Some(arg) = &directive.arg {
                collect_expression(arg, out);
            }
        }
    }
}

pub(super) fn collect_expression(expression: &ExpressionNode<'_>, out: &mut Vec<JsxEmit>) {
    match expression {
        ExpressionNode::Simple(simple) => {
            if simple.is_static {
                return;
            }
            push_expr(simple.content, &simple.loc, out);
        }
        ExpressionNode::Compound(compound) => collect_compound(compound, out),
    }
}

fn collect_compound(compound: &CompoundExpressionNode<'_>, out: &mut Vec<JsxEmit>) {
    for child in &compound.children {
        match child {
            CompoundExpressionChild::Simple(simple) => {
                if !simple.is_static {
                    push_expr(simple.content, &simple.loc, out);
                }
            }
            CompoundExpressionChild::Compound(compound) => collect_compound(compound, out),
            CompoundExpressionChild::Interpolation(interpolation) => {
                collect_expression(&interpolation.content, out);
            }
            CompoundExpressionChild::Text(_)
            | CompoundExpressionChild::String(_)
            | CompoundExpressionChild::Symbol(_) => {}
        }
    }
}

fn push_expr(content: &str, loc: &vize_ast::SourceLocation, out: &mut Vec<JsxEmit>) {
    if let Some(expr) = jsx_expr(content, loc.span.start, loc.span.end) {
        out.push(JsxEmit::Expr(expr));
    }
}

/// Build a [`JsxExpr`] from a dynamic simple [`ExpressionNode`], or `None` when
/// the expression is static or trims to empty (e.g. a directive with no value).
pub(super) fn expr_of(expression: &ExpressionNode<'_>) -> Option<JsxExpr> {
    match expression {
        ExpressionNode::Simple(simple) if !simple.is_static => {
            jsx_expr(simple.content, simple.loc.span.start, simple.loc.span.end)
        }
        _ => None,
    }
}

/// The source text of a binding pattern stored as a simple expression (a
/// `v-for` alias or a `v-slot` scope pattern), or `None` when absent.
pub(super) fn alias_expr(alias: &ExpressionNode<'_>) -> Option<JsxExpr> {
    match alias {
        ExpressionNode::Simple(simple) => {
            let content = simple.content.trim();
            (!content.is_empty()).then(|| JsxExpr {
                content: content.to_compact_string(),
                start: simple.loc.span.start,
                end: simple.loc.span.end,
            })
        }
        ExpressionNode::Compound(_) => None,
    }
}

/// The static text of a static simple [`ExpressionNode`] (e.g. a `v-slot` name).
pub(super) fn static_text(expression: &ExpressionNode<'_>) -> Option<CompactString> {
    match expression {
        ExpressionNode::Simple(simple) if simple.is_static => {
            Some(simple.content.to_compact_string())
        }
        _ => None,
    }
}

/// Trim `content` and pair it with its byte range, or `None` when empty.
pub(super) fn jsx_expr(content: &str, start: u32, end: u32) -> Option<JsxExpr> {
    let content = content.trim();
    (!content.is_empty()).then(|| JsxExpr {
        content: content.to_compact_string(),
        start,
        end,
    })
}
