//! `v-cloak` lowering into the Vue dialect cloak marker.

use vize_ir_l1::markup::Attribute;
use vize_ir_l2::op::{BindingOp, VueCloakOp};
use vize_ir_l2::provenance::ProvenanceSink;
use vize_shared_lib::{Box, String};

use super::cx::{Cx, attr_slice, attr_span};
use super::directive::Directive;

pub(crate) fn lower_cloak<'a>(
    cx: &mut Cx<'a, impl ProvenanceSink>,
    attr: &Attribute<'a>,
    _directive: &Directive<'a>,
) -> BindingOp<'a> {
    let span = attr_span(cx, attr);
    let node = cx.mint_op();
    cx.record(
        "lower.vue-cloak",
        node,
        attr_slice(cx, attr),
        || String::from("vue.cloak"),
        span,
    );
    BindingOp::VueCloak(Box::new_in(VueCloakOp { span }, &cx.allocator))
}
