use crate::ir::{
    SetDynamicPropsIRNode, SetHtmlIRNode, SetPropIRNode, SetTextIRNode, is_on, listener_prop,
};
use vize_atelier_core::{Namespace, SimpleExpressionNode, codegen::document::EmitDocument};
use vize_carton::{String, cstr};

use super::super::{context::GenerateContext, setup::escape_js_string_literal};

/// Generate SetProp
pub(super) fn generate_set_prop(ctx: &mut GenerateContext, set_prop: &SetPropIRNode<'_>) {
    let line = set_prop_call(ctx, set_prop);
    ctx.push_line_spanned(&line);
}

/// The `_setProp(...)`-family call for a SetProp, with its anchors; shared by
/// statement and inline-effect emission.
pub(crate) fn set_prop_call(
    ctx: &mut GenerateContext,
    set_prop: &SetPropIRNode<'_>,
) -> EmitDocument {
    let element = cstr!("n{}", set_prop.element);
    let raw_key = set_prop.prop.key.content;
    let forced_attr = raw_key.strip_prefix('^');
    let key = &forced_attr.unwrap_or(raw_key);
    let is_svg = set_prop.namespace == Namespace::Svg;

    if *key == "class"
        && set_prop.namespace == Namespace::Html
        && forced_attr.is_none()
        && !set_prop.prop_modifier
        && !ctx.for_scopes.is_empty()
        && let [expression] = set_prop.prop.values.as_slice()
        && !expression.is_static
        && let Some(call) = super::super::class_name::call(ctx, set_prop.element, expression)
    {
        return call;
    }

    // Build value handling multiple values (static+dynamic merge)
    let value = if set_prop.prop.values.len() > 1 {
        let mut list = EmitDocument::plain("[");
        for (index, v) in set_prop.prop.values.iter().enumerate() {
            if index > 0 {
                list.push_str(", ");
            }
            list.push_spanned(&prop_value(ctx, v));
        }
        list.push_str("]");
        list
    } else if let Some(first) = set_prop.prop.values.first() {
        prop_value(ctx, first)
    } else {
        EmitDocument::plain("undefined")
    };
    // The key maps to the authored `v-bind` argument it copies. It is written
    // between quotes, so it is spelled as string contents.
    let key_loc = set_prop.prop.key.loc.span;
    let named = ctx.spanned_at(
        &escape_js_string_literal(key),
        (key_loc.start < key_loc.end).then_some(key_loc.start),
    );
    let call = |callee: &str, key: Option<&EmitDocument>, suffix: &str| {
        let mut line = EmitDocument::plain(callee);
        line.push_str("(");
        line.push_str(&element);
        if let Some(key) = key {
            line.push_str(", \"");
            line.push_spanned(key);
            line.push_str("\"");
        }
        line.push_str(", ");
        line.push_spanned(&value);
        line.push_str(suffix);
        line.push_str(")");
        line
    };

    let (helper, line) = if forced_attr.is_some() {
        ("setAttr", call("_setAttr", Some(&named), ""))
    } else if *key == "class" && is_svg {
        // `setClass` normalizes arrays/objects; its `isSVG` flag writes the
        // attribute instead of `className`, which SVG elements reject.
        ("setClass", call("_setClass", None, ", true"))
    } else if *key == "class" {
        ("setClass", call("_setClass", None, ""))
    } else if *key == "style" {
        ("setStyle", call("_setStyle", None, ""))
    } else if *key == "value"
        && matches!(set_prop.tag, "input" | "option")
        && !set_prop.prop_modifier
    {
        // Input values also retain their default attribute; options retain `_value`.
        ("setValue", call("_setValue", None, ""))
    } else if set_prop.prop_modifier {
        ("setDOMProp", call("_setDOMProp", Some(&named), ""))
    } else if is_on(key) && ctx.in_effect {
        // `:onClick` is a listener on any element (Vue's `isOn`); `setProp`
        // would stringify the handler into an `onClick` attribute.
        ("setListener", call("_setListener", Some(&named), ""))
    } else if is_on(key) {
        // Without an effect to own its cleanup, a once-bound listener
        // attaches like `@click`, as upstream emits `on`.
        let (event, options) = listener_prop(key);
        let mut suffix = String::default();
        for (set, name) in [
            (options.capture, "capture"),
            (options.once, "once"),
            (options.passive, "passive"),
        ] {
            if set {
                suffix.push_str(if suffix.is_empty() { ", { " } else { ", " });
                suffix.push_str(name);
                suffix.push_str(": true");
            }
        }
        if !suffix.is_empty() {
            suffix.push_str(" }");
        }
        (
            "on",
            call(
                "_on",
                Some(&EmitDocument::plain(&escape_js_string_literal(&event))),
                &suffix,
            ),
        )
    } else if is_svg {
        // SVG properties are always attributes (Vue's `getRuntimeHelper`).
        ("setAttr", call("_setAttr", Some(&named), ", true"))
    } else if should_set_as_attr(set_prop.tag, key) || key.contains('-') {
        // Attribute-only keys (`form`, `list` on `<input>`, …) have read-only
        // or differently typed DOM properties; `setProp` would try the
        // property and fail. Mirrors runtime-dom `shouldSetAsAttr`.
        ("setAttr", call("_setAttr", Some(&named), ""))
    } else {
        ("setProp", call("_setProp", Some(&named), ""))
    };
    ctx.use_helper(helper);
    line
}

/// Keys that Vue always sets as attributes, even though a DOM property of the
/// same name exists (runtime-dom `shouldSetAsAttr`).
fn should_set_as_attr(tag: &str, key: &str) -> bool {
    match key {
        "spellcheck" | "draggable" | "translate" | "autocorrect" | "form" => true,
        "list" => tag.eq_ignore_ascii_case("input"),
        "type" => tag.eq_ignore_ascii_case("textarea"),
        "width" | "height" => ["img", "video", "canvas", "source"]
            .iter()
            .any(|candidate| tag.eq_ignore_ascii_case(candidate)),
        _ => false,
    }
}

/// One bound value: a static literal, or an expression with its anchors.
fn prop_value(ctx: &GenerateContext, value: &SimpleExpressionNode<'_>) -> EmitDocument {
    if value.is_static {
        EmitDocument::plain(&cstr!("\"{}\"", escape_js_string_literal(value.content)))
    } else {
        ctx.spanned_expression_node(value)
    }
}

/// Generate SetDynamicProps
pub(super) fn generate_set_dynamic_props(
    ctx: &mut GenerateContext,
    set_props: &SetDynamicPropsIRNode<'_>,
) {
    let element = cstr!("n{}", set_props.element);

    if set_props.is_event {
        // v-on="handlers" → _setDynamicEvents
        ctx.use_helper("setDynamicEvents");
        for prop in set_props.props.iter() {
            let resolved = ctx.resolve_expression_node(prop);
            ctx.push_line_fmt(format_args!("_setDynamicEvents({}, {})", element, resolved));
        }
    } else {
        ctx.use_helper("setDynamicProps");
        // Written straight into the output: no per-prop strings to join.
        ctx.push_indent();
        ctx.push("_setDynamicProps(");
        ctx.push(&element);
        ctx.push(", [");
        for (index, prop) in set_props.props.iter().enumerate() {
            if index > 0 {
                ctx.push(", ");
            }
            if prop.is_static {
                ctx.push("\"");
                ctx.push(&escape_js_string_literal(prop.content));
                ctx.push("\"");
            } else {
                let resolved = ctx.resolve_expression_node(prop);
                ctx.push(&resolved);
            }
        }
        ctx.push("]");
        ctx.push(super::merged_props::svg_argument(set_props.namespace));
        ctx.push(")\n");
    }
}

/// Generate SetText
pub(super) fn generate_set_text(ctx: &mut GenerateContext, set_text: &SetTextIRNode<'_>) {
    let line = set_text_call(ctx, set_text);
    ctx.push_line_spanned(&line);
}

/// The `_setText(...)` call for a SetText, with its anchors; shared by
/// statement and inline-effect emission.
pub(crate) fn set_text_call(
    ctx: &mut GenerateContext,
    set_text: &SetTextIRNode<'_>,
) -> EmitDocument {
    let (helper, open) = if set_text.is_element {
        ("setElementText", "_setElementText(")
    } else {
        ("setText", "_setText(")
    };
    ctx.use_helper(helper);

    // Use text node reference if available, otherwise use element directly
    let text_ref = if !set_text.is_element
        && let Some(text_var) = ctx.text_nodes.get(&set_text.element)
    {
        text_var.clone()
    } else {
        cstr!("n{}", set_text.element)
    };

    let mut line = if set_text.values.len() > 1 {
        // A value is written as `_toDisplayString(_ctx.value) + ` at the longest
        // usual, so a joined call is assembled without growing its buffer.
        let values = (set_text.values.iter()).map(|value| value.content.len() + 28);
        let capacity = (values.sum::<usize>() + text_ref.len() + 24).next_power_of_two();
        let mut line = EmitDocument::with_capacity(capacity, true);
        line.push_str(open);
        line
    } else {
        EmitDocument::plain(open)
    };
    line.push_str(&text_ref);
    line.push_str(", ");
    for (index, v) in set_text.values.iter().enumerate() {
        if index > 0 {
            line.push_str(" + ");
        }
        if v.is_static {
            let span = v.loc.span;
            line.push_str("\"");
            let text = escape_js_string_literal(v.content);
            line.push_spanned(
                &ctx.spanned_at(&text, (span.start < span.end).then_some(span.start)),
            );
            line.push_str("\"");
        } else {
            ctx.use_helper("toDisplayString");
            line.push_str("_toDisplayString(");
            line.push_spanned(&ctx.spanned_expression_node(v));
            line.push_str(")");
        }
    }
    line.push_str(")");
    line
}

/// Generate SetHtml
pub(super) fn generate_set_html(ctx: &mut GenerateContext, set_html: &SetHtmlIRNode<'_>) {
    let call = set_html_call(ctx, set_html);
    ctx.push_line(&call);
}

/// `_setHtml(nX, value)`: the runtime maps `null` and `undefined` to an empty
/// string and skips a write of the HTML it already set, so an effect re-run
/// for another binding does not rebuild the element's children.
pub(crate) fn set_html_call(
    ctx: &mut GenerateContext,
    set_html: &SetHtmlIRNode<'_>,
) -> vize_carton::String {
    ctx.use_helper("setHtml");
    let value = if set_html.value.is_static {
        cstr!("\"{}\"", escape_js_string_literal(set_html.value.content))
    } else {
        ctx.resolve_expression_node(&set_html.value)
    };
    cstr!("_setHtml(n{}, {})", set_html.element, value)
}
