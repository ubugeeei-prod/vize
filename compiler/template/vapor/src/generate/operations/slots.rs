mod props;

use crate::ir::SlotOutletIRNode;
use vize_carton::{String, cstr};

use super::super::{context::GenerateContext, generate_block, setup::escape_js_string_literal};
use super::insertion::emit_insertion_state;

/// Generate SlotOutlet
///
/// Emits the Vapor runtime's `createSlot(name, rawProps?, fallback?, flags?)` call,
/// matching `@vue/compiler-vapor`:
/// - a bare default outlet explicitly names the `default` slot;
/// - dynamic slot names are lazy: `() => (expr)`;
/// - dynamic prop values are getter thunks (`key: () => (expr)`) while static
///   literal values are emitted directly;
/// - `v-bind` spreads join a trailing `$: [...]` source list;
/// - a fallback block is passed as the third argument, with `null` filling the
///   props slot when the outlet has no props.
pub(super) fn generate_slot_outlet(ctx: &mut GenerateContext, slot: &SlotOutletIRNode<'_>) {
    ctx.use_helper("createSlot");
    emit_insertion_state(ctx, slot.parent, slot.anchor);
    let name = cstr!("n{}", slot.id);
    let slot_name = if slot.name.is_static {
        cstr!("\"{}\"", escape_js_string_literal(slot.name.content))
    } else {
        cstr!("() => ({})", ctx.resolve_expression_node(&slot.name))
    };

    for prop in &slot.props {
        if !prop.key.is_static && prop.key.is_handler_key {
            ctx.use_helper("toHandlerKey");
        }
        if prop.key.content == "$" && prop.key.is_handler_key {
            ctx.use_helper("toHandlers");
        }
        if let Some(modifiers) = prop.handler_modifiers {
            if !modifiers.non_keys.is_empty() {
                ctx.use_helper("withModifiers");
            }
            if !modifiers.keys.is_empty() {
                ctx.use_helper("withKeys");
            }
        }
    }
    if props::needs_merged_listeners(&slot.props) {
        ctx.use_helper("mergeProps");
    }
    let slot_props = build_slot_props(ctx, slot);
    let flags = if slot.flags == 0 {
        String::default()
    } else {
        let names = [(4, "FORWARDED"), (8, "SHARED_FALLBACK")]
            .into_iter()
            .filter_map(|(bit, name)| (slot.flags & bit != 0).then_some(name))
            .collect::<Vec<_>>()
            .join(", ");
        cstr!(", {} /* {names} */", slot.flags)
    };
    match (slot_props, slot.fallback.as_deref()) {
        (None, None) if slot.flags != 0 => {
            ctx.push_line_fmt(format_args!(
                "const {name} = _createSlot({slot_name}, null, null{flags})"
            ));
        }
        (Some(props), None) if slot.flags != 0 => {
            ctx.push_line_fmt(format_args!(
                "const {name} = _createSlot({slot_name}, {props}, null{flags})"
            ));
        }
        (None, None) => {
            ctx.push_line_fmt(format_args!("const {name} = _createSlot({slot_name})"));
        }
        (Some(props), None) => {
            ctx.push_line_fmt(format_args!(
                "const {name} = _createSlot({slot_name}, {props})"
            ));
        }
        (None, Some(fallback)) => {
            ctx.push_line_fmt(format_args!(
                "const {name} = _createSlot({slot_name}, null, () => {{"
            ));
            ctx.indent();
            generate_block(ctx, fallback, ctx.element_template_map);
            ctx.deindent();
            ctx.push_line_fmt(format_args!("}}{flags})"));
        }
        (Some(props), Some(fallback)) => {
            ctx.push_line_fmt(format_args!(
                "const {name} = _createSlot({slot_name}, {props}, () => {{"
            ));
            ctx.indent();
            generate_block(ctx, fallback, ctx.element_template_map);
            ctx.deindent();
            ctx.push_line_fmt(format_args!("}}{flags})"));
        }
    }
}

fn build_slot_props(ctx: &mut GenerateContext, slot: &SlotOutletIRNode<'_>) -> Option<String> {
    if slot.props.is_empty() {
        return None;
    }

    if props::needs_structured_props(&slot.props) {
        return Some(props::ordered_props(ctx, &slot.props));
    }

    let mut entries = Vec::new();
    if crate::if_protocol::indexed_if()
        && slot.props.iter().any(|prop| {
            crate::ir::is_on(prop.key.content)
                && prop.values.first().is_some_and(|first| !first.is_static)
        })
    {
        ctx.use_helper("listenerGetters");
        entries.push(String::from("[_listenerGetters]: true"));
    }
    let mut spreads = Vec::new();
    for prop in slot.props.iter() {
        let first = prop.values.first();
        if prop.key.content == "$" {
            let source = first.map_or_else(
                || String::from("undefined"),
                |first| cstr!("() => ({})", ctx.resolve_expression_node(first)),
            );
            spreads.push(source);
            continue;
        }

        // Static literal values are safe to emit directly; dynamic values stay
        // lazy so reading them cannot eagerly touch reactive state.
        let value = first.map_or_else(
            || String::from("undefined"),
            |first| {
                if first.is_static {
                    cstr!("\"{}\"", escape_js_string_literal(first.content))
                } else {
                    cstr!("() => ({})", ctx.resolve_expression_node(first))
                }
            },
        );

        if prop.key.is_static {
            entries.push(cstr!("{}: {value}", quote_key(prop.key.content)));
        } else {
            let key = ctx.resolve_expression_node(&prop.key);
            entries.push(cstr!("[{key}]: {value}"));
        }
    }

    if !spreads.is_empty() {
        entries.push(cstr!("$: [{}]", spreads.join(", ")));
    }

    Some(cstr!("{{ {} }}", entries.join(", ")))
}

/// Emit a static prop key bare when it is a valid identifier, quoted otherwise.
fn quote_key(key: &str) -> String {
    let mut chars = key.chars();
    let ident = chars
        .next()
        .is_some_and(|first| first.is_alphabetic() || first == '_' || first == '$')
        && chars.all(|ch| ch.is_alphanumeric() || ch == '_' || ch == '$');
    if ident {
        key.into()
    } else {
        cstr!("\"{}\"", escape_js_string_literal(key))
    }
}
