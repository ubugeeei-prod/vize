//! Static attrs plus static-name `ui.bind` / `ui.on` props / patch flags.

mod constness;
mod static_expr;
mod ts_view;

use crate::targets::dom::artifact::buf::DomLinks;
use vize_l2::op::{Attribute, BindingOp};

use super::EmitCx;
use super::EmitError;
use super::UnsupportedReason as Reason;
use super::buf::Buf;
use super::component::selector::PropFilter;
use super::on::admit_on;
pub(in crate::targets::dom::artifact) use constness::handler_is_constant;
pub(super) use constness::{bind_value_is_static_patchless, bind_value_text};
pub(super) use static_expr::bind_value_uses_legacy_patchless_runtime_expr;
pub(in crate::targets::dom::artifact) use ts_view::ts_view;

pub(super) use super::props_bind::{
    BindName, StaticBindKeyCasing, bind_name, emit_dynamic_bind_pair, has_prop_modifier,
    is_dynamic_bind_name, is_emitted_key_bind, js_value, static_bind_key,
};
pub(super) use super::props_object::{
    Piece, PropsObjectOptions, emit_props_object, pieces, pieces_filtered,
};
pub(super) use super::props_value::bind_value;

#[derive(Clone, Copy, Default)]
pub(super) struct BindPropsOptions<'a> {
    pub if_key: Option<&'a str>,
    pub selector: PropFilter<'a>,
    pub for_item: bool,
    pub is_plain_element: bool,
    pub force_multiline: bool,
}

pub(super) fn admit_element_bindings(
    _attributes: &[Attribute<'_>],
    bindings: &[BindingOp<'_>],
) -> Result<(), EmitError> {
    admit_bindings_inner(bindings, true, PropFilter::None)
}

pub(super) fn admit_component_bindings(
    bindings: &[BindingOp<'_>],
    selector: PropFilter<'_>,
) -> Result<(), EmitError> {
    admit_bindings_inner(bindings, true, selector)
}

fn admit_bindings_inner(
    bindings: &[BindingOp<'_>],
    allow_once: bool,
    selector: PropFilter<'_>,
) -> Result<(), EmitError> {
    let mut class = false;
    let mut style = false;
    for binding in bindings
        .iter()
        .filter(|binding| !selector.excludes_binding(binding))
    {
        match binding {
            BindingOp::Bind(bind) if bind.name.is_none() => {
                super::merge::admit_object(bind)?;
            }
            BindingOp::On(on) if on.name.is_none() => {
                super::merge::admit_object_on(on)?;
            }
            BindingOp::Bind(bind) => {
                bind_value(bind)?;
                if let BindName::Static(name) = bind_name(bind)? {
                    match name {
                        "class" if class => {
                            return Err(EmitError::unsupported_at(
                                Reason::DuplicateClassBinding,
                                bind.span,
                            ));
                        }
                        "class" => class = true,
                        "style" if style => {
                            return Err(EmitError::unsupported_at(
                                Reason::DuplicateStyleBinding,
                                bind.span,
                            ));
                        }
                        "style" => style = true,
                        _ => {}
                    }
                }
            }
            BindingOp::On(on) => admit_on(on)?,
            BindingOp::Model(model) => super::model::admit(model)?,
            BindingOp::SlotContent(_) | BindingOp::SlotsObject(_) => {}
            BindingOp::VueDirective(_) if super::slots::is_slots_spread(binding) => {}
            BindingOp::VueDirective(directive) => super::directive::admit(directive)?,
            BindingOp::VueShow(show) => super::directive::admit_show(show)?,
            BindingOp::VueHtml(html) => super::html::admit(html)?,
            BindingOp::VueText(text) => super::vtext::admit(text)?,
            BindingOp::VueCloak(_) => {}
            BindingOp::VueOnce(_) if allow_once => {}
            BindingOp::VueMemo(memo) => super::memo::admit(memo)?,
            _ => {
                return Err(EmitError::unsupported_binding(
                    Reason::UnsupportedBindingKind,
                    binding,
                ));
            }
        }
    }
    Ok(())
}

pub(super) fn emit_bind_props<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    attributes: &[Attribute<'_>],
    bindings: &[BindingOp<'_>],
    options: BindPropsOptions<'_>,
) -> Result<(), EmitError> {
    // Only components and native elements reach here; outlets emit their own.
    let previous = core::mem::replace(&mut cx.component_props, !options.is_plain_element);
    let result = emit_owned_bind_props(cx, attributes, bindings, options);
    cx.component_props = previous;
    result
}

fn emit_owned_bind_props<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    attributes: &[Attribute<'_>],
    bindings: &[BindingOp<'_>],
    options: BindPropsOptions<'_>,
) -> Result<(), EmitError> {
    let BindPropsOptions {
        if_key,
        selector,
        for_item,
        is_plain_element,
        force_multiline,
    } = options;
    if super::merge::has_object_spread(bindings) {
        return super::merge::emit_spread_props(
            cx,
            attributes,
            bindings,
            if_key,
            selector,
            for_item,
            is_plain_element,
        );
    }
    let pieces = pieces_filtered(attributes, bindings, selector)?;
    // The shipped branch emitter writes the keyed object directly.
    // Elements skip `createVNode`, so a JSX class is normalized here instead.
    let normalize = (!for_item && if_key.is_none() && has_dynamic_bind_name(bindings, if_key))
        || (is_plain_element && super::props_class::is_runtime_class(cx, &pieces));
    if normalize {
        cx.buf.use_normalize_props();
        cx.buf.push(Buf::normalize_props_alias());
        cx.buf.push("(");
    }
    emit_props_object(
        cx,
        &pieces,
        PropsObjectOptions {
            if_key,
            skip_normalize: false,
            empty_key_multiline: for_item
                && (super::directive::has_runtime(bindings)
                    || super::once::has(bindings)
                    || force_multiline),
            is_plain_element,
            for_item,
            force_multiline,
        },
    )?;
    if normalize {
        cx.buf.push(")");
    }
    Ok(())
}

fn has_dynamic_bind_name(bindings: &[BindingOp<'_>], if_key: Option<&str>) -> bool {
    bindings.iter().any(|binding| match binding {
        BindingOp::Bind(bind) => is_dynamic_bind_name(bind) && !is_emitted_key_bind(bind, if_key),
        BindingOp::Model(model) => super::model::has_dynamic_argument(model),
        _ => false,
    })
}
