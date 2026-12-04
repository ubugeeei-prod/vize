//! Requested DOM component wrappers from prepared, authored span descriptions.
//!
//! The producer supplies declarations, prop access decisions and source ranges.
//! This writer performs no parsing, binding resolution or host-language walk.

use alloc::vec::Vec;
use vize_l0::Span;

use crate::write::{SpanLink, document::partial::Mapped};

pub(crate) const IMPORT_HEAD: &str = "import { defineComponent as _defineComponent";
pub(crate) const IMPORT_TAIL: &str = " } from \"vue\";\n";

pub(crate) fn module_capacity(source: &str, prologue_end: u32, host_only: bool) -> usize {
    let estimate = source.len() * 2;
    if !host_only {
        return estimate;
    }
    let newline = usize::from(
        prologue_end > 0
            && !source
                .get(..prologue_end as usize)
                .is_some_and(|prefix| prefix.ends_with('\n')),
    );
    source
        .len()
        .checked_add(IMPORT_HEAD.len())
        .and_then(|len| len.checked_add(IMPORT_TAIL.len()))
        .and_then(|len| len.checked_add(newline))
        .unwrap_or(estimate)
}

#[cold]
#[inline(never)]
pub(crate) fn render_function(
    code: &str,
    links: &[SpanLink],
    sections: super::artifact::DomEmitSections,
) -> Mapped {
    const HEAD: &str = "(_ctx, _cache) => {";
    const RETURN: &str = "\n  return ";
    const TAIL: &str = "\n}";
    let assets = sections.assets_start..sections.assets_end;
    let returned = sections.return_expr_start..sections.return_expr_end;
    let capacity = HEAD
        .len()
        .checked_add(code.get(assets.clone()).map_or(0, str::len))
        .and_then(|len| len.checked_add(RETURN.len()))
        .and_then(|len| len.checked_add(code.get(returned.clone()).map_or(0, str::len)))
        .and_then(|len| len.checked_add(TAIL.len()))
        .unwrap_or(HEAD.len());
    let mut render = Mapped::with_capacity(capacity);
    render.push_str(HEAD);
    render.section(code, links, assets);
    render.push_str(RETURN);
    render.section(code, links, returned);
    render.push_str(TAIL);
    render
}

pub(crate) struct LinkedComponent<'a> {
    pub name: &'a str,
    pub name_origin: Option<Span>,
    pub declare: bool,
    pub terminate: bool,
    pub head: Span,
    pub params: Span,
    pub props_parameter: Option<Span>,
    pub tail: Span,
    pub body: Span,
    pub rendered: Span,
    pub return_render: bool,
    pub rest: Option<(&'a str, Option<Span>)>,
    pub props: Vec<LinkedProp<'a>>,
    pub reads: Vec<LinkedRead<'a>>,
}

pub(crate) struct LinkedProp<'a> {
    pub key: &'a str,
    pub origin: Option<Span>,
    pub options: Option<LinkedPropOptions<'a>>,
}

pub(crate) struct LinkedPropOptions<'a> {
    pub required: bool,
    pub type_: Option<&'static str>,
    pub default: &'a str,
    pub factory: bool,
    pub skip_factory: bool,
}

pub(crate) struct LinkedRead<'a> {
    pub span: Span,
    pub name: &'a str,
    pub key: &'a str,
    pub shorthand: bool,
}

/// Optional link assembly must not change ordinary string append boundaries.
#[cold]
#[inline(never)]
pub(crate) fn write_component(
    out: &mut Mapped,
    source: &str,
    component: &LinkedComponent<'_>,
    render: &Mapped,
) {
    if component.declare {
        out.push_str("const ");
        out.named(component.name, component.name_origin, component.name);
        out.push_str(" = ");
    }
    out.push_str("/* @__PURE__ */ _defineComponent(");
    out.copy(source, component.head);
    let params = component.params;
    match component.props_parameter {
        Some(param) => {
            out.copy(source, Span::new(params.start, param.start));
            out.push_str("__props");
            out.copy(source, Span::new(param.end, params.end));
        }
        None => out.copy(source, params),
    }
    out.copy(source, component.tail);
    body(out, source, component, render);
    options(out, source, component);
    out.push(')');
    if component.terminate {
        out.push(';');
    }
}

fn options(out: &mut Mapped, source: &str, component: &LinkedComponent<'_>) {
    let declared = &component.props;
    let inherit = component.rest.is_none();
    if declared.is_empty() && inherit {
        return;
    }
    out.push_str(", { ");
    if !inherit {
        out.push_str("inheritAttrs: false");
        if !declared.is_empty() {
            out.push_str(", ");
        }
    }
    if !declared.is_empty() {
        let object = declared.iter().any(|prop| prop.options.is_some());
        out.push_str(if object { "props: { " } else { "props: [" });
        for (index, prop) in declared.iter().enumerate() {
            if index > 0 {
                out.push_str(", ");
            }
            out.quoted(prop.key, prop.origin);
            if object {
                out.push_str(": ");
                match &prop.options {
                    Some(options) => prop_options(out, source, options),
                    None => out.push_str("null"),
                }
            }
        }
        out.push_str(if object { " }" } else { "]" });
    }
    out.push_str(" }");
}

fn prop_options(out: &mut Mapped, source: &str, options: &LinkedPropOptions<'_>) {
    out.push_str("{ ");
    if options.required {
        out.push_str("required: true, ");
    }
    if let Some(type_) = options.type_ {
        out.push_str("type: ");
        out.push_str(type_);
        out.push_str(", ");
    }
    out.push_str("default: ");
    if options.factory {
        out.push_str("() => (");
        out.copy_slice(source, options.default);
        out.push(')');
    } else {
        out.copy_slice(source, options.default);
    }
    if options.skip_factory {
        out.push_str(", skipFactory: true");
    }
    out.push_str(" }");
}

fn body(out: &mut Mapped, source: &str, component: &LinkedComponent<'_>, render: &Mapped) {
    let mut cursor = component.body.start;
    if let Some((rest, origin)) = component.rest {
        // The producer-selected body starts at its opening brace.
        cursor += 1;
        out.push_str("{ const ");
        out.named(rest, origin, rest);
        out.push_str(" = _useAttrs();");
    }
    for read in &component.reads {
        out.copy(source, Span::new(cursor, read.span.start));
        if read.shorthand {
            out.named(read.name, Some(read.span), read.name);
            out.push_str(": ");
        }
        out.named("__props.", Some(read.span), read.name);
        out.named(read.key, Some(read.span), read.name);
        cursor = read.span.end;
    }
    out.copy(source, Span::new(cursor, component.rendered.start));
    if component.return_render {
        out.push_str("return ");
    }
    out.append(render);
    if component.return_render {
        out.push(';');
    }
    out.copy(
        source,
        Span::new(component.rendered.end, component.body.end),
    );
}
