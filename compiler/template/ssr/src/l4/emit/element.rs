//! Native element output: the start tag, the content the element's
//! directives own (`v-html`, `v-text`, a `<textarea>` value,
//! `<select v-model>`), and the end tag.

use vize_atelier_core::RuntimeHelper;
use vize_compiler_emitter::targets::dom::artifact::TransformContent;
use vize_ir_l2::op as l2;
use vize_shared_lib::cstr;

use super::{Emitter, Flags, Result, attrs, merged, model, plan_source};
use crate::codegen::helpers::escape_html;
use crate::l4::LegacyReason;
use crate::l4::string_plan::{
    SsrSegmentSource as Source, SsrStringPayloadKind, SsrStringSegment,
    SsrStringSegmentKind as Kind,
};

/// Elements whose content model or runtime helpers are outside the plan
/// emitter: script/style raw text and the outlet / dynamic component tags.
/// `textarea` renders through its own content rule; title text, entities and
/// interpolations already agree through the shared text facts.
const REFUSED_TAGS: &[&str] = &["slot", "component", "script", "style"];

/// What renders between the start and end tags.
enum Content<'r, 'a> {
    Children,
    /// `v-html`: the raw value, children ignored.
    Html(&'r l2::VueHtmlOp<'a>),
    /// `v-text`: the interpolated value, children ignored.
    Text(&'r l2::VueTextOp<'a>),
    /// `<textarea value="…">`: the escaped static value, children ignored.
    TextareaStatic(vize_shared_lib::String),
    /// `<textarea :value>` / `<textarea v-model>`: the interpolated value.
    TextareaValue(&'r vize_ir_l2::expr::ExprRef<'a>),
    /// `<select v-model>`: children see the model read.
    SelectModel(&'r l2::ModelOp<'a>),
}

impl<'r, 'a> Emitter<'_, 'r, 'a, '_, '_, '_> {
    pub(super) fn element(
        &mut self,
        open: SsrStringSegment<'r, 'a>,
        element: &'r l2::ElementOp<'a>,
        disable_nested_fragments: bool,
        inherit: bool,
        css_vars: bool,
    ) -> Result<()> {
        let tag = plan_source(&open, SsrStringPayloadKind::TagName)?;
        // ElementOp already owns literal tag classification (including v-pre).
        // Configured custom selectors remain gated at the source entry.
        let literal_empty_slot = tag == "slot"
            && self
                .facts
                .frozen_slots
                .as_ref()
                .is_some_and(|facts| facts.permits(element));
        if REFUSED_TAGS.contains(&tag) && !literal_empty_slot {
            return Err(LegacyReason::Element.into());
        }
        // `<template #default>` inside `<Suspense>` is not a tag. A plain
        // `<template>` still renders its own element.
        if tag == "template"
            && element
                .bindings
                .iter()
                .any(|binding| matches!(binding, l2::BindingOp::SlotContent(_)))
        {
            self.pos += 1;
            let _attached =
                self.take_attached(element.attributes.len() + element.bindings.len())?;
            self.children(Flags {
                as_fragment: false,
                disable_nested_fragments,
                disable_comments: false,
                inherit_attrs: false,
                css_vars,
            })?;
            return self.close(Kind::CloseElement, |source| {
                matches!(source, Source::Element(closed) if core::ptr::eq(*closed, element))
            });
        }
        self.pos += 1;
        let attached = self.take_attached(element.attributes.len() + element.bindings.len())?;
        let attached = attached.as_slice();
        attrs::admit(attached, open.fact, tag)?;
        let content = content(attached, tag);

        self.ctx.push_string_part_static("<");
        self.ctx
            .push_string_part_static_mapped(tag, open_tag_anchor(self.ctx.source, element, tag));
        let mut owned_content = None;
        if inherit || css_vars || merged::needs_merged(attached) {
            if let Some(merged) = self.merged_attrs(attached, tag, inherit, css_vars)? {
                self.ctx.push_string_part_dynamic_spanned(merged.attrs);
                owned_content = merged.content;
            }
        } else {
            attrs::emit_inline(self, attached, tag)?;
        }
        let options = self.ctx.options;
        if let Some(scope_id) = &options.scope_id {
            self.ctx.push_string_part_static(" ");
            self.ctx.push_string_part_static(scope_id);
        }
        if self.ctx.with_slot_scope_id {
            self.ctx.push_string_part_dynamic("_scopeId");
        }
        if tag == "option" {
            model::emit_option_selected(self, attached)?;
        }
        self.ctx.push_string_part_static(">");

        let void = vize_shared_lib::is_void_tag(tag);
        if void {
            if !element.children.ops.is_empty() {
                return Err(LegacyReason::Structure.into());
            }
        } else if let Some(owned) = owned_content {
            self.ctx.push_string_part_dynamic(&owned);
            self.skip_children()?;
        } else {
            self.content(content)?;
        }
        self.close(
            Kind::CloseElement,
            |source| matches!(source, Source::Element(closed) if core::ptr::eq(*closed, element)),
        )?;
        if !void {
            self.ctx.push_string_part_static("</");
            self.ctx.push_string_part_static(tag);
            self.ctx.push_string_part_static(">");
        }
        Ok(())
    }

    fn content(&mut self, content: Content<'r, 'a>) -> Result<()> {
        let flags = Flags {
            as_fragment: false,
            disable_nested_fragments: false,
            disable_comments: false,
            inherit_attrs: false,
            css_vars: false,
        };
        match content {
            Content::Children => self.children(flags),
            Content::Html(html) => {
                let value = html.value.as_ref().ok_or(LegacyReason::Binding)?;
                let exp = self.expr(value, TransformContent::Decoded)?;
                self.ctx.push_string_part_dynamic(&cstr!("({exp}) ?? ''"));
                self.skip_children()
            }
            Content::Text(text) => {
                let value = text.value.as_ref().ok_or(LegacyReason::Binding)?;
                let exp = self.expr(value, TransformContent::Decoded)?;
                self.ctx.use_ssr_helper(RuntimeHelper::SsrInterpolate);
                self.ctx
                    .push_string_part_dynamic(&cstr!("_ssrInterpolate({exp})"));
                self.skip_children()
            }
            Content::TextareaStatic(value) => {
                self.ctx.push_string_part_static(&escape_html(&value));
                self.skip_children()
            }
            Content::TextareaValue(value) => {
                let exp = self.expr(value, TransformContent::Decoded)?;
                self.ctx.use_ssr_helper(RuntimeHelper::SsrInterpolate);
                self.ctx
                    .push_string_part_dynamic(&cstr!("_ssrInterpolate({exp})"));
                self.skip_children()
            }
            Content::SelectModel(model) => {
                let exp = self.expr(&model.contract.read, TransformContent::Decoded)?;
                self.select_models.push(exp);
                let result = self.children(flags);
                self.select_models.pop();
                result
            }
        }
    }

    /// Consume a child list the legacy walker never renders (the element's
    /// directive owns its content), keeping the plan balanced.
    fn skip_children(&mut self) -> Result<()> {
        self.pos = self.region_end(self.pos)?;
        Ok(())
    }
}

/// Where the open-tag name is anchored.
///
/// An authored tag maps at the byte after `<`. An implicit `tbody` or `tr`
/// has no tag in the source: its span starts at the triggering child's `<`,
/// and the legacy walker anchors the synthesized name one byte later than
/// that (zero-width loc at the child tag name, then `start + 1`).
fn open_tag_anchor(source: &str, element: &l2::ElementOp<'_>, tag: &str) -> u32 {
    let start = element.span.start;
    let authored = source.get(start as usize..).is_some_and(|rest| {
        let Some(name) = rest.strip_prefix('<') else {
            return false;
        };
        name.starts_with(tag)
            && name
                .as_bytes()
                .get(tag.len())
                .is_some_and(|byte| !byte.is_ascii_alphanumeric() && *byte != b'-')
    });
    if authored {
        start + 1
    } else {
        start.saturating_add(2)
    }
}

/// The legacy precedence: `v-html`, then `v-text`, then the form models.
fn content<'r, 'a>(attached: &[SsrStringSegment<'r, 'a>], tag: &str) -> Content<'r, 'a> {
    let bindings = || {
        attached.iter().filter_map(|segment| match segment.source {
            Source::Binding(binding) => Some(binding),
            _ => None,
        })
    };
    if let Some(html) = bindings().find_map(|binding| match binding {
        l2::BindingOp::VueHtml(html) => Some(&**html),
        _ => None,
    }) {
        return Content::Html(html);
    }
    // A `<textarea>` renders its `value` as text content, as Vue's
    // `ssrTransformElement` does.
    if tag == "textarea"
        && let Some(value) = attrs::static_value(attached, "value")
    {
        return Content::TextareaStatic(value);
    }
    if let Some(text) = bindings().find_map(|binding| match binding {
        l2::BindingOp::VueText(text) => Some(&**text),
        _ => None,
    }) {
        return Content::Text(text);
    }
    if tag == "textarea"
        && let Some(value) = attrs::bound_value(attached, "value")
    {
        return Content::TextareaValue(value);
    }
    let model = bindings().find_map(|binding| match binding {
        l2::BindingOp::Model(model) => Some(&**model),
        _ => None,
    });
    match (tag, model) {
        ("textarea", Some(model)) => Content::TextareaValue(&model.contract.read),
        ("select", Some(model)) => Content::SelectModel(model),
        _ => Content::Children,
    }
}
