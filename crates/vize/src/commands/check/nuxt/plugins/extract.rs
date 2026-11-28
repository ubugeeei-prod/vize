//! AST extraction for Nuxt plugin provide/inject keys.

mod bindings;

use oxc_allocator::Allocator;
use oxc_ast::ast::{
    Argument, BindingPattern, ExportDefaultDeclarationKind, Expression, Function, ObjectExpression,
    Statement,
};
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_l0::String;

use crate::commands::js_text::literal_string;
use crate::commands::project_nuxt::unwrap_expression;

use self::bindings::{StaticPlugin, resolve_static_plugin_from_export};
use super::super::parsing::{collect_object_keys, extract_object_expression, find_object_property};

pub(in crate::commands::check::nuxt) fn extract_plugin_provide_keys_from_source(
    source: &str,
) -> Vec<String> {
    let allocator = Allocator::default();
    let source_type = SourceType::default()
        .with_module(true)
        .with_typescript(true);
    let ret = Parser::new(&allocator, source, source_type).parse();
    let mut keys = Vec::new();

    for statement in &ret.program.body {
        let Statement::ExportDefaultDeclaration(export) = statement else {
            continue;
        };
        collect_plugin_keys_from_default_export(&export.declaration, &ret.program.body, &mut keys);
    }

    keys
}

fn collect_plugin_keys_from_default_export(
    declaration: &ExportDefaultDeclarationKind<'_>,
    program_body: &[Statement<'_>],
    keys: &mut Vec<String>,
) {
    if let Some(Expression::CallExpression(call)) =
        declaration.as_expression().map(unwrap_expression)
    {
        let Expression::Identifier(callee) = &call.callee else {
            return;
        };
        if callee.name.as_str() != "defineNuxtPlugin" {
            return;
        }
        if let Some(first_arg) = call.arguments.first() {
            collect_plugin_keys_from_argument(first_arg, keys);
        }
        return;
    }

    match resolve_static_plugin_from_export(declaration, program_body) {
        Some(StaticPlugin::Arrow(arrow)) => collect_plugin_keys_from_arrow_function(arrow, keys),
        Some(StaticPlugin::Function(function)) => {
            collect_plugin_keys_from_function(function, keys);
        }
        None => {}
    }
}

fn collect_plugin_keys_from_argument(arg: &Argument<'_>, keys: &mut Vec<String>) {
    match arg {
        Argument::ObjectExpression(object) => collect_plugin_keys_from_object(object, keys),
        Argument::ArrowFunctionExpression(arrow) => {
            collect_plugin_keys_from_arrow_function(arrow, keys);
        }
        Argument::FunctionExpression(function) => {
            collect_plugin_keys_from_function(function, keys);
        }
        _ => {}
    }
}

fn collect_plugin_keys_from_arrow_function(
    arrow: &oxc_ast::ast::ArrowFunctionExpression<'_>,
    keys: &mut Vec<String>,
) {
    // An expression body is one expression statement and has no `return`.
    let Some(body) = arrow.get_function_body() else {
        if let (Some(inject_name), Some(expression)) = (
            nuxt2_inject_param_name(&arrow.params),
            arrow.get_expression(),
        ) {
            collect_plugin_key_from_nuxt2_inject_expression(expression, inject_name, keys);
        }
        return;
    };
    if let Some(inject_name) = nuxt2_inject_param_name(&arrow.params) {
        collect_plugin_keys_from_nuxt2_inject_calls(&body.statements, inject_name, keys);
    }
    collect_plugin_keys_from_function_body(&body.statements, keys);
}

fn collect_plugin_keys_from_function(function: &Function<'_>, keys: &mut Vec<String>) {
    let Some(body) = &function.body else {
        return;
    };
    if let Some(inject_name) = nuxt2_inject_param_name(&function.params) {
        collect_plugin_keys_from_nuxt2_inject_calls(&body.statements, inject_name, keys);
    }
    collect_plugin_keys_from_function_body(&body.statements, keys);
}

fn nuxt2_inject_param_name<'a>(params: &'a oxc_ast::ast::FormalParameters<'a>) -> Option<&'a str> {
    let param = params.items.get(1)?;
    binding_identifier_name(&param.pattern)
}

fn binding_identifier_name<'a>(pattern: &'a BindingPattern<'a>) -> Option<&'a str> {
    match pattern {
        BindingPattern::BindingIdentifier(identifier) => Some(identifier.name.as_str()),
        _ => None,
    }
}

fn collect_plugin_keys_from_nuxt2_inject_calls<'a>(
    statements: &'a oxc_allocator::Vec<'a, Statement<'a>>,
    inject_name: &str,
    keys: &mut Vec<String>,
) {
    for statement in statements {
        collect_plugin_keys_from_nuxt2_inject_statement(statement, inject_name, keys);
    }
}

fn collect_plugin_keys_from_nuxt2_inject_statement(
    statement: &Statement<'_>,
    inject_name: &str,
    keys: &mut Vec<String>,
) {
    match statement {
        Statement::ExpressionStatement(expr) => {
            collect_plugin_key_from_nuxt2_inject_expression(&expr.expression, inject_name, keys);
        }
        Statement::BlockStatement(block) => {
            collect_plugin_keys_from_nuxt2_inject_calls(&block.body, inject_name, keys);
        }
        Statement::IfStatement(if_stmt) => {
            collect_plugin_keys_from_nuxt2_inject_statement(&if_stmt.consequent, inject_name, keys);
            if let Some(alternate) = &if_stmt.alternate {
                collect_plugin_keys_from_nuxt2_inject_statement(alternate, inject_name, keys);
            }
        }
        Statement::DoWhileStatement(do_while) => {
            collect_plugin_keys_from_nuxt2_inject_statement(&do_while.body, inject_name, keys);
        }
        Statement::ForInStatement(for_in) => {
            collect_plugin_keys_from_nuxt2_inject_statement(&for_in.body, inject_name, keys);
        }
        Statement::ForOfStatement(for_of) => {
            collect_plugin_keys_from_nuxt2_inject_statement(&for_of.body, inject_name, keys);
        }
        Statement::ForStatement(for_stmt) => {
            collect_plugin_keys_from_nuxt2_inject_statement(&for_stmt.body, inject_name, keys);
        }
        Statement::LabeledStatement(labeled) => {
            collect_plugin_keys_from_nuxt2_inject_statement(&labeled.body, inject_name, keys);
        }
        Statement::SwitchStatement(switch_stmt) => {
            for case in &switch_stmt.cases {
                collect_plugin_keys_from_nuxt2_inject_calls(&case.consequent, inject_name, keys);
            }
        }
        Statement::TryStatement(try_stmt) => {
            collect_plugin_keys_from_nuxt2_inject_calls(&try_stmt.block.body, inject_name, keys);
            if let Some(handler) = &try_stmt.handler {
                collect_plugin_keys_from_nuxt2_inject_calls(&handler.body.body, inject_name, keys);
            }
            if let Some(finalizer) = &try_stmt.finalizer {
                collect_plugin_keys_from_nuxt2_inject_calls(&finalizer.body, inject_name, keys);
            }
        }
        Statement::WhileStatement(while_stmt) => {
            collect_plugin_keys_from_nuxt2_inject_statement(&while_stmt.body, inject_name, keys);
        }
        Statement::WithStatement(with_stmt) => {
            collect_plugin_keys_from_nuxt2_inject_statement(&with_stmt.body, inject_name, keys);
        }
        _ => {}
    }
}

fn collect_plugin_key_from_nuxt2_inject_expression(
    expression: &Expression<'_>,
    inject_name: &str,
    keys: &mut Vec<String>,
) {
    let Expression::CallExpression(call) = unwrap_expression(expression) else {
        return;
    };
    let Expression::Identifier(callee) = &call.callee else {
        return;
    };
    if callee.name.as_str() == inject_name
        && let Some(key) = call.arguments.first().and_then(inject_key_from_argument)
    {
        keys.push(key);
    }
}

fn inject_key_from_argument(argument: &Argument<'_>) -> Option<String> {
    match argument {
        Argument::StringLiteral(literal) => Some(literal_string(literal)),
        Argument::TemplateLiteral(template) => template.single_quasi().map(|value| {
            value
                .as_str()
                .map_or_else(|| vize_l0::js_string::legacy_lossy(value), String::from)
        }),
        _ => None,
    }
}

fn collect_plugin_keys_from_function_body<'a>(
    statements: &oxc_allocator::Vec<'a, Statement<'a>>,
    keys: &mut Vec<String>,
) {
    for statement in statements {
        let Statement::ReturnStatement(ret) = statement else {
            continue;
        };
        let Some(argument) = &ret.argument else {
            continue;
        };
        let Some(object) = extract_object_expression(argument) else {
            continue;
        };
        collect_plugin_keys_from_object(object, keys);
    }
}

fn collect_plugin_keys_from_object(object: &ObjectExpression<'_>, keys: &mut Vec<String>) {
    if let Some(provide_object) =
        find_object_property(object, "provide").and_then(extract_object_expression)
    {
        collect_object_keys(provide_object, keys);
    }

    if let Some(setup_expression) = find_object_property(object, "setup") {
        match unwrap_expression(setup_expression) {
            // An expression body has no `return`.
            Expression::ArrowFunctionExpression(arrow) => {
                if let Some(body) = arrow.get_function_body() {
                    collect_plugin_keys_from_function_body(&body.statements, keys);
                }
            }
            Expression::FunctionExpression(function) => {
                if let Some(body) = &function.body {
                    collect_plugin_keys_from_function_body(&body.statements, keys);
                }
            }
            _ => {}
        }
    }
}
