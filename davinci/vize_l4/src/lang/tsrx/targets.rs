//! Original region preparations joined to the existing TSRX host component form.
//!
//! L2 alone issues source ownership and L3 decides target eligibility. This
//! assembly copies existing host ranges; it never reparses or classifies syntax.

use alloc::{vec, vec::Vec};
use vize_l0::{Span, String, cstr};
use vize_l2::lang::tsrx::TsrxL2Templates;
use vize_l3::decision::{ssr::build_prepared_ssr, vapor::build_prepared_vapor};

use super::component::{self, Component, Form};
use super::names::Names;
use super::{Code, Diagnostic, EmitIssue, Failure, dom};
use crate::runtime::{HelperSet, Runtime, vocabulary};
use crate::write::NoLinks;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Backend {
    Ssr,
    Vapor,
}

struct RegionCode<'a> {
    names: Names<'a>,
    prelude: String,
    render: String,
    roots: usize,
}

pub(super) fn module<'a>(
    artifacts: TsrxL2Templates<'a>,
    target: Backend,
) -> Result<String, Failure> {
    let module = artifacts.module();
    let source = module.program().source_text;
    let components = component::collect(module, artifacts.regions())
        .map_err(|(issue, span)| failure(target, issue, span, "component admission"))?;
    if components.is_empty() {
        return Ok(String::from(source));
    }
    let runtime = match target {
        Backend::Ssr => Runtime::VueServerRenderer,
        Backend::Vapor => Runtime::VueVapor,
    };
    let mut helpers = HelperSet::default();
    let mut regions = Vec::with_capacity(components.len());
    for (component, original) in components.iter().zip(artifacts.original_regions()) {
        let span = original.span();
        if component.region.span != span {
            return Err(failure(
                target,
                EmitIssue::OutsideComponent,
                span,
                "region owner",
            ));
        }
        if component.render().is_none() {
            return Err(failure(
                target,
                EmitIssue::NoRender,
                span,
                "component render",
            ));
        }
        let names = Names::of_component(module, component);
        let (prelude, render, roots) = match target {
            Backend::Ssr => {
                let prepared = build_prepared_ssr(original).map_err(|error| {
                    failure(
                        target,
                        EmitIssue::TargetPreparation,
                        span,
                        &cstr!("{error:?}"),
                    )
                })?;
                let render = crate::targets::ssr::emit_prepared::<NoLinks>(&prepared)
                    .map_err(|error| {
                        failure(
                            target,
                            EmitIssue::Ssr,
                            error.span,
                            &cstr!("{:?}", error.kind),
                        )
                    })?
                    .finish();
                helpers.extend(&render.helpers);
                (String::default(), render.text, 0)
            }
            Backend::Vapor => {
                let prepared = build_prepared_vapor(original).map_err(|error| {
                    failure(
                        target,
                        EmitIssue::TargetPreparation,
                        span,
                        &cstr!("{error:?}"),
                    )
                })?;
                let roots = prepared.vapor().map_or(0, |facts| facts.roots().len());
                // The pinned rc.9 component runtime retains fragment markers
                // on unmount for multiple roots; standalone render support is
                // a different product surface and cannot qualify this module.
                if roots > 1 {
                    return Err(failure(
                        target,
                        EmitIssue::VaporFragmentLifecycle,
                        span,
                        "multiple component roots",
                    ));
                }
                let (prelude, render) = crate::targets::vapor::emit_prepared::<NoLinks>(&prepared)
                    .map_err(|error| {
                        failure(
                            target,
                            EmitIssue::Vapor,
                            error.span,
                            &cstr!("{:?}", error.kind),
                        )
                    })?;
                let (prelude, render) = (prelude.finish(), render.finish());
                helpers.extend(&prelude.helpers);
                helpers.extend(&render.helpers);
                (prelude.text, render.text, roots)
            }
        };
        regions.push(RegionCode {
            names,
            prelude,
            render,
            roots,
        });
    }
    let used = Names::of_program(module.program());
    let generated = |name: &str| {
        [
            "__props",
            "_useAttrs",
            "_defineComponent",
            "_defineVaporComponent",
            "_withSsrRender",
            "_tsrxComponent",
        ]
        .contains(&name)
            || helpers.in_use_order().iter().any(|helper| {
                vocabulary(runtime)
                    .name(*helper)
                    .is_some_and(|helper| name.strip_prefix('_') == Some(helper))
            })
            || (target == Backend::Vapor
                && (name == "render"
                    || regions.iter().any(|region| {
                        (0..region.roots).any(|index| name == cstr!("t{index}").as_str())
                    })))
    };
    if used
        .iter()
        .copied()
        .chain(regions.iter().flat_map(|region| region.names.free()))
        .chain(
            module
                .binding_identifiers()
                .into_iter()
                .map(|(name, _)| name),
        )
        .any(generated)
    {
        return Err(failure(
            target,
            EmitIssue::GeneratedName,
            Span::new(0, 0),
            "generated binding",
        ));
    }
    let imports = crate::module::helper_imports::<NoLinks>(vocabulary(runtime), &helpers).map_err(
        |error| {
            failure(
                target,
                EmitIssue::TargetPreparation,
                Span::new(0, 0),
                &cstr!("{error:?}"),
            )
        },
    )?;
    let mut out = String::with_capacity(source.len() * 2);
    let mut cursor = dom::prologue_end(module.program());
    copy(&mut out, source, Span::new(0, cursor), target)?;
    if cursor > 0 && !out.ends_with('\n') {
        out.push('\n');
    }
    out.push_str(imports.as_str());
    out.push_str(match target {
        Backend::Ssr => "import { defineComponent as _defineComponent",
        Backend::Vapor => "import { defineVaporComponent as _defineVaporComponent",
    });
    if components
        .iter()
        .any(|component| component.props.rest().is_some())
    {
        out.push_str(", useAttrs as _useAttrs");
    }
    out.push_str(" } from \"vue\";\n");
    if target == Backend::Ssr {
        out.push_str("const _withSsrRender = (component, render) => { component.ssrRender = render; return component; };\n");
    }
    for (component, region) in components.iter().zip(&regions) {
        copy(
            &mut out,
            source,
            Span::new(cursor, component.span.start),
            target,
        )?;
        definition(&mut out, source, component, region, target)?;
        cursor = component.span.end;
    }
    copy(
        &mut out,
        source,
        Span::new(cursor, source.len() as u32),
        target,
    )?;
    Ok(out)
}

fn definition(
    out: &mut String,
    source: &str,
    component: &Component<'_>,
    region: &RegionCode<'_>,
    target: Backend,
) -> Result<(), Failure> {
    if component.form == Form::Declaration {
        out.push_str("const ");
        out.push_str(component.name);
        out.push_str(" = ");
    }
    match target {
        Backend::Ssr => out.push_str("/* @__PURE__ */ _withSsrRender("),
        Backend::Vapor => {
            out.push_str("/* @__PURE__ */ (() => {\n");
            out.push_str(&region.prelude);
            out.push_str(&region.render);
            out.push_str("\nconst _tsrxComponent = ");
        }
    }
    out.push_str(match target {
        Backend::Ssr => "_defineComponent(",
        Backend::Vapor => "_defineVaporComponent(",
    });
    copy(out, source, component.head, target)?;
    let params = component.params.span;
    match &component.props {
        super::props::Props::Destructured { param, .. } => {
            copy(out, source, Span::new(params.start, param.start), target)?;
            out.push_str("__props");
            copy(out, source, Span::new(param.end, params.end), target)?;
        }
        _ => copy(out, source, Span::new(params.start, params.end), target)?,
    }
    copy(out, source, component.tail, target)?;
    dom::body(
        out,
        source,
        component,
        &region.names,
        if target == Backend::Ssr {
            "() => null"
        } else {
            "render()"
        },
    );
    dom::options(out, &component.props);
    out.push(')');
    if target == Backend::Ssr {
        out.push_str(", ");
        out.push_str(&region.render);
        out.push(')');
    } else {
        out.push_str(";\n_tsrxComponent.__multiRoot = false;\nreturn _tsrxComponent;\n})()");
    }
    if component.form != Form::Initializer {
        out.push(';');
    }
    Ok(())
}

fn copy(out: &mut String, source: &str, span: Span, target: Backend) -> Result<(), Failure> {
    let text = source
        .get(span.start as usize..span.end as usize)
        .ok_or_else(|| {
            failure(
                target,
                EmitIssue::TargetPreparation,
                span,
                "host source range",
            )
        })?;
    out.push_str(text);
    Ok(())
}

fn failure(target: Backend, issue: EmitIssue, span: Span, reason: &str) -> Failure {
    Failure {
        diagnostics: vec![Diagnostic {
            code: Code::Emit(issue),
            message: cstr!("{target:?} TSRX emission refused: {reason}"),
            start: span.start,
            end: span.end,
        }],
    }
}
