//! Components and the server-side built-ins: `ssrRenderComponent`,
//! `ssrRenderTeleport`, `ssrRenderSuspense`, and the transparent
//! `<Transition>` / `<KeepAlive>` wrappers.

use vize_atelier_core::RuntimeHelper;
use vize_atelier_core::codegen::document::{EmitDocument, anchor_binding_read};
use vize_l0::{String, ToCompactString, cstr};
use vize_l2::op::{self as l2, DynamicName};
use vize_l4::targets::dom::artifact::{TransformContent, decode_template_entities};

use super::attrs::{Attached, admit_value};
use super::{Emitter, Flags, Result, plan_source, require_dynamic};
use crate::codegen::element::props::quoted_js_string;
use crate::l4::string_plan::{
    SsrSegmentSource as Source, SsrStringPayloadKind, SsrStringSegment,
    SsrStringSegmentKind as Kind,
};
use crate::l4::{AdmissionFailure, LegacyReason};

mod callee;
pub(super) use callee::{admit_callee, without_callee};

/// Built-ins the server renders as their children.
fn is_transparent_builtin(name: &str) -> bool {
    matches!(
        name,
        "Transition"
            | "transition"
            | "BaseTransition"
            | "base-transition"
            | "KeepAlive"
            | "keep-alive"
    )
}

/// A historical generic slots record is not typed forwarding authority.
/// Built-ins use their own slot ABIs and remain unsupported in this slice.
pub(super) fn admit_slots(component: &l2::ComponentOp<'_>, name: Option<&str>) -> Result<()> {
    for binding in &component.bindings {
        match binding {
            l2::BindingOp::VueDirective(directive) if directive.name == "slots" => {
                return Err(LegacyReason::Operation.into());
            }
            l2::BindingOp::SlotsObject(_)
                if name.is_some_and(|name| {
                    is_transparent_builtin(name)
                        || matches!(
                            name,
                            "Suspense"
                                | "suspense"
                                | "TransitionGroup"
                                | "transition-group"
                                | "Teleport"
                                | "teleport"
                        )
                }) =>
            {
                return Err(LegacyReason::Operation.into());
            }
            _ => {}
        }
    }
    Ok(())
}

/// Component attachments the plan emitter owns. `v-slot` carriers and Vue 2
/// sugar keep the legacy lane; directives the legacy prop walk ignores stay
/// ignored.
fn admit(
    component: &l2::ComponentOp<'_>,
    attached: &Attached<'_, '_>,
    owner_fact: u32,
) -> Result<()> {
    admit_callee(component, attached, owner_fact)?;
    for segment in attached {
        match (segment.kind, segment.source) {
            (Kind::ComponentCallee, Source::Callee(value))
                if component
                    .callee
                    .direct_value()
                    .is_some_and(|expected| core::ptr::eq(expected, value))
                    && Some(segment.fact) == owner_fact.checked_add(1) => {}
            (Kind::StaticAttribute, Source::Attribute(_)) if segment.fact == owner_fact => {}
            (_, Source::Binding(binding)) => {
                // Only the bindings that render an expression must read a
                // dynamic fact; ignored directives keep their own partition.
                if matches!(
                    binding,
                    l2::BindingOp::Bind(_)
                        | l2::BindingOp::On(_)
                        | l2::BindingOp::Model(_)
                        | l2::BindingOp::VueShow(_)
                        | l2::BindingOp::SlotsObject(_)
                ) {
                    require_dynamic(segment)?;
                }
                match binding {
                    l2::BindingOp::Bind(bind) => admit_value(bind.value.as_ref())?,
                    l2::BindingOp::On(on) => {
                        if on.handler.is_some_and(|handler| handler.body().is_some()) {
                            return Err(LegacyReason::Binding.into());
                        }
                        if let Some(handler) = &on.expression() {
                            admit_value(Some(handler))?;
                        }
                    }
                    l2::BindingOp::Model(model) => admit_value(Some(&model.contract.read))?,
                    l2::BindingOp::VueShow(show) => admit_value(Some(&show.value))?,
                    l2::BindingOp::VueHtml(_)
                    | l2::BindingOp::VueText(_)
                    | l2::BindingOp::VueDirective(_)
                    | l2::BindingOp::VueOnce(_)
                    | l2::BindingOp::VueMemo(_)
                    | l2::BindingOp::VueCloak(_) => {}
                    l2::BindingOp::SlotContent(_) => {}
                    l2::BindingOp::SlotsObject(object) => admit_value(Some(&object.value))?,
                    l2::BindingOp::VueSlotScope(_) => {
                        return Err(LegacyReason::Operation.into());
                    }
                    l2::BindingOp::VueSync(_) | l2::BindingOp::VueCssBind(_) => {
                        return Err(LegacyReason::Binding.into());
                    }
                }
            }
            _ => {
                return Err(AdmissionFailure::Invalid(
                    "string plan attached segment does not belong to its component",
                ));
            }
        }
    }
    Ok(())
}

impl<'r, 'a> Emitter<'_, 'r, 'a, '_, '_, '_> {
    pub(super) fn component(
        &mut self,
        open: SsrStringSegment<'r, 'a>,
        component: &'r l2::ComponentOp<'a>,
        inherit: bool,
        css_vars: bool,
    ) -> Result<()> {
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
        admit_slots(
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
        admit(component, attached, open.fact)?;
        let no_inherit = Flags {
            as_fragment: false,
            disable_nested_fragments: false,
            disable_comments: false,
            inherit_attrs: false,
            css_vars: false,
        };
        match &component.callee {
            l2::ComponentCallee::Asset(_) => {
                let name =
                    name.ok_or(AdmissionFailure::Invalid("component asset lost its name"))?;
                match name {
                    "Suspense" | "suspense" => self.suspense(Flags {
                        css_vars,
                        ..no_inherit
                    })?,
                    "TransitionGroup" | "transition-group" => {
                        super::transition_group::admit_directives(attached, open.fact, name)?;
                        self.transition_group(attached, name, inherit, css_vars)?;
                    }
                    "Teleport" | "teleport" => self.teleport(attached, no_inherit)?,
                    "Transition" | "transition" => self.transition(attached, inherit)?,
                    _ if is_transparent_builtin(name) => self.children(Flags {
                        inherit_attrs: inherit,
                        ..no_inherit
                    })?,
                    _ => self.render_component(name, component, attached, inherit, css_vars)?,
                }
            }
            l2::ComponentCallee::DirectValue(_, _)
            | l2::ComponentCallee::FrameworkSelection(_)
            | l2::ComponentCallee::ResolvedAssetSlots(_)
            | l2::ComponentCallee::ResolvedAssetArray(_)
            | l2::ComponentCallee::RuntimeValue(_, _) => {
                self.dynamic_component(component, attached, inherit, css_vars)?
            }
        }
        self.close(Kind::CloseComponent, |source| {
            matches!(source, Source::Component(closed) if core::ptr::eq(*closed, component))
        })
    }

    /// `_push(_ssrRenderComponent(callee, props, slots, _parent))`.
    fn render_component(
        &mut self,
        name: &str,
        component: &'r l2::ComponentOp<'a>,
        attached: &Attached<'_, '_>,
        inherit: bool,
        css_vars: bool,
    ) -> Result<()> {
        let content = self.pos;
        let slots = if component.children.ops.is_empty() {
            None
        } else {
            Some(self.component_slots(component, content)?)
        };
        let binding = self.ctx.resolve_component_binding_expr(name);
        let props = self.component_props_with_css_vars(attached, css_vars && !inherit)?;
        // The runtime captures scope on the VNode, outside forwarded $attrs.
        let props = self.with_fallthrough_attrs(props, inherit);
        self.ctx.flush_push();
        self.ctx.use_ssr_helper(RuntimeHelper::SsrRenderComponent);
        // The resolved name maps to the authored tag, as the AST walker's does.
        let callee = match binding {
            Some(binding) => {
                let mut read = EmitDocument::from(binding);
                // A composed map anchors a setup binding read at the tag.
                if self.ctx.out.is_recording() {
                    anchor_binding_read(&mut read, component.span.start + 1);
                }
                read
            }
            None => self
                .ctx
                .component_callee(name, Some(component.span.start + 1)),
        };
        self.ctx.push_indent();
        self.ctx.push("_push(_ssrRenderComponent(");
        self.ctx.push_spanned(&callee);
        self.ctx.push(", ");
        self.ctx.push(&props);
        self.ctx.push(", ");
        match &slots {
            Some(slots) => self.emit_slots_object(slots)?,
            None => {
                let forwarded = self.forwarded_slots(component)?;
                self.ctx.push(forwarded.as_deref().unwrap_or("null"));
            }
        }
        self.ctx.push(", _parent");
        if self.ctx.with_slot_scope_id {
            self.ctx.push(", _scopeId");
        }
        self.ctx.push("))\n");
        self.pos = self.region_end(content)?;
        Ok(())
    }

    /// `<component :is>`: `_ssrRenderVNode(_push, _createVNode(
    /// _resolveDynamicComponent(is), props, vnodeSlots), _parent)`. The
    /// legacy lane registers `ssrRenderComponent` before it branches.
    fn dynamic_component(
        &mut self,
        component: &'r l2::ComponentOp<'a>,
        attached: &Attached<'_, '_>,
        inherit: bool,
        css_vars: bool,
    ) -> Result<()> {
        let callee = self.value_callee(component, attached)?;
        let props = self.component_props_with_css_vars(
            &without_callee(component, attached)?,
            css_vars && !inherit,
        )?;
        // createVNode captures the rendering component's scope ID itself.
        let props = self.with_fallthrough_attrs(props, inherit);
        let slots = if component.children.ops.is_empty()
            && !component
                .bindings
                .iter()
                .any(|binding| matches!(binding, l2::BindingOp::SlotsObject(_)))
        {
            "null".to_compact_string()
        } else {
            self.vnode_slots(component)?
        };
        self.ctx.flush_push();
        self.ctx.use_ssr_helper(RuntimeHelper::SsrRenderComponent);
        self.ctx.use_ssr_helper(RuntimeHelper::SsrRenderVNode);
        self.ctx.use_core_helper(RuntimeHelper::CreateVNode);
        self.ctx.push_indent();
        self.ctx.push("_ssrRenderVNode(_push, _createVNode(");
        self.ctx.push(&callee);
        self.ctx.push(", ");
        self.ctx.push(&props);
        self.ctx.push(", ");
        self.ctx.push(&slots);
        self.ctx.push("), _parent");
        if self.ctx.with_slot_scope_id {
            self.ctx.push(", _scopeId");
        }
        self.ctx.push(")\n");
        Ok(())
    }

    fn with_fallthrough_attrs(&mut self, props: String, inherit: bool) -> String {
        if !inherit {
            return props;
        }
        if props == "null" || props == "_attrs" {
            return "_attrs".to_compact_string();
        }
        self.ctx.use_core_helper(RuntimeHelper::MergeProps);
        cstr!("_mergeProps({props}, _attrs)")
    }

    /// `_ssrRenderTeleport(_push, (_push) => { ... }, to, disabled, _parent)`.
    fn teleport(&mut self, attached: &Attached<'_, '_>, flags: Flags) -> Result<()> {
        let target = self.static_or_bound(attached, "to")?;
        let disabled = self.static_or_bound(attached, "disabled")?;
        self.ctx.flush_push();
        self.ctx.use_ssr_helper(RuntimeHelper::SsrRenderTeleport);
        self.ctx.push_indent();
        self.ctx.push("_ssrRenderTeleport(_push, (_push) => {\n");
        self.ctx.indent_level += 1;
        self.children(flags)?;
        self.ctx.flush_push();
        self.ctx.indent_level -= 1;
        self.ctx.push_indent();
        self.ctx.push("}, ");
        self.ctx.push(target.as_deref().unwrap_or("undefined"));
        self.ctx.push(", ");
        self.ctx.push(disabled.as_deref().unwrap_or("false"));
        self.ctx.push(", _parent)\n");
        Ok(())
    }

    /// Vue's `ssrProcessTransition`: the client's `BaseTransition` renders its
    /// first non-comment child, so the server drops direct comments
    /// (vuejs/core#5351) and nested fragments, and an `appear` transition
    /// hydrates from a `<template>`.
    fn transition(&mut self, attached: &Attached<'_, '_>, inherit: bool) -> Result<()> {
        let appear = attached.iter().any(|segment| match segment.source {
            Source::Attribute(attr) => attr.name == "appear",
            Source::Binding(l2::BindingOp::Bind(bind)) => {
                matches!(bind.name, Some(DynamicName::Static("appear")))
            }
            _ => false,
        });
        if appear {
            self.ctx.push_string_part_static("<template>");
        }
        self.children_keeping_comments(
            Flags {
                as_fragment: false,
                disable_nested_fragments: true,
                disable_comments: false,
                inherit_attrs: inherit,
                css_vars: false,
            },
            false,
        )?;
        if appear {
            self.ctx.push_string_part_static("</template>");
        }
        Ok(())
    }

    /// The first static attribute or static-name bind called `name`.
    fn static_or_bound(&self, attached: &Attached<'_, '_>, name: &str) -> Result<Option<String>> {
        for segment in attached {
            match segment.source {
                Source::Attribute(attr) if attr.name == name => {
                    return Ok(Some(match attr.value {
                        Some(value) => quoted_js_string(&decode_template_entities(value)),
                        None => "true".to_compact_string(),
                    }));
                }
                Source::Binding(l2::BindingOp::Bind(bind)) if matches!(bind.name, Some(DynamicName::Static(bound)) if bound == name) =>
                {
                    let value = bind.value.as_ref().ok_or(LegacyReason::Binding)?;
                    return self.expr(value, TransformContent::Decoded).map(Some);
                }
                _ => {}
            }
        }
        Ok(None)
    }
}
