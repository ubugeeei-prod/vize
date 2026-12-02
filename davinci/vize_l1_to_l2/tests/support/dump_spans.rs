//! Owned folio span oracle: every span that survives into the lifetime-free
//! L2 folio must resolve against the authored source.

use vize_l0::{SourceRoot, Span};
use vize_l2::dump::{
    Attribute as DumpAttribute, Binding as DumpBinding, Expr as DumpExpr,
    ForBinding as DumpForBinding, Name as DumpName, Op as DumpOp, Page as L2Page,
};
use vize_l2::expr::OpaqueReason;

pub fn assert_folio_spans_resolve(source: &str, folio: &L2Page, context: &str) {
    let root = SourceRoot::new(source).expect("authored source");
    for op in &folio.ops {
        assert_op(source, root, op, context);
    }
}

fn assert_op(source: &str, root: SourceRoot<'_>, op: &DumpOp, context: &str) {
    match op {
        DumpOp::Element(element) => {
            assert_span(source, root, element.span, "element", context);
            assert_attributes(source, root, &element.attributes, context);
            assert_bindings(source, root, &element.bindings, context);
            assert_ops(source, root, &element.children, context);
        }
        DumpOp::Component(component) => {
            assert_span(source, root, component.span, "component", context);
            assert_attributes(source, root, &component.attributes, context);
            assert_bindings(source, root, &component.bindings, context);
            assert_ops(source, root, &component.children, context);
        }
        DumpOp::Text(text) => assert_span(source, root, text.span, "text", context),
        DumpOp::Comment(comment) => assert_span(source, root, comment.span, "comment", context),
        DumpOp::Interpolation(interpolation) => {
            assert_span(source, root, interpolation.span, "interpolation", context);
            assert_expr(source, root, &interpolation.expression, context);
        }
        DumpOp::ChildValue(child) => {
            assert_span(source, root, child.span, "jsx child value", context);
            assert_expr(source, root, &child.expression, context);
        }
        DumpOp::RenderExpr(host) => {
            assert_span(source, root, host.span, "render expression", context);
            assert_expr(source, root, &host.expression, context);
            for region in &host.regions {
                assert_span(source, root, region.span, "render root", context);
                assert_ops(source, root, &region.ops, context);
            }
        }
        DumpOp::If(if_op) => {
            assert_span(source, root, if_op.span, "if", context);
            for branch in &if_op.branches {
                assert_span(source, root, branch.span, "if branch", context);
                if let Some(condition) = &branch.condition {
                    assert_expr(source, root, condition, context);
                }
                assert_ops(source, root, &branch.ops, context);
            }
        }
        DumpOp::For(for_op) => {
            assert_span(source, root, for_op.span, "for", context);
            assert_for_binding(source, root, &for_op.binding, context);
            assert_ops(source, root, &for_op.ops, context);
        }
        DumpOp::And(and) => {
            assert_span(source, root, and.span, "and", context);
            assert_expr(source, root, &and.left, context);
            assert_ops(source, root, &and.ops, context);
        }
        DumpOp::OriginalFor(for_op) => {
            assert_span(source, root, for_op.span, "original for", context);
            assert_ops(source, root, &for_op.ops, context);
        }
        DumpOp::Slot(slot) => {
            assert_span(source, root, slot.span, "slot", context);
            assert_name(source, root, &slot.name, context);
            assert_attributes(source, root, &slot.attributes, context);
            assert_bindings(source, root, &slot.bindings, context);
            assert_ops(source, root, &slot.fallback, context);
        }
    }
}

fn assert_ops(source: &str, root: SourceRoot<'_>, ops: &[DumpOp], context: &str) {
    for op in ops {
        assert_op(source, root, op, context);
    }
}

fn assert_attributes(source: &str, root: SourceRoot<'_>, attrs: &[DumpAttribute], context: &str) {
    for attr in attrs {
        assert_span(source, root, attr.span, "attribute", context);
    }
}

fn assert_bindings(source: &str, root: SourceRoot<'_>, bindings: &[DumpBinding], context: &str) {
    for binding in bindings {
        match binding {
            DumpBinding::Bind(bind) => {
                assert_span(source, root, bind.span, "bind", context);
                if let Some(name) = &bind.name {
                    assert_name(source, root, name, context);
                }
                if let Some(value) = &bind.value {
                    assert_expr(source, root, value, context);
                }
            }
            DumpBinding::On(on) => {
                assert_span(source, root, on.span, "on", context);
                if let Some(name) = &on.name {
                    assert_name(source, root, name, context);
                }
                if let Some(handler) = &on.handler {
                    assert_expr(source, root, handler, context);
                }
            }
            DumpBinding::Model(model) => {
                assert_span(source, root, model.span, "model", context);
                assert_expr(source, root, &model.contract.read, context);
                assert_expr(source, root, &model.contract.write, context);
                if let Some(argument) = &model.argument {
                    assert_name(source, root, argument, context);
                }
                assert_attributes(source, root, &model.attributes, context);
            }
            DumpBinding::SlotContent(content) => {
                assert_span(source, root, content.span, "slot content", context);
                if let Some(name) = &content.name {
                    assert_name(source, root, name, context);
                }
                if let Some(params) = &content.params {
                    assert_expr(source, root, params, context);
                }
            }
            DumpBinding::SlotsObject(object) => {
                assert_span(source, root, object.span, "slots object", context);
                assert_expr(source, root, &object.value, context);
            }
            DumpBinding::VueDirective(directive) => {
                assert_span(source, root, directive.span, "vue directive", context);
                if let Some(argument) = &directive.argument {
                    assert_name(source, root, argument, context);
                }
                if let Some(value) = &directive.value {
                    assert_expr(source, root, value, context);
                }
            }
            DumpBinding::VueCssBind(css) => {
                assert_span(source, root, css.span, "css bind", context);
                assert_expr(source, root, &css.value, context);
            }
            DumpBinding::VueSync(sync) => {
                assert_span(source, root, sync.span, "sync", context);
                assert_expr(source, root, &sync.value, context);
            }
            DumpBinding::VueSlotScope(slot) => {
                assert_span(source, root, slot.span, "slot scope", context);
                if let Some(params) = &slot.params {
                    assert_expr(source, root, params, context);
                }
            }
            DumpBinding::VueOnce(once) => assert_span(source, root, once.span, "once", context),
            DumpBinding::VueMemo(memo) => {
                assert_span(source, root, memo.span, "memo", context);
                assert_expr(source, root, &memo.value, context);
            }
            DumpBinding::VueShow(show) => {
                assert_span(source, root, show.span, "show", context);
                assert_expr(source, root, &show.value, context);
            }
            DumpBinding::VueHtml(html) => {
                assert_span(source, root, html.span, "html", context);
                if let Some(value) = &html.value {
                    assert_expr(source, root, value, context);
                }
            }
            DumpBinding::VueText(text) => {
                assert_span(source, root, text.span, "text", context);
                if let Some(value) = &text.value {
                    assert_expr(source, root, value, context);
                }
            }
            DumpBinding::VueCloak(cloak) => {
                assert_span(source, root, cloak.span, "cloak", context);
            }
        }
    }
}

fn assert_name(source: &str, root: SourceRoot<'_>, name: &DumpName, context: &str) {
    match name {
        DumpName::Static(_) => {}
        DumpName::Dynamic(expr) => assert_expr(source, root, expr, context),
    }
}

fn assert_for_binding(source: &str, root: SourceRoot<'_>, binding: &DumpForBinding, context: &str) {
    assert_expr(source, root, &binding.source, context);
    assert_expr(source, root, &binding.value, context);
    if let Some(key) = &binding.key {
        assert_expr(source, root, key, context);
    }
    if let Some(index) = &binding.index {
        assert_expr(source, root, index, context);
    }
}

fn assert_expr(source: &str, root: SourceRoot<'_>, expr: &DumpExpr, context: &str) {
    match expr {
        DumpExpr::Js {
            source: expr_source,
            span,
        }
        | DumpExpr::Foreign {
            source: expr_source,
            span,
            ..
        }
        | DumpExpr::Filter {
            source: expr_source,
            span,
        } => {
            assert_span(source, root, *span, "expression", context);
            assert_expr_source(source, *span, expr_source.as_str(), context);
        }
        DumpExpr::Opaque {
            reason,
            source: expr_source,
            span,
        } => {
            assert_span(source, root, *span, "expression", context);
            if *reason != OpaqueReason::Compound {
                assert_expr_source(source, *span, expr_source.as_str(), context);
            }
        }
    }
}

fn assert_expr_source(source: &str, span: Span, expr_source: &str, context: &str) {
    let slice = exact_slice(source, span);
    if slice == expr_source
        || is_normalized_same_name_expr(slice, expr_source)
        // Admission decodes character references, as the shipped parser does.
        || vize_l4::targets::dom::artifact::decode_template_entities(slice).as_str() == expr_source
        || is_legacy_synthetic_expr(slice, expr_source)
    {
        return;
    }
    assert_eq!(
        slice, expr_source,
        "expression source is not authored at @{}:{}: {context}",
        span.start, span.end
    );
}

fn is_normalized_same_name_expr(authored_slice: &str, expr_source: &str) -> bool {
    if !authored_slice.contains('-') {
        return false;
    }

    let mut normalized = std::string::String::with_capacity(authored_slice.len());
    let mut uppercase_next = false;
    for ch in authored_slice.chars() {
        if ch == '-' {
            uppercase_next = true;
            continue;
        }
        if uppercase_next {
            normalized.extend(ch.to_uppercase());
            uppercase_next = false;
        } else {
            normalized.push(ch);
        }
    }
    normalized == expr_source
}

fn is_legacy_synthetic_expr(authored_slice: &str, expr_source: &str) -> bool {
    (expr_source.starts_with("_filter_") && authored_slice.contains('|'))
        || (expr_source.starts_with("$event => ((") && authored_slice.contains(".sync"))
}

fn assert_span(source: &str, root: SourceRoot<'_>, span: Span, label: &str, context: &str) {
    assert!(
        root.contains_span(span),
        "{label} owned-folio span @{}:{} is not a valid authored UTF-8 range in source length {}: {context}",
        span.start,
        span.end,
        source.len()
    );
}

fn exact_slice(source: &str, span: Span) -> &str {
    &source[span.start as usize..span.end as usize]
}
