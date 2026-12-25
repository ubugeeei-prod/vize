//! Opaque public diagnostic facade over the private authoritative recorder.
use super::policy::Visibility;
use super::profile::NativeTemplateProfile;
use vize_ir_l2::artifact::{ComponentBody, ComponentFactory, L2TemplateError};
use vize_ir_l2::expr::JsExpr;
use vize_ir_l2::file::TemplateRegion;
use vize_ir_l2::op::{Attribute, Namespace};
use vize_ir_l2::provenance::ProvenanceRecord;
use vize_shared_lib::{Span, id::NodeId};
mod native;
mod walk;

/// Its ordinary diagnostic factory grants no native construction receipt.
///
/// ```compile_fail
/// use vize_ir_l1::embed::Lang;
/// use vize_ir_l1_to_l2::{native::NativeComponent, vue_file::VueL2IrRegion};
/// fn override_lang<'a>(component: NativeComponent<'a>, region: &mut VueL2IrRegion<'_, 'a>) {
///     let _ = component.construct_vue_file_in(region, Lang::Ts);
/// }
/// ```
///
/// ```compile_fail
/// use vize_ir_l1_to_l2::vue_file::NativeTemplateProfile;
/// ```
pub struct VueL2IrRegion<'f, 'a> {
    inner: TemplateRegion<'f, 'a, Visibility>,
    profile: NativeTemplateProfile,
}
impl<'f, 'a> VueL2IrRegion<'f, 'a> {
    pub(super) fn new(
        inner: TemplateRegion<'f, 'a, Visibility>,
        profile: NativeTemplateProfile,
    ) -> Self {
        Self { inner, profile }
    }
    pub(crate) fn native_profile(&self) -> NativeTemplateProfile {
        self.profile
    }
}
impl<'a> ComponentFactory<'a> for VueL2IrRegion<'_, 'a> {
    fn source(&self) -> &'a str {
        self.inner.source()
    }
    fn text(&mut self, text: &'a str, span: Span) -> Result<NodeId, L2TemplateError> {
        self.inner.text(text, span)
    }
    fn comment(&mut self, text: &'a str, span: Span) -> Result<NodeId, L2TemplateError> {
        self.inner.comment(text, span)
    }
    fn interpolation(
        &mut self,
        expression: &'a JsExpr<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        self.inner.interpolation(expression, span)
    }
    fn bind(
        &mut self,
        name: &'a str,
        name_span: Span,
        expression: &'a JsExpr<'a>,
        span: Span,
    ) -> Result<NodeId, L2TemplateError> {
        self.inner.bind(name, name_span, expression, span)
    }
    fn element<B: ComponentBody<'a>>(
        &mut self,
        tag: &'a str,
        namespace: Namespace,
        attributes: vize_shared_lib::Vec<'a, Attribute<'a>>,
        span: Span,
        body: B,
    ) -> Result<NodeId, L2TemplateError> {
        self.inner.element(tag, namespace, attributes, span, body)
    }
    fn component<B: ComponentBody<'a>>(
        &mut self,
        name: &'a str,
        attributes: vize_shared_lib::Vec<'a, Attribute<'a>>,
        span: Span,
        body: B,
    ) -> Result<NodeId, L2TemplateError> {
        self.inner.component(name, attributes, span, body)
    }
    fn record(&mut self, record: ProvenanceRecord) -> Result<(), L2TemplateError> {
        self.inner.record(record)
    }
}
