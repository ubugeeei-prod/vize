use std::path::Path;

use oxc_ast::ast::{BindingPattern, CallExpression, Declaration, Expression, Statement};
use oxc_ast_visit::{Visit, walk::walk_call_expression};
use vize_carton::{FxHashMap, FxHashSet, cstr};
use vize_croquis::macros::PropDefinition;

use super::{
    RuntimePropResolveCache,
    imports::{
        RuntimeImport, RuntimePropVisitSet, collect_imports, collect_top_level_values, parse_ts,
        resolve_runtime_import_path,
    },
};

mod collect;
mod object;
mod shape;
#[cfg(test)]
mod tests;

use collect::{
    collect_props_from_argument, collect_props_from_default_declaration,
    collect_props_from_expression, collect_props_from_factory_body,
};

pub(super) fn resolve_inline_runtime_props(
    source: &str,
    path: &Path,
    visited: &mut RuntimePropVisitSet,
    cache: &RuntimePropResolveCache,
) -> Vec<PropDefinition> {
    parse_ts(source, path, |program| {
        let imports = collect_imports(program);
        let local_values = collect_top_level_values(program);
        let mut props = Vec::new();

        struct DefinePropsVisitor<'ctx, 'a> {
            source: &'ctx str,
            path: &'ctx Path,
            imports: &'ctx FxHashMap<&'a str, RuntimeImport>,
            local_values: &'ctx FxHashMap<&'a str, &'a Expression<'a>>,
            visited: &'ctx mut RuntimePropVisitSet,
            cache: &'ctx RuntimePropResolveCache,
            props: &'ctx mut Vec<PropDefinition>,
        }

        impl<'a> Visit<'a> for DefinePropsVisitor<'_, 'a> {
            fn visit_call_expression(&mut self, call: &CallExpression<'a>) {
                if super::syntax::call_expression_name(call) == Some("defineProps") {
                    if let Some(argument) = call.arguments.first() {
                        // Inline expressions have no binding for a type query.
                        // Named spreads choose their own root in object.rs.
                        collect_props_from_argument(
                            argument,
                            self.source,
                            self.path,
                            "",
                            true,
                            self.imports,
                            self.local_values,
                            self.visited,
                            self.cache,
                            self.props,
                        );
                    }
                    return;
                }
                walk_call_expression(self, call);
            }
        }

        DefinePropsVisitor {
            source,
            path,
            imports: &imports,
            local_values: &local_values,
            visited,
            cache,
            props: &mut props,
        }
        .visit_program(program);
        dedupe_props(props)
    })
    .unwrap_or_default()
}

pub(super) fn resolve_imported_runtime_props(
    importer: &Path,
    specifier: &str,
    imported: &str,
    root_runtime_binding: &str,
    visited: &mut RuntimePropVisitSet,
    cache: &RuntimePropResolveCache,
) -> Vec<PropDefinition> {
    let Some(path) = resolve_runtime_import_path(importer, specifier, cache) else {
        return Vec::new();
    };
    let key_path = path.canonicalize().unwrap_or_else(|_| path.clone());
    let cache_key = cstr!("{}::{}", key_path.to_string_lossy(), imported);
    if !visited.insert(cache_key.clone()) {
        return Vec::new();
    }
    if let Some(props) = cache.props(&cache_key, root_runtime_binding) {
        return props;
    }
    let Some(source) = std::fs::read_to_string(&path).ok() else {
        return Vec::new();
    };

    let props = extract_exported_runtime_props(
        &path,
        &source,
        imported,
        root_runtime_binding,
        visited,
        cache,
    );
    cache.insert_props(cache_key, props.clone());
    props
}

fn extract_exported_runtime_props(
    path: &Path,
    source: &str,
    exported_name: &str,
    root_runtime_binding: &str,
    visited: &mut RuntimePropVisitSet,
    cache: &RuntimePropResolveCache,
) -> Vec<PropDefinition> {
    parse_ts(source, path, |program| {
        let imports = collect_imports(program);
        let local_values = collect_top_level_values(program);
        let mut props = Vec::new();
        for stmt in &program.body {
            match stmt {
                Statement::ExportDeclaration(export_decl) => {
                    // `export declare ...` and exported types are type-only.
                    if export_decl.declaration.declare() || export_decl.declaration.is_type() {
                        continue;
                    }
                    collect_exported_declaration_props(
                        &export_decl.declaration,
                        exported_name,
                        source,
                        path,
                        root_runtime_binding,
                        &imports,
                        &local_values,
                        visited,
                        cache,
                        &mut props,
                    );
                }
                Statement::ExportNamedDeclaration(export_decl) => {
                    if export_decl.export_kind.is_type() {
                        continue;
                    }
                    collect_exported_specifier_props(
                        &export_decl.specifiers,
                        None,
                        exported_name,
                        source,
                        path,
                        root_runtime_binding,
                        &imports,
                        &local_values,
                        visited,
                        cache,
                        &mut props,
                    );
                }
                Statement::ExportFromDeclaration(export_decl) => {
                    if export_decl.export_kind.is_type() {
                        continue;
                    }
                    collect_exported_specifier_props(
                        &export_decl.specifiers,
                        Some(&export_decl.source),
                        exported_name,
                        source,
                        path,
                        root_runtime_binding,
                        &imports,
                        &local_values,
                        visited,
                        cache,
                        &mut props,
                    );
                }
                Statement::ExportAllDeclaration(export_decl) => {
                    if export_decl.export_kind.is_type() || export_decl.exported.is_some() {
                        continue;
                    }
                    props.extend(resolve_imported_runtime_props(
                        path,
                        crate::string_literal::text(&export_decl.source),
                        exported_name,
                        root_runtime_binding,
                        visited,
                        cache,
                    ));
                }
                Statement::ExportDefaultDeclaration(export_decl) if exported_name == "default" => {
                    collect_props_from_default_declaration(
                        &export_decl.declaration,
                        source,
                        path,
                        root_runtime_binding,
                        &imports,
                        &local_values,
                        visited,
                        cache,
                        &mut props,
                    );
                }
                _ => {}
            }
        }
        dedupe_props(props)
    })
    .unwrap_or_default()
}

#[expect(clippy::too_many_arguments, reason = "independent emitter inputs")]
fn collect_exported_specifier_props<'a>(
    specifiers: &'a [oxc_ast::ast::ExportSpecifier<'a>],
    reexport_source: Option<&'a oxc_ast::ast::StringLiteral<'a>>,
    exported_name: &str,
    source: &str,
    path: &Path,
    root_runtime_binding: &str,
    imports: &FxHashMap<&'a str, RuntimeImport>,
    local_values: &FxHashMap<&'a str, &'a oxc_ast::ast::Expression<'a>>,
    visited: &mut RuntimePropVisitSet,
    cache: &RuntimePropResolveCache,
    props: &mut Vec<PropDefinition>,
) {
    for specifier in specifiers {
        if specifier.export_kind.is_type() || specifier.exported.name().as_str() != exported_name {
            continue;
        }
        let local_name = specifier.local.name().as_str();
        if let Some(reexport_source) = reexport_source {
            props.extend(resolve_imported_runtime_props(
                path,
                crate::string_literal::text(reexport_source),
                local_name,
                root_runtime_binding,
                visited,
                cache,
            ));
            continue;
        }
        if let Some(expr) = local_values.get(local_name) {
            collect_props_from_expression(
                expr,
                source,
                path,
                root_runtime_binding,
                false,
                imports,
                local_values,
                visited,
                cache,
                props,
            );
            continue;
        }
        if let Some(import) = imports.get(local_name) {
            props.extend(resolve_imported_runtime_props(
                path,
                import.source.as_str(),
                import.imported.as_str(),
                root_runtime_binding,
                visited,
                cache,
            ));
        }
    }
}

#[expect(clippy::too_many_arguments, reason = "independent emitter inputs")]
fn collect_exported_declaration_props<'a>(
    declaration: &'a Declaration<'a>,
    exported_name: &str,
    source: &str,
    path: &Path,
    root_runtime_binding: &str,
    imports: &FxHashMap<&'a str, RuntimeImport>,
    local_values: &FxHashMap<&'a str, &'a oxc_ast::ast::Expression<'a>>,
    visited: &mut RuntimePropVisitSet,
    cache: &RuntimePropResolveCache,
    props: &mut Vec<PropDefinition>,
) {
    match declaration {
        Declaration::VariableDeclaration(variable) => {
            for declarator in &variable.declarations {
                let BindingPattern::BindingIdentifier(id) = &declarator.id else {
                    continue;
                };
                if id.name.as_str() != exported_name {
                    continue;
                }
                let Some(init) = declarator.init.as_ref() else {
                    continue;
                };
                collect_props_from_expression(
                    init,
                    source,
                    path,
                    root_runtime_binding,
                    false,
                    imports,
                    local_values,
                    visited,
                    cache,
                    props,
                );
            }
        }
        Declaration::FunctionDeclaration(function)
            if function
                .id
                .as_ref()
                .is_some_and(|id| id.name.as_str() == exported_name) =>
        {
            let Some(body) = function.body.as_ref() else {
                return;
            };
            collect_props_from_factory_body(
                body,
                source,
                path,
                root_runtime_binding,
                imports,
                local_values,
                visited,
                cache,
                props,
            );
        }
        _ => {}
    }
}

fn dedupe_props(props: Vec<PropDefinition>) -> Vec<PropDefinition> {
    let mut seen = FxHashSet::default();
    props
        .into_iter()
        .filter(|prop| seen.insert(prop.name.clone()))
        .collect()
}
