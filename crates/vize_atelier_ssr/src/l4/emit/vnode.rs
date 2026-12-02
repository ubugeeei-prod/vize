//! The VNode fallback a slot function returns when the parent renders on
//! the client: `_createElementVNode` / `_createVNode` / `_createTextVNode`
//! trees built from the same plan ranges as the push form.

use vize_atelier_core::RuntimeHelper;
use vize_l0::{String, ToCompactString, cstr};
use vize_l2::op as l2;
use vize_l4::targets::dom::artifact::{TransformContent, decode_ssr_static_text};

use super::slots::Ranges;
use super::{Emitter, Result, plan_source, text};
use crate::codegen::element::props::quoted_js_string;
use crate::l4::string_plan::{
    SsrSegmentSource as Source, SsrStringPayloadKind, SsrStringSegmentKind as Kind,
};
use crate::l4::{AdmissionFailure, LegacyReason};

/// `[a, b]` over already rendered children.
pub(super) fn array(expressions: &[String]) -> String {
    cstr!("[{}]", expressions.join(", "))
}

/// VNode children and the text run still open at their end. Adjacent text
/// and interpolations become one text VNode, as Vue's `transformText` joins
/// them (#11593).
#[derive(Default)]
struct Children {
    expressions: std::vec::Vec<String>,
    run: std::vec::Vec<String>,
    dynamic_text: bool,
}

impl<'r, 'a> Emitter<'_, 'r, 'a, '_, '_, '_> {
    /// `vnode_children_expression` over plan ranges.
    pub(super) fn vnode_list(&mut self, ranges: &Ranges) -> Result<String> {
        let mut children = Children::default();
        for &(start, end) in ranges {
            self.pos = start;
            self.vnode_child(&mut children)?;
            if self.pos != end {
                return Err(AdmissionFailure::Invalid(
                    "vnode emission left its plan range",
                ));
            }
        }
        Ok(array(&self.finish_children(children)))
    }

    /// The VNode expressions of the region at the cursor, up to its close.
    pub(super) fn vnode_region(&mut self) -> Result<std::vec::Vec<String>> {
        let children = self.vnode_region_children()?;
        Ok(self.finish_children(children))
    }

    fn vnode_region_children(&mut self) -> Result<Children> {
        let mut children = Children::default();
        while let Some(segment) = self.segments.get(self.pos) {
            if super::region::is_close(segment.kind) {
                break;
            }
            self.vnode_child(&mut children)?;
        }
        Ok(children)
    }

    /// Close the open text run into one `_createTextVNode(...)`.
    fn flush_text_run(&mut self, children: &mut Children) {
        if children.run.is_empty() {
            return;
        }
        self.ctx.use_core_helper(RuntimeHelper::CreateText);
        let run = children.run.join(" + ");
        children.run.clear();
        children.expressions.push(cstr!("_createTextVNode({run})"));
    }

    fn finish_children(&mut self, mut children: Children) -> std::vec::Vec<String> {
        self.flush_text_run(&mut children);
        children.expressions
    }

    /// One finished child expression, after the text run before it.
    fn push_child(&mut self, children: &mut Children, expression: String) {
        self.flush_text_run(children);
        children.expressions.push(expression);
    }

    /// `vnode_child_expression` for the child at the cursor. Text and
    /// interpolations, a merged L2 text run included, extend the open run.
    fn vnode_child(&mut self, children: &mut Children) -> Result<()> {
        let segment = self.segment(self.pos)?;
        match (segment.kind, segment.source) {
            (Kind::Text, Source::Text(_)) => {
                self.pos += 1;
                let content = plan_source(&segment, SsrStringPayloadKind::Text)?;
                if let Some(part) = self.vnode_text(content)? {
                    children.run.push(part);
                }
            }
            (Kind::DynamicText, Source::Interpolation(interpolation)) => {
                self.pos += 1;
                children.dynamic_text = true;
                match text::compound_parts(self.facts.texts, &segment, interpolation)? {
                    Some(parts) => {
                        for part in parts {
                            if part.dynamic {
                                let exp = text::decode_interpolation_js(
                                    self.text_expr(part.text.as_str())?,
                                );
                                children.run.push(self.vnode_display(&exp));
                            } else if let Some(part) = self.vnode_text(&part.text)? {
                                children.run.push(part);
                            }
                        }
                    }
                    None => {
                        let exp = text::decode_interpolation_js(
                            self.expr(&interpolation.expression, TransformContent::Padded)?,
                        );
                        children.run.push(self.vnode_display(&exp));
                    }
                }
            }
            (Kind::OpenElement, Source::Element(element))
                if element.tag == "template"
                    && element
                        .bindings
                        .iter()
                        .any(|binding| matches!(binding, l2::BindingOp::SlotContent(_))) =>
            {
                // The walker renders no node for a slot `<template>`.
                self.pos += 1;
                let _attached =
                    self.take_attached(element.attributes.len() + element.bindings.len())?;
                self.flush_text_run(children);
                children.expressions.extend(self.vnode_region()?);
                self.close(Kind::CloseElement, |source| {
                    matches!(source, Source::Element(closed) if core::ptr::eq(*closed, element))
                })?;
            }
            (Kind::OpenElement, Source::Element(element)) => {
                let expression =
                    vize_l0::ensure_sufficient_stack(|| self.vnode_element(element, None))?;
                self.push_child(children, expression);
            }
            (Kind::Component, Source::Component(component)) => {
                let expression =
                    vize_l0::ensure_sufficient_stack(|| self.vnode_component(component, None))?;
                self.push_child(children, expression);
            }
            (Kind::SlotOutlet, Source::Slot(slot)) => {
                let expression =
                    vize_l0::ensure_sufficient_stack(|| self.vnode_outlet(slot, None))?;
                self.push_child(children, expression);
            }
            (Kind::If, Source::If(if_op)) => {
                let expression = vize_l0::ensure_sufficient_stack(|| self.vnode_if(if_op))?;
                self.push_child(children, expression);
            }
            (Kind::For, Source::For(for_op)) => {
                let expression = vize_l0::ensure_sufficient_stack(|| self.vnode_for(for_op))?;
                self.push_child(children, expression);
            }
            (Kind::Comment, Source::Comment(comment)) => {
                self.pos += 1;
                self.ctx.use_core_helper(RuntimeHelper::CreateComment);
                let quoted = quoted_js_string(comment.content);
                self.push_child(children, cstr!("_createCommentVNode({quoted})"));
            }
            _ => return Err(LegacyReason::Operation.into()),
        }
        Ok(())
    }

    /// A text run part: `"..."`; empty text renders nothing.
    fn vnode_text(&mut self, content: &str) -> Result<Option<String>> {
        let decoded = decode_ssr_static_text(content);
        text::admit_decoded(content, &decoded)?;
        Ok((!decoded.is_empty()).then(|| quoted_js_string(&decoded)))
    }

    /// A text run part: `_toDisplayString(exp)`.
    fn vnode_display(&mut self, exp: &str) -> String {
        self.ctx.use_core_helper(RuntimeHelper::ToDisplayString);
        cstr!("_toDisplayString({exp})")
    }

    /// `_createElementVNode("tag", props, children)`.
    pub(super) fn vnode_element(
        &mut self,
        element: &'r l2::ElementOp<'a>,
        key: Option<&str>,
    ) -> Result<String> {
        let open = self.segment(self.pos)?;
        let tag = plan_source(&open, SsrStringPayloadKind::TagName)?;
        self.pos += 1;
        let attached = self.take_attached(element.attributes.len() + element.bindings.len())?;
        let attached = attached.as_slice();
        self.ctx.use_core_helper(RuntimeHelper::CreateElementVNode);
        let props = self.vnode_element_props(attached, key)?;
        let (children, dynamic_text) = match self.direct_children(self.pos)?.as_slice() {
            [] => ("null".to_compact_string(), false),
            [only]
                if self
                    .segments
                    .get(*only)
                    .is_some_and(|s| s.kind == Kind::Text) =>
            {
                let segment = self.segment(*only)?;
                self.pos += 1;
                let content = plan_source(&segment, SsrStringPayloadKind::Text)?;
                let decoded = decode_ssr_static_text(content);
                text::admit_decoded(content, &decoded)?;
                (quoted_js_string(&decoded), false)
            }
            _ => {
                let parts = self.vnode_region_children()?;
                if parts.expressions.is_empty() && !parts.run.is_empty() {
                    (parts.run.join(" + ").into(), parts.dynamic_text)
                } else {
                    (array(&self.finish_children(parts)), false)
                }
            }
        };
        self.close(
            Kind::CloseElement,
            |source| matches!(source, Source::Element(closed) if core::ptr::eq(*closed, element)),
        )?;
        let tag = quoted_js_string(tag);
        let text_flag = if dynamic_text { ", 1 /* TEXT */" } else { "" };
        Ok(cstr!(
            "_createElementVNode({tag}, {props}, {children}{text_flag})"
        ))
    }

    /// `_createVNode(callee, props, slots)`.
    pub(super) fn vnode_component(
        &mut self,
        component: &'r l2::ComponentOp<'a>,
        key: Option<&str>,
    ) -> Result<String> {
        let open = self.segment(self.pos)?;
        let name = component
            .callee
            .asset_name()
            .map(|name| {
                let planned = plan_source(&open, SsrStringPayloadKind::ComponentName)?;
                if planned != name {
                    return Err(AdmissionFailure::Invalid(
                        "component asset payload changed its current name",
                    ));
                }
                Ok(name)
            })
            .transpose()?;
        super::component::admit_slots(
            component,
            if matches!(component.callee, l2::ComponentCallee::Asset(_)) {
                name
            } else {
                None
            },
        )?;
        self.pos += 1;
        let attached = self.take_attached(
            component.callee.attached_count()
                + component.attributes.len()
                + component.bindings.len(),
        )?;
        let attached = attached.as_slice();
        super::component::admit_callee(component, attached, open.fact)?;
        self.ctx.use_core_helper(RuntimeHelper::CreateVNode);
        let (callee, props) = match &component.callee {
            l2::ComponentCallee::Asset(_) => {
                let name =
                    name.ok_or(AdmissionFailure::Invalid("component asset lost its name"))?;
                let callee = match self.ctx.resolve_component_binding_expr(name) {
                    Some(binding) => binding,
                    None => self.ctx.resolved_component_callee(name),
                };
                (callee, self.component_props(attached)?)
            }
            l2::ComponentCallee::DirectValue(_, _)
            | l2::ComponentCallee::FrameworkSelection(_)
            | l2::ComponentCallee::ResolvedAssetSlots(_)
            | l2::ComponentCallee::ResolvedAssetArray(_)
            | l2::ComponentCallee::RuntimeValue(_, _) => {
                let callee = self.value_callee(component, attached)?;
                let props =
                    self.component_props(&super::component::without_callee(component, attached)?)?;
                (callee, props)
            }
        };
        let props = self.ctx.vnode_loop_key_props(&props, key);
        let slots = self.vnode_slots(component)?;
        self.close(Kind::CloseComponent, |source| {
            matches!(source, Source::Component(closed) if core::ptr::eq(*closed, component))
        })?;
        Ok(cstr!("_createVNode({callee}, {props}, {slots})"))
    }

    /// The VNode slots object of the component content at the cursor.
    pub(super) fn vnode_slots(&mut self, component: &'r l2::ComponentOp<'a>) -> Result<String> {
        let start = self.pos;
        let slots = self.component_slots(component, start)?;
        let legacy_carrier = slots.own.is_some()
            || !slots.named.is_empty()
            || !slots.dynamic.is_empty()
            || component
                .bindings
                .iter()
                .any(|binding| matches!(binding, l2::BindingOp::SlotsObject(_)));
        if component.callee.children_policy() == Some(l2::ComponentChildren::Array)
            && !legacy_carrier
        {
            return if component.children.ops.is_empty() {
                Ok("null".to_compact_string())
            } else {
                Ok(array(&self.vnode_region()?))
            };
        }
        let has_content = slots.own.is_some()
            || !slots.default.is_empty()
            || !slots.named.is_empty()
            || !slots.dynamic.is_empty();
        if !has_content {
            return Ok(slots
                .forwarded
                .unwrap_or_else(|| "null".to_compact_string()));
        }
        if component.callee.children_policy() == Some(l2::ComponentChildren::Slots)
            && slots.own.is_none()
            && slots.named.is_empty()
            && slots.dynamic.is_empty()
        {
            let mut out = String::from("{ default: () => ");
            out.push_str(&self.vnode_list(&slots.default)?);
            if let Some(forwarded) = &slots.forwarded {
                out.push_str(", ...(");
                out.push_str(forwarded);
                out.push(')');
            }
            out.push_str(" }");
            self.pos = self.region_end(start)?;
            return Ok(out);
        }
        if !slots.dynamic.is_empty() {
            let out = self.vnode_create_slots(&slots)?;
            self.pos = self.region_end(start)?;
            return Ok(out);
        }
        self.ctx.use_core_helper(RuntimeHelper::WithCtx);
        let mut out = String::from("{ ");
        if let Some(own) = &slots.own {
            out.push_str(&self.vnode_slot_entry(own)?);
            out.push_str(", ");
        } else {
            for named in &slots.named {
                out.push_str(&self.vnode_slot_entry(named)?);
                out.push_str(", ");
            }
            if !slots.default.is_empty() {
                out.push_str("default: _withCtx(() => ");
                out.push_str(&self.vnode_list(&slots.default)?);
                out.push_str("), ");
            }
        }
        match &slots.forwarded {
            Some(expression) => {
                out.push_str("...(");
                out.push_str(expression);
                out.push(')');
            }
            None => out.push_str(self.slot_flag(&slots)),
        }
        out.push_str(" }");
        self.pos = self.region_end(start)?;
        Ok(out)
    }

    /// `name: _withCtx((params) => [children])`.
    pub(super) fn vnode_slot_entry(&mut self, spec: &super::slots::SlotSpec) -> Result<String> {
        let key = if is_identifier(&spec.name) {
            spec.name.clone()
        } else {
            quoted_js_string(&spec.name)
        };
        Ok(cstr!("{key}: {}", self.vnode_slot_fn(spec)?))
    }

    /// `_withCtx((params) => [children])`.
    pub(super) fn vnode_slot_fn(&mut self, spec: &super::slots::SlotSpec) -> Result<String> {
        let mut params = vize_l0::FxHashSet::default();
        if let Some(pattern) = spec.pattern.as_deref() {
            crate::codegen::helpers::extract_destructure_params(pattern.trim(), &mut params);
        }
        let mark = self.exprs.enter_slot(spec.pattern.as_deref().unwrap_or(""));
        let scoped = !params.is_empty();
        if scoped {
            self.scoped_params.push(params);
        }
        let children = self.vnode_list(&spec.ranges);
        if scoped {
            self.scoped_params.pop();
        }
        self.exprs.leave(mark);
        let pattern = spec.pattern.as_deref().unwrap_or("_");
        Ok(cstr!("_withCtx(({pattern}) => {})", children?))
    }

    /// The position of the closing segment of the region starting at `start`.
    pub(super) fn region_end(&self, start: usize) -> Result<usize> {
        let children = self.direct_children(start)?;
        match children.last() {
            Some(last) => self.child_end(*last),
            None => Ok(start),
        }
    }
}

fn is_identifier(name: &str) -> bool {
    crate::codegen::element::props::is_valid_js_identifier(name)
}
