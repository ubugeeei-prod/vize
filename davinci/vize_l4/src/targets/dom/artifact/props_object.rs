mod bind_pair;
mod hoist_gap;
mod pieces;

use crate::targets::dom::artifact::buf::DomLinks;
use alloc::vec::Vec as StdVec;
pub(in crate::targets::dom::artifact) use hoist_gap::check as check_hoist_gap;
pub(in crate::targets::dom::artifact) use hoist_gap::shipped_constant;
use vize_l2::expr::{ExprRef, OpaqueReason};
use vize_l2::op::DynamicName;

use super::model_key::{ModelModifiersKey, ModelName, ModelUpdateKey};
use super::on;
use super::prefix::Site;
use super::{EmitCx, EmitError};
use bind_pair::{emit_bind_pair, emit_static_pair};
pub(super) use pieces::{Piece, pieces, pieces_with_model_names};

#[derive(Clone, Copy, Default)]
pub(super) struct PropsObjectOptions<'a> {
    pub if_key: Option<&'a str>,
    pub skip_normalize: bool,
    pub empty_key_multiline: bool,
    pub is_plain_element: bool,
    pub for_item: bool,
    pub force_multiline: bool,
}

pub(super) fn emit_props_object<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    pieces: &[Piece<'_>],
    options: PropsObjectOptions<'_>,
) -> Result<(), EmitError> {
    let PropsObjectOptions {
        if_key,
        skip_normalize,
        empty_key_multiline,
        is_plain_element,
        for_item,
        force_multiline,
    } = options;
    let skip_class = pieces_have_named(pieces, "class");
    let skip_style = pieces_have_named(pieces, "style");
    let skip_key = if_key.is_some() || cx.suppress_template_for_child_key;
    let keep_template_if_static_key = if_key.is_some() && cx.template_if_branch_root;
    let visible: StdVec<&Piece<'_>> = pieces
        .iter()
        .filter(|piece| {
            !skip_emitted_key(
                piece,
                skip_class,
                skip_style,
                skip_key,
                keep_template_if_static_key,
            )
        })
        .collect();
    let scope_id = cx.scope_id_here();
    if cx.suppress_template_for_child_key
        && is_plain_element
        && !skip_normalize
        && if_key.is_none()
        && scope_id.is_none()
        && visible.is_empty()
    {
        cx.buf.push("null");
        return Ok(());
    }
    if let Some(key) = if_key
        && visible.is_empty()
        && scope_id.is_none()
    {
        if empty_key_multiline {
            cx.buf.push("{");
            cx.buf.indent();
            cx.buf.newline();
            cx.buf.push("key: ");
            cx.push_noted(key);
            cx.buf.deindent();
            cx.buf.newline();
            cx.buf.push("}");
        } else {
            cx.buf.push("{ key: ");
            cx.push_noted(key);
            cx.buf.push(" }");
        }
        return Ok(());
    }
    let extra = usize::from(if_key.is_some()) + usize::from(scope_id.is_some());
    let compact_multiline =
        if_key.is_none() && scope_id.is_none() && pieces_are_dynamic_model_products(&visible);
    let v_for_merge_arg_multiline = skip_normalize && for_item && visible.len() + extra > 1;
    let multiline = !compact_multiline
        && (force_multiline
            || (if_key.is_some() && !visible.is_empty())
            || v_for_merge_arg_multiline
            || (!for_item && pieces_have_inline_on(cx, pieces, !is_plain_element))
            || (!for_item
                && (visible.len() + extra > 1
                    || pieces_have_named(pieces, "class")
                    || pieces_have_named(pieces, "style")
                    || pieces_have_vue_text(pieces))));
    if multiline {
        cx.buf.push("{");
        cx.buf.indent();
    } else {
        cx.buf.push("{ ");
    }
    let mut i = 0;
    if let Some(key) = if_key {
        if multiline {
            cx.buf.newline();
        }
        cx.buf.push("key: ");
        cx.push_noted(key);
        i = 1;
    }
    let mut emitted_merged = StdVec::new();
    // Most props objects are small. Building and sorting a key index costs
    // more than a short scan; reserve it for wide v-on objects.
    let event_keys = (visible.len() >= 16)
        .then(|| super::props_object_merge::EventKeys::of(&visible, is_plain_element));
    for (index, piece) in visible.iter().enumerate() {
        if let Some(key) = super::props_object_merge::event_key(piece, is_plain_element)
            && event_keys.as_ref().map_or_else(
                || super::props_object_merge::count(&visible, key.as_str(), is_plain_element) > 1,
                |keys| keys.is_shared(&visible, index, key.as_str(), is_plain_element),
            )
        {
            if emitted_merged.contains(&key) {
                continue;
            }
            if i > 0 {
                cx.buf.push(",");
            }
            if multiline {
                cx.buf.newline();
            } else if i > 0 {
                cx.buf.push(" ");
            }
            super::props_object_merge::emit_handlers(cx, &visible, key.as_str(), is_plain_element)?;
            emitted_merged.push(key);
            i += 1;
            continue;
        }
        if i > 0 {
            cx.buf.push(",");
        }
        if multiline || (compact_multiline && i > 0) {
            cx.buf.newline();
        } else if i > 0 {
            cx.buf.push(" ");
        }
        match piece {
            // The compatibility codegen writes the static props of a keyed
            // branch or of a loop item without links.
            Piece::Attr(attr)
                if L::RECORDING && (if_key.is_some() || for_item || cx.buf.quiet_static()) =>
            {
                bind_pair::emit_unlinked_static_pair(cx, attr);
            }
            Piece::Attr(attr) => emit_static_pair(cx, attr),
            Piece::Bind(bind) => {
                emit_bind_pair(cx, pieces, bind, skip_normalize, is_plain_element)?
            }
            Piece::On(event) => on::emit_on_pair(cx, event, is_plain_element)?,
            Piece::VueHtml(html) => super::html::emit_pair(cx, html)?,
            Piece::VueText(text) => super::vtext::emit_pair(cx, text)?,
            Piece::ModelValue { name, model, .. } => {
                let source = super::model::value_source(
                    cx,
                    model,
                    if matches!(name, ModelName::Dynamic(_)) {
                        Site::Raw
                    } else {
                        Site::Expression
                    },
                )?;
                if L::RECORDING {
                    super::model_key::emit_value_linked(cx, *name, model, source.as_str())?;
                } else {
                    super::model_key::emit_value(cx, *name, source.as_str())?;
                }
            }
            Piece::ModelUpdate { key, model, .. } => {
                let source = super::model::js_source(model)?;
                super::model_key::emit_update(cx, key, model, source.as_str())?
            }
            Piece::ModelModifiers {
                name,
                modifiers,
                span,
            } => {
                if L::RECORDING {
                    super::model_key::emit_modifiers_linked(cx, name, modifiers, *span)?;
                } else {
                    super::model_key::emit_modifiers(cx, name, modifiers)?;
                }
            }
        }
        i += 1;
    }
    if let Some(sid) = scope_id {
        if i > 0 {
            cx.buf.push(",");
        }
        if multiline {
            cx.buf.newline();
        } else if i > 0 {
            cx.buf.push(" ");
        }
        cx.buf.push("\"");
        cx.buf.push(sid);
        cx.buf.push("\": \"\"");
    }
    if multiline {
        cx.buf.deindent();
        cx.buf.newline();
        cx.buf.push("}");
    } else {
        cx.buf.push(" }");
    }
    Ok(())
}

fn skip_emitted_key(
    piece: &Piece<'_>,
    skip_class: bool,
    skip_style: bool,
    skip_key: bool,
    keep_template_if_static_key: bool,
) -> bool {
    match piece {
        Piece::Attr(attr) => {
            (skip_class && attr.name == "class")
                || (skip_style && attr.name == "style" && attr.value.is_some())
                || (skip_key && attr.name == "key" && !keep_template_if_static_key)
        }
        Piece::Bind(bind) if skip_key && super::props_bind::is_key_bind_name(bind) => true,
        _ => false,
    }
}

pub(super) fn pieces_have_named(pieces: &[Piece<'_>], name: &str) -> bool {
    pieces.iter().any(|piece| match piece {
        Piece::Bind(bind) => matches!(bind.name, Some(DynamicName::Static(n)) if n == name),
        Piece::ModelValue {
            name: ModelName::Static(prop),
            ..
        } => *prop == name,
        Piece::ModelModifiers {
            name: ModelModifiersKey::Static(prop),
            ..
        } => prop.as_str() == name,
        Piece::VueHtml(_) => name == "innerHTML",
        Piece::VueText(_) => name == "textContent",
        _ => false,
    })
}

pub(super) fn pieces_have_static_attr(pieces: &[Piece<'_>], name: &str) -> bool {
    pieces
        .iter()
        .any(|piece| matches!(piece, Piece::Attr(attr) if attr.name == name))
}

/// The shipped scan reads the node's content — the padded attribute
/// value — so `@click=" go "` is an inline handler by its spaces alone.
fn pieces_have_inline_on<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    pieces: &[Piece<'_>],
    is_component: bool,
) -> bool {
    pieces.iter().any(|piece| match piece {
        // `has_inline_handler`'s first arm: a handler the lane will cache
        // spells a `_cache[n] || (…)` slot, which the shipped layout
        // always breaks onto its own line.
        Piece::On(event) => on::caches_handler(cx, event)
            || on::forces_inline_on(event)
            || matches!(event.expression(), Some(ExprRef::Js(js)) if is_inline_value(
                cx,
                &ExprRef::Js(js),
                super::prefix::node_content(cx.source, js.source, js.span).text.as_str(),
                is_component,
            ))
            || matches!(event.expression(), Some(ExprRef::Opaque(opaque)) if opaque.reason == OpaqueReason::MultiStatement),
        Piece::ModelUpdate { .. } => true,
        _ => false,
    })
}

/// Vue keeps an authored identifier a simple expression even when it reads
/// `_unref(fn)`; any other method reference passed uncached is compound.
fn is_inline_value<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    expr: &ExprRef<'_>,
    content: &str,
    is_component: bool,
) -> bool {
    // Uncached component references keep the authored expression's layout,
    // even when TypeScript erasure turns that expression into an identifier.
    if is_component && on::bypasses_component_cache(cx, expr) {
        return !super::prefix::is_simple_identifier(content);
    }
    // Codegen reads the same runtime spelling as handler emission. Preserve
    // authored padding when TypeScript did not change the expression.
    let erased = match expr {
        ExprRef::Js(js) => super::props::ts_view(js, cx.scope.is_ts()).map(|view| view.into_text()),
        _ => None,
    };
    let content = erased.as_deref().unwrap_or(content);
    on::is_inline_handler_source(content)
        // The transform wraps non-reference values in `$event => (...)`.
        // The shipped scan sees that wrapper, including for a tagged template
        // or a typed object whose erased spelling has no inline punctuation.
        || (cx.prefixing()
            && !super::prefix::is_simple_identifier(content)
            && !super::prefix::handler_text_is_callable(content))
}

pub(super) fn pieces_have_vue_text(pieces: &[Piece<'_>]) -> bool {
    pieces
        .iter()
        .any(|piece| matches!(piece, Piece::VueText(_)))
}

fn pieces_are_dynamic_model_products(pieces: &[&Piece<'_>]) -> bool {
    !pieces.is_empty()
        && pieces.iter().all(|piece| {
            matches!(
                piece,
                Piece::ModelValue {
                    name: ModelName::Dynamic(_),
                    ..
                } | Piece::ModelUpdate {
                    key: ModelUpdateKey::Dynamic(_),
                    ..
                } | Piece::ModelModifiers {
                    name: ModelModifiersKey::Dynamic(_),
                    ..
                }
            )
        })
}
