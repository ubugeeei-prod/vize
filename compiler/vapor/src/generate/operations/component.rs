use crate::ir::{ComponentKind, CreateComponentIRNode, IRSlot, OperationNode, PropValueKind};
use vize_atelier_core::codegen::document::EmitDocument;
use vize_carton::{FxHashMap, String, ToCompactString, cstr};
use vize_shared_lib::general::quoted_name::{escaped_name_contents, name_needs_escape};

use super::{
    super::{context::GenerateContext, setup::escape_js_string_literal},
    component_props::generate_component_props,
    component_slots::generate_slot_fn,
    insertion::emit_insertion_state,
    structural_slots::{declare_slot_caches, generate_dynamic_slot},
};

pub(in crate::generate) fn component_resolution_var(tag: &str) -> String {
    let mut ident = String::with_capacity(tag.len() + 11);
    ident.push_str("_component_");
    for ch in tag.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' {
            ident.push(ch);
        } else {
            ident.push('_');
        }
    }
    ident
}

pub(in crate::generate) fn emit_component_resolution(
    ctx: &mut GenerateContext,
    component_var: &str,
    tag: &str,
) {
    if let Some(binding_expr) = ctx.resolve_component_binding_expr(tag) {
        ctx.push_line(&cstr!("const {} = {}", component_var, binding_expr));
        return;
    }

    let resolution_name = ctx.component_resolution_name(tag);
    ctx.use_helper("resolveComponent");
    // The resolved name maps to the first element authoring the tag, including
    // filename recursion; only the experimental Self spelling changes it.
    let source = (resolution_name == tag)
        .then(|| ctx.tag_start(tag))
        .flatten();
    let mut line = EmitDocument::plain(&cstr!("const {} = _resolveComponent(\"", component_var));
    let literal_name = escape_js_string_literal(&resolution_name);
    line.push_spanned(&ctx.spanned_at(&literal_name, source));
    line.push_str(if ctx.is_self_component_reference(tag) {
        "\", true)"
    } else {
        "\")"
    });
    ctx.push_line_spanned(&line);
}

/// Generate CreateComponent
pub(super) fn generate_create_component(
    ctx: &mut GenerateContext,
    component: &CreateComponentIRNode<'_>,
    element_template_map: &FxHashMap<usize, usize>,
) {
    let tag = &component.tag;
    let kind = component.kind;
    let resolve_slot_components =
        kind == ComponentKind::Suspense || kind == ComponentKind::KeepAlive;

    // Track if this component was already resolved by a parent (Suspense/KeepAlive)
    let was_already_resolved = ctx.is_component_resolved(tag);

    // For Suspense/KeepAlive, resolve inner components FIRST (before the outer component)
    if resolve_slot_components {
        for slot in component.slots.iter() {
            for op in slot.block.operation.iter() {
                if let OperationNode::CreateComponent(inner_comp) = op
                    && inner_comp.kind == ComponentKind::Regular
                    && static_component_value(ctx, inner_comp).is_none()
                    && !ctx.is_component_resolved(inner_comp.tag)
                {
                    emit_component_resolution(
                        ctx,
                        component_resolution_var(inner_comp.tag).as_str(),
                        inner_comp.tag,
                    );
                    ctx.mark_component_resolved(inner_comp.tag);
                }
            }
        }
    }

    // Determine component variable and creation function based on kind
    let (component_var, create_fn): (String, &str) = match kind {
        ComponentKind::PlainElement(_) => {
            ctx.use_helper("createPlainElement");
            (
                cstr!("\"{}\"", escape_js_string_literal(tag)),
                "createPlainElement",
            )
        }
        ComponentKind::Dynamic
            if component
                .is_expr
                .as_ref()
                .is_some_and(|is_exp| is_exp.is_static) =>
        {
            // A static `is` resolves once, as in `@vue/compiler-vapor`:
            // `createComponentWithFallback(resolveDynamicComponent("a"), ...)`.
            ctx.use_helper("resolveDynamicComponent");
            ctx.use_helper("createComponentWithFallback");
            let name = component
                .is_expr
                .as_ref()
                .map_or("", |is_exp| is_exp.content);
            (
                cstr!(
                    "_resolveDynamicComponent(\"{}\")",
                    escape_js_string_literal(name)
                ),
                "createComponentWithFallback",
            )
        }
        ComponentKind::Dynamic => {
            ctx.use_helper("createDynamicComponent");
            let is_arg = if let Some(ref is_exp) = component.is_expr {
                let resolved = ctx.resolve_expression_node(is_exp);
                cstr!("() => ({})", resolved)
            } else {
                "null".to_compact_string()
            };
            (is_arg, "createDynamicComponent")
        }
        ComponentKind::Teleport => {
            ctx.use_helper("VaporTeleport");
            ctx.use_helper("createComponent");
            ("_VaporTeleport".to_compact_string(), "createComponent")
        }
        ComponentKind::KeepAlive => {
            ctx.use_helper("VaporKeepAlive");
            ctx.use_helper("createComponent");
            ("_VaporKeepAlive".to_compact_string(), "createComponent")
        }
        ComponentKind::Suspense => {
            ctx.use_helper("Suspense");
            ctx.use_helper("createComponent");
            ("_Suspense".to_compact_string(), "createComponent")
        }
        ComponentKind::Transition | ComponentKind::TransitionGroup => {
            let helper = if kind == ComponentKind::Transition {
                "VaporTransition"
            } else {
                "VaporTransitionGroup"
            };
            ctx.use_helper(helper);
            ctx.use_helper("createComponent");
            (cstr!("_{helper}"), "createComponent")
        }
        ComponentKind::Regular => {
            ctx.use_helper("createComponentWithFallback");
            if let Some(value) = static_component_value(ctx, component) {
                (
                    ctx.resolve_expression_node(value),
                    "createComponentWithFallback",
                )
            } else {
                let comp_var = component_resolution_var(tag);
                if !ctx.is_component_resolved(tag) {
                    emit_component_resolution(ctx, comp_var.as_str(), tag);
                    ctx.mark_component_resolved(tag);
                }
                (comp_var, "createComponentWithFallback")
            }
        }
    };

    let props = generate_component_props(ctx, component);
    let has_slots = !component.slots.is_empty() || forwarded_slots_source(component).is_some();
    // Keep each computed slot's function stable when only its name getter
    // re-evaluates. A new function would remount content at an unchanged name.
    declare_slot_caches(ctx, component);

    emit_insertion_state(ctx, component.parent, component.anchor);

    // Check if this is a simple inner component (pre-resolved, no props, no slots)
    // In that case, emit simplified call: _createComponentWithFallback(_component_Foo)
    let is_pre_resolved = was_already_resolved;
    if is_pre_resolved
        && !has_slots
        && props.as_str() == "null"
        && creation_flags(ctx, component) == "false"
        && once_flag(component, create_fn).is_empty()
    {
        ctx.push_line(&cstr!(
            "const n{} = _{}({})",
            component.id,
            create_fn,
            component_var
        ));
    } else {
        generate_component_call(
            ctx,
            component,
            element_template_map,
            &component_var,
            create_fn,
            &props,
        );
    }

    // v-show after component creation
    if let Some(ref v_show) = component.v_show {
        ctx.use_helper("applyVShow");
        let resolved = ctx.resolve_expression_node(v_show);
        ctx.push_line(&cstr!(
            "_applyVShow(n{}, () => ({}))",
            component.id,
            resolved
        ));
    }
}

/// `const nX = _create…(component, props, slots, flags)` across its slot lines.
fn generate_component_call(
    ctx: &mut GenerateContext,
    component: &CreateComponentIRNode<'_>,
    element_template_map: &FxHashMap<usize, usize>,
    component_var: &str,
    create_fn: &str,
    props: &EmitDocument,
) {
    let kind = component.kind;
    let raw_slots = forwarded_slots_source(component);
    let has_authored_slots = !component.slots.is_empty();
    let has_slots = has_authored_slots || raw_slots.is_some();
    ctx.push_indent();
    ctx.push(&cstr!("const n{} = _{}(", component.id, create_fn));
    if let Some(value) = static_component_value(ctx, component) {
        ctx.push_spanned(&ctx.spanned_expression_node(value));
    } else {
        ctx.push(component_var);
    }
    ctx.push(", ");
    ctx.push_spanned(props);

    if !has_authored_slots && let Some(raw_slots) = raw_slots {
        let raw_slots = ctx.resolve_expression_node(raw_slots);
        ctx.push(&cstr!(
            ", {}, {}{})\n",
            raw_slots,
            creation_flags(ctx, component),
            once_flag(component, create_fn)
        ));
    } else if has_slots {
        ctx.push(", {\n");
        ctx.indent();

        let mut static_slots: std::vec::Vec<&IRSlot<'_>> = std::vec::Vec::new();
        let mut dynamic_slots: std::vec::Vec<&IRSlot<'_>> = std::vec::Vec::new();
        for slot in component.slots.iter() {
            if !slot.dynamic() {
                static_slots.push(slot);
            } else {
                dynamic_slots.push(slot);
            }
        }

        for (i, slot) in static_slots.iter().enumerate() {
            ctx.push_indent();
            let name_span = slot.name.loc.span;
            let name_source = (name_span.start < name_span.end).then_some(name_span.start);
            let mut name = EmitDocument::plain("\"");
            if name_needs_escape(slot.name.content) {
                let contents = escaped_name_contents(slot.name.content);
                name.push_spanned(&ctx.spanned_at(&contents, name_source));
            } else {
                name.push_spanned(&ctx.spanned_at(slot.name.content, name_source));
            }
            name.push_str("\":");
            ctx.push_spanned(&name);
            generate_slot_fn(ctx, slot, element_template_map, kind);
            if i < static_slots.len() - 1 || !dynamic_slots.is_empty() || raw_slots.is_some() {
                ctx.push(",");
            }
            ctx.push("\n");
        }

        if !dynamic_slots.is_empty() || raw_slots.is_some() {
            ctx.push_line("$: [");
            ctx.indent();
            for (i, slot) in dynamic_slots.iter().enumerate() {
                generate_dynamic_slot(ctx, slot, element_template_map, component.id, i);
                if i < dynamic_slots.len() - 1 || raw_slots.is_some() {
                    ctx.push(",");
                }
                ctx.push("\n");
            }
            if let Some(raw_slots) = raw_slots {
                let raw_slots = ctx.resolve_expression_node(raw_slots);
                ctx.push_line(&raw_slots);
            }
            ctx.deindent();
            ctx.push_line("]");
        }

        ctx.deindent();
        ctx.push_indent();
        ctx.push(&cstr!(
            "}}, {}{})\n",
            creation_flags(ctx, component),
            once_flag(component, create_fn)
        ));
    } else {
        ctx.push(&cstr!(
            ", null, {}{})\n",
            creation_flags(ctx, component),
            once_flag(component, create_fn)
        ));
    }
}

fn static_component_value<'a, 'node>(
    ctx: &GenerateContext<'_>,
    component: &'node CreateComponentIRNode<'a>,
) -> Option<&'node vize_atelier_core::SimpleExpressionNode<'a>> {
    (ctx.jsx_closure && component.kind == ComponentKind::Regular && !component.asset)
        .then_some(component.is_expr.as_deref())
        .flatten()
}

fn forwarded_slots_source<'a>(
    component: &'a CreateComponentIRNode<'a>,
) -> Option<&'a vize_atelier_core::SimpleExpressionNode<'a>> {
    component
        .props
        .iter()
        .rev()
        .find(|prop| prop.value_kind == PropValueKind::ForwardedSlots)
        .and_then(|prop| prop.values.first())
        .map(|value| value.as_ref())
}

/// The trailing `once` argument of a component created under `v-once`.
/// `createDynamicComponent` takes other arguments in that position.
fn once_flag(component: &CreateComponentIRNode<'_>, create_fn: &str) -> &'static str {
    if let ComponentKind::PlainElement(namespace) = component.kind {
        return match (namespace, component.once) {
            (vize_atelier_core::Namespace::Svg, false) => ", false, 1",
            (vize_atelier_core::Namespace::Svg, true) => ", true, 1",
            (vize_atelier_core::Namespace::MathMl, false) => ", false, 2",
            (vize_atelier_core::Namespace::MathMl, true) => ", true, 2",
            (_, false) => "",
            (_, true) => ", true",
        };
    }
    if component.once && matches!(create_fn, "createComponent" | "createComponentWithFallback") {
        ", true"
    } else {
        ""
    }
}

fn creation_flags(
    ctx: &GenerateContext<'_>,
    component: &CreateComponentIRNode<'_>,
) -> &'static str {
    if ctx.keep_alive_slot
        && component.parent.is_none()
        && ctx.root_components.contains(&component.id)
        && component.kind == ComponentKind::Dynamic
        && component
            .is_expr
            .as_ref()
            .is_none_or(|expression| !expression.is_static)
    {
        "4"
    } else if ctx.root_components.contains(&component.id) {
        "true"
    } else {
        // Nested in an element, a slot, a `v-for`, or among sibling roots: not the owner's single
        // root, so the owner's fallthrough attrs must not reach it.
        "false"
    }
}
