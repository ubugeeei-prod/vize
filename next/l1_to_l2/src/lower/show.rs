//! `v-show` lowering into the Vue dialect display-toggle op.

use vize_ir_l1::markup::Attribute;
use vize_ir_l2::op::{BindingOp, VueShowOp};
use vize_ir_l2::provenance::ProvenanceSink;
use vize_shared_lib::{Box, String};

use super::binding::{Owner, defer};
use super::cx::{Cx, attr_slice, attr_span};
use super::directive::Directive;
use super::element::attr_text;
use super::expr::expr_at;

pub(crate) fn lower_show<'a>(
    cx: &mut Cx<'a, impl ProvenanceSink>,
    attr: &Attribute<'a>,
    directive: &Directive<'a>,
    owner: &Owner<'a>,
) -> Option<BindingOp<'a>> {
    let span = attr_span(cx, attr);
    // Slot-template carriers do not apply `v-show`.
    if attr.value.is_none()
        && !owner.slot_template
        && !cx.caps.attr_value_interpolation
        && !cx.caps.scoped_slot_attrs
    {
        cx.error(span, String::from("v-show is missing expression."));
    }
    let text = attr_text(attr)
        .map(str::trim)
        .filter(|text| !text.is_empty());
    if directive.arg.is_some() || !directive.modifiers.is_empty() || text.is_none() {
        defer(
            cx,
            "defer.v-show",
            span,
            attr_slice(cx, attr),
            String::from(
                "`v-show` is representable as `vue.show` only with a value expression and no argument or modifier",
            ),
        );
        return None;
    }
    let node = cx.mint_op();
    let value = expr_at(cx, text?);
    cx.record(
        "lower.vue-show",
        node,
        attr_slice(cx, attr),
        || String::from("vue.show"),
        span,
    );
    Some(BindingOp::VueShow(Box::new_in(
        VueShowOp { value, span },
        &cx.allocator,
    )))
}
