//! `v-html` lowering into the Vue dialect raw-HTML op.

use vize_ir_l1::markup::Attribute;
use vize_ir_l2::op::{BindingOp, VueHtmlOp};
use vize_ir_l2::provenance::ProvenanceSink;
use vize_shared_lib::{Box, String};

use super::binding::defer;
use super::cx::{Cx, attr_slice, attr_span};
use super::directive::Directive;
use super::element::attr_text;
use super::expr::expr_at;

pub(crate) fn lower_html<'a>(
    cx: &mut Cx<'a, impl ProvenanceSink>,
    attr: &Attribute<'a>,
    directive: &Directive<'a>,
) -> Option<BindingOp<'a>> {
    let span = attr_span(cx, attr);
    let text = attr_text(attr)
        .map(str::trim)
        .filter(|text| !text.is_empty());
    if directive.arg.is_some() || !directive.modifiers.is_empty() {
        defer(
            cx,
            "defer.v-html",
            span,
            attr_slice(cx, attr),
            String::from(
                "`v-html` is representable as `vue.html` only with no argument or modifier",
            ),
        );
        return None;
    }
    let node = cx.mint_op();
    let value = text.map(|text| expr_at(cx, text));
    cx.record(
        "lower.vue-html",
        node,
        attr_slice(cx, attr),
        || String::from("vue.html"),
        span,
    );
    Some(BindingOp::VueHtml(Box::new_in(
        VueHtmlOp { value, span },
        &cx.allocator,
    )))
}
