//! Independent typed facts from the generated public component module.

use oxc_ast::ast::{
    Argument, ExportDefaultDeclarationKind, Expression, ObjectPropertyKind, Statement,
};
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_shared_lib::{Allocator, String};

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Backend {
    Dom,
    Ssr,
    Vapor,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) struct RuntimeProp {
    pub name: String,
    pub constructor: String,
    pub required: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) struct RuntimeFacts {
    pub backend: Backend,
    pub props: Vec<RuntimeProp>,
}

pub(super) fn observe_runtime(code: &str) -> Option<RuntimeFacts> {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, code, SourceType::mjs()).parse();
    if !parsed.diagnostics.is_empty() {
        return None;
    }
    let mut exports = parsed.program.body.iter().filter_map(|statement| {
        if let Statement::ExportDefaultDeclaration(export) = statement {
            Some(export)
        } else {
            None
        }
    });
    let export = exports.next()?;
    if exports.next().is_some() {
        return None;
    }
    let (component, vapor) = match &export.declaration {
        ExportDefaultDeclarationKind::ObjectExpression(component) => (component, false),
        ExportDefaultDeclarationKind::CallExpression(call) => {
            let Expression::Identifier(callee) = &call.callee else {
                return None;
            };
            if callee.name != "_defineVaporComponent" || call.arguments.len() != 1 {
                return None;
            }
            let Argument::ObjectExpression(component) = call.arguments.first()? else {
                return None;
            };
            (component, true)
        }
        _ => return None,
    };
    let mut props = None;
    let mut renderer = None;
    let mut setup_arrow = false;
    for property in &component.properties {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            return None;
        };
        match property.key.static_name().as_deref()? {
            "props" => {
                if props.is_some() {
                    return None;
                }
                let Expression::ObjectExpression(object) = &property.value else {
                    return None;
                };
                props = Some(
                    object
                        .properties
                        .iter()
                        .map(runtime_prop)
                        .collect::<Option<Vec<_>>>()?,
                );
            }
            name @ ("render" | "ssrRender") => {
                if renderer.is_some() {
                    return None;
                }
                let Expression::Identifier(value) = &property.value else {
                    return None;
                };
                renderer = Some((String::from(name), String::from(value.name.as_str())));
            }
            "setup" => {
                if let Expression::FunctionExpression(function) = &property.value
                    && let Some(body) = &function.body
                    && let Some(Statement::ReturnStatement(returned)) = body.statements.last()
                {
                    setup_arrow = matches!(
                        &returned.argument,
                        Some(Expression::ArrowFunctionExpression(_))
                    );
                }
            }
            _ => {}
        }
    }
    let render_names = renderer
        .as_ref()
        .map(|(name, value)| (name.as_str(), value.as_str()));
    let backend = match (vapor, render_names, setup_arrow) {
        (false, None, true) => Backend::Dom,
        (false, Some(("ssrRender", "ssrRender")), _) => Backend::Ssr,
        (true, Some(("render", "__vaporRender")), _) => Backend::Vapor,
        _ => return None,
    };
    Some(RuntimeFacts {
        backend,
        props: props?,
    })
}

fn runtime_prop(property: &ObjectPropertyKind<'_>) -> Option<RuntimeProp> {
    let ObjectPropertyKind::ObjectProperty(property) = property else {
        return None;
    };
    let name = String::from(property.key.static_name()?.as_ref());
    let Expression::ObjectExpression(options) = &property.value else {
        return None;
    };
    let mut constructor = None;
    let mut required = None;
    for field in &options.properties {
        let ObjectPropertyKind::ObjectProperty(field) = field else {
            return None;
        };
        match (field.key.static_name().as_deref(), &field.value) {
            (Some("type"), Expression::Identifier(value)) if constructor.is_none() => {
                constructor = Some(String::from(value.name.as_str()));
            }
            (Some("required"), Expression::BooleanLiteral(value)) if required.is_none() => {
                required = Some(value.value);
            }
            _ => return None,
        }
    }
    Some(RuntimeProp {
        name,
        constructor: constructor?,
        required: required?,
    })
}
