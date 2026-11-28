//! Low-level parsing and AST/string helpers shared across the Nuxt detectors.

use std::path::Path;

use oxc_allocator::Allocator;
use oxc_ast::ast::{
    Expression, ModuleExportName, ObjectExpression, ObjectPropertyKind, PropertyKey, Statement,
};
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_l0::{String, ToCompactString};

use crate::commands::js_text::{export_name_text, literal_string, literal_text};
use crate::commands::project_nuxt::unwrap_expression;

use super::CHECK_CONFIG_NAMES;
use super::stubs::tracked_read_to_string;

pub(super) fn source_type_for_script_lang(lang: Option<&str>) -> SourceType {
    match lang {
        Some("tsx") => SourceType::tsx(),
        Some("jsx") => SourceType::jsx(),
        Some("js") => SourceType::default(),
        _ => SourceType::default().with_typescript(true),
    }
    .with_module(true)
}

pub(super) fn source_type_for_path(path: &Path) -> SourceType {
    let lang = match path.extension().and_then(|ext| ext.to_str()) {
        Some("mjs" | "cjs") => Some("js"),
        extension => extension,
    };
    source_type_for_script_lang(lang)
}

pub(super) fn is_ts_identifier(value: &str) -> bool {
    let mut chars = value.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    (first == '_' || first == '$' || first.is_ascii_alphabetic())
        && chars.all(|ch| ch == '_' || ch == '$' || ch.is_ascii_alphanumeric())
}

/// A lone-surrogate string name is spelled into `legacy`.
pub(super) fn module_export_name<'s>(
    name: &'s ModuleExportName<'_>,
    legacy: &'s mut String,
) -> Option<&'s str> {
    Some(export_name_text(name, legacy))
}

pub(super) fn normalize_component_binding_name(name: &str) -> Option<String> {
    let name = name.trim().trim_matches('"').trim_matches('\'');
    is_ts_identifier(name).then(|| name.to_compact_string())
}

pub(super) fn extract_object_expression<'a>(
    expression: &'a Expression<'a>,
) -> Option<&'a ObjectExpression<'a>> {
    match unwrap_expression(expression) {
        Expression::ObjectExpression(object) => Some(object),
        _ => None,
    }
}

/// A lone-surrogate string key is spelled into `legacy`.
pub(super) fn static_property_name<'s>(
    key: &'s PropertyKey<'_>,
    legacy: &'s mut String,
) -> Option<&'s str> {
    match key {
        PropertyKey::StaticIdentifier(identifier) => Some(identifier.name.as_str()),
        PropertyKey::StringLiteral(literal) | PropertyKey::StaticStringLiteral(literal) => {
            Some(literal_text(literal, legacy))
        }
        _ => None,
    }
}

pub(super) fn find_object_property<'a>(
    object: &'a ObjectExpression<'a>,
    name: &str,
) -> Option<&'a Expression<'a>> {
    object.properties.iter().find_map(|property| {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            return None;
        };
        if static_property_name(&property.key, &mut String::default()) == Some(name) {
            Some(&property.value)
        } else {
            None
        }
    })
}

/// Finds the config object behind the default export, looking through the
/// `defineNuxtConfig(...)` wrapper as well as parenthesized/`as`/`satisfies`
/// wrappers on either form.
pub(super) fn default_export_config_object<'a>(
    statements: &'a [Statement<'a>],
) -> Option<&'a ObjectExpression<'a>> {
    let export = statements.iter().find_map(|statement| match statement {
        Statement::ExportDefaultDeclaration(export) => Some(export),
        _ => None,
    })?;

    match unwrap_expression(export.declaration.as_expression()?) {
        Expression::ObjectExpression(object) => Some(object),
        Expression::CallExpression(call) if matches!(&call.callee, Expression::Identifier(callee) if callee.name == "defineNuxtConfig") => {
            extract_object_expression(call.arguments.first()?.as_expression()?)
        }
        _ => None,
    }
}

pub(super) fn nuxt_config_source(cwd: &Path) -> String {
    for file_name in CHECK_CONFIG_NAMES {
        let path = cwd.join(file_name);
        if let Ok(source) = tracked_read_to_string(path.as_path()) {
            return source.into();
        }
    }
    String::default()
}

pub(super) fn nuxt_config_static_string(cwd: &Path, key: &str) -> Option<String> {
    let source = nuxt_config_source(cwd);
    if source.is_empty() {
        return None;
    }

    let allocator = Allocator::default();
    let source_type = source_type_for_path(Path::new("nuxt.config.ts"));
    let ret = Parser::new(&allocator, source.as_str(), source_type).parse();
    if ret.fatal_error {
        return None;
    }

    let config_object = default_export_config_object(&ret.program.body)?;
    find_object_property(config_object, key).and_then(static_string_value)
}

pub(super) fn static_string_value(expression: &Expression<'_>) -> Option<String> {
    match unwrap_expression(expression) {
        Expression::StringLiteral(literal) => Some(literal_string(literal)),
        Expression::TemplateLiteral(template) => template.single_quasi().map(|value| {
            value
                .as_str()
                .map_or_else(|| vize_l0::js_string::legacy_lossy(value), String::from)
        }),
        _ => None,
    }
}

pub(super) fn collect_object_keys(object: &ObjectExpression<'_>, keys: &mut Vec<String>) {
    for property in &object.properties {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            continue;
        };
        let mut legacy = String::default();
        let Some(name) = static_property_name(&property.key, &mut legacy) else {
            continue;
        };
        keys.push(name.to_compact_string());
    }
}
