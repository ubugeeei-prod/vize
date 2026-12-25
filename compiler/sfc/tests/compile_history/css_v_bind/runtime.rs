//! Complete typed CSS-variable facts from the generated public module.

use oxc_ast::ast::{
    Argument, ExportDefaultDeclarationKind, Expression, ObjectExpression, ObjectPropertyKind,
    Statement,
};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType};
use vize_shared_lib::{Allocator, String};

#[derive(Debug, PartialEq, Eq)]
pub(super) struct CssFacts {
    pub backend: &'static str,
    pub hook: String,
    pub setup: Vec<(String, String)>,
    pub ssr: Option<Vec<(String, String)>>,
}

fn inner<'a>(mut value: &'a Expression<'a>) -> &'a Expression<'a> {
    while let Expression::ParenthesizedExpression(parenthesized) = value {
        value = &parenthesized.expression;
    }
    value
}

fn properties(code: &str, object: &ObjectExpression<'_>) -> Option<Vec<(String, String)>> {
    object
        .properties
        .iter()
        .map(|property| {
            let ObjectPropertyKind::ObjectProperty(property) = property else {
                return None;
            };
            if property.computed || property.method || property.shorthand {
                return None;
            }
            let span = inner(&property.value).span();
            Some((
                String::from(property.key.static_name()?.as_ref()),
                String::from(code.get(span.start as usize..span.end as usize)?),
            ))
        })
        .collect()
}

pub(super) fn observe_css(code: &str) -> Option<CssFacts> {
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
    let mut setup = None;
    let mut renderer = None;
    for property in &component.properties {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            return None;
        };
        match property.key.static_name().as_deref()? {
            "setup" => {
                if setup.is_some() {
                    return None;
                }
                let Expression::FunctionExpression(function) = &property.value else {
                    return None;
                };
                setup = function.body.as_ref();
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
            _ => {}
        }
    }
    let setup = setup?;
    let setup_arrow = match setup.statements.last()? {
        Statement::ReturnStatement(returned) => matches!(
            &returned.argument,
            Some(Expression::ArrowFunctionExpression(_))
        ),
        _ => false,
    };
    let renderer = renderer
        .as_ref()
        .map(|(name, value)| (name.as_str(), value.as_str()));
    let backend = match (vapor, renderer, setup_arrow) {
        (false, None, true) => "dom",
        (false, Some(("ssrRender", "ssrRender")), _) => "ssr",
        (true, Some(("render", "__vaporRender")), _) => "vapor",
        _ => return None,
    };
    let mut hooks = setup.statements.iter().filter_map(|statement| {
        let Statement::ExpressionStatement(statement) = statement else {
            return None;
        };
        let Expression::CallExpression(call) = &statement.expression else {
            return None;
        };
        let Expression::Identifier(callee) = &call.callee else {
            return None;
        };
        match callee.name.as_str() {
            "_useCssVars" | "_useVaporCssVars" => Some((callee, call)),
            _ => None,
        }
    });
    let (callee, call) = hooks.next()?;
    if hooks.next().is_some() || call.arguments.len() != 1 {
        return None;
    }
    let Argument::ArrowFunctionExpression(arrow) = call.arguments.first()? else {
        return None;
    };
    if !arrow.expression || arrow.body.statements.len() != 1 {
        return None;
    }
    let Statement::ExpressionStatement(expression) = arrow.body.statements.first()? else {
        return None;
    };
    let Expression::ObjectExpression(object) = inner(&expression.expression) else {
        return None;
    };
    let setup = properties(code, object)?;
    let ssr = if backend == "ssr" {
        let mut functions = parsed.program.body.iter().filter_map(|statement| {
            let Statement::FunctionDeclaration(function) = statement else {
                return None;
            };
            (function.id.as_ref()?.name == "ssrRender").then_some(function)
        });
        let function = functions.next()?;
        if functions.next().is_some() {
            return None;
        }
        let mut variables = function
            .body
            .as_ref()?
            .statements
            .iter()
            .filter_map(|statement| {
                if let Statement::VariableDeclaration(declaration) = statement {
                    Some(declaration)
                } else {
                    None
                }
            })
            .flat_map(|declaration| &declaration.declarations)
            .filter(|declaration| {
                declaration
                    .id
                    .get_identifier_name()
                    .is_some_and(|name| name == "_cssVars")
            });
        let variable = variables.next()?;
        if variables.next().is_some() {
            return None;
        }
        let Expression::ObjectExpression(object) = inner(variable.init.as_ref()?) else {
            return None;
        };
        let [ObjectPropertyKind::ObjectProperty(style)] = object.properties.as_slice() else {
            return None;
        };
        if style.key.static_name().as_deref() != Some("style")
            || style.computed
            || style.method
            || style.shorthand
        {
            return None;
        }
        let Expression::ObjectExpression(style) = inner(&style.value) else {
            return None;
        };
        Some(properties(code, style)?)
    } else {
        None
    };
    Some(CssFacts {
        backend,
        hook: String::from(callee.name.as_str()),
        setup,
        ssr,
    })
}

#[test]
fn typed_css_facts_reject_decoys_and_unsupported_shapes() {
    for source in [
        "export default { setup() { const text = '_useCssVars(_ctx => ({color: color}))'; return (_ctx) => 0 } }",
        "export default { setup() { _useCssVars(_ctx => ({color: color})); _useCssVars(_ctx => ({color: color})); return (_ctx) => 0 } }",
        "export default { setup() { _useCssVars(_ctx => ({...vars})); return (_ctx) => 0 } }",
        "export default { setup() { _useCssVars(_ctx => ({[key]: color})); return (_ctx) => 0 } }",
        "export default { render: wrong, setup() { _useCssVars(_ctx => ({color: color})); return (_ctx) => 0 } }",
        "export default { setup() { _useCssVars(_ctx => { return {color: color} }); return (_ctx) => 0 } }",
        "export default { setup() { _useCssVars(_ctx => ({color: color})); return (_ctx) => 0 }",
    ] {
        assert_eq!(
            observe_css(source),
            None,
            "reject the entire unsupported module: {source}"
        );
    }
}

#[test]
fn typed_css_facts_keep_every_property_and_expression() {
    let source = "export default { setup() { _useCssVars(_ctx => ({color: theme.color, color: other, extra: height + 'px'})); return (_ctx) => 0 } }";
    assert_eq!(
        observe_css(source),
        Some(CssFacts {
            backend: "dom",
            hook: "_useCssVars".into(),
            setup: vec![
                ("color".into(), "theme.color".into()),
                ("color".into(), "other".into()),
                ("extra".into(), "height + 'px'".into())
            ],
            ssr: None,
        })
    );
    let source = "function ssrRender() { const _cssVars = { style: {':--color': $setup.color, ':--extra': $setup.height + 'px'} }; } export default { ssrRender: ssrRender, setup() { _useCssVars(_ctx => ({color: color})); return {} } }";
    assert_eq!(
        observe_css(source),
        Some(CssFacts {
            backend: "ssr",
            hook: "_useCssVars".into(),
            setup: vec![("color".into(), "color".into())],
            ssr: Some(vec![
                (":--color".into(), "$setup.color".into()),
                (":--extra".into(), "$setup.height + 'px'".into())
            ]),
        })
    );
}
