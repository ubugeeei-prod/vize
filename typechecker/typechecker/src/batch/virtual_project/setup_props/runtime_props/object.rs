use std::path::Path;

use oxc_ast::ast::{Expression, ObjectExpression, ObjectPropertyKind};
use vize_carton::{FxHashMap, ToCompactString};
use vize_semantic::macros::PropDefinition;

use super::{collect::collect_props_from_expression, resolve_imported_runtime_props, shape};
use crate::batch::virtual_project::setup_props::{
    RuntimePropResolveCache,
    imports::{RuntimeImport, RuntimePropVisitSet},
    syntax::{
        runtime_object_property_name, runtime_prop_return_shape_member_type,
        runtime_prop_shape_member_type,
    },
};
use crate::virtual_ts::RESOLVED_RUNTIME_DEFAULT;

#[expect(clippy::too_many_arguments, reason = "independent emitter inputs")]
pub(super) fn collect_props_from_object<'a>(
    object: &'a ObjectExpression<'a>,
    source: &str,
    path: &Path,
    root_runtime_binding: &str,
    root_type_is_local: bool,
    imports: &FxHashMap<&'a str, RuntimeImport>,
    local_values: &FxHashMap<&'a str, &'a Expression<'a>>,
    visited: &mut RuntimePropVisitSet,
    cache: &RuntimePropResolveCache,
    props: &mut Vec<PropDefinition>,
) {
    for property in &object.properties {
        match property {
            ObjectPropertyKind::ObjectProperty(property) => {
                let Some(name) = runtime_object_property_name(&property.key) else {
                    continue;
                };
                let options =
                    shape::resolve_runtime_prop_options(&property.value, source, local_values);
                props.push(PropDefinition {
                    name: name.to_compact_string(),
                    prop_type: if options.plain_boolean && root_type_is_local {
                        Some("boolean".into())
                    } else {
                        runtime_prop_shape_member_type(root_runtime_binding, name)
                    },
                    required: options.required && !options.default_relaxes_required,
                    default_value: options.defaulted.then(|| RESOLVED_RUNTIME_DEFAULT.into()),
                });
            }
            ObjectPropertyKind::SpreadProperty(spread) => {
                let listed = props.len();
                collect_props_from_spread_expression(
                    &spread.argument,
                    source,
                    path,
                    root_runtime_binding,
                    root_type_is_local,
                    imports,
                    local_values,
                    visited,
                    cache,
                    props,
                );
                // A spread whose props this walk cannot list still names
                // props: only the checker's type of the object has them.
                if props.len() == listed {
                    visited.note_unlisted_spread();
                }
            }
        }
    }
}

#[expect(clippy::too_many_arguments, reason = "independent emitter inputs")]
fn collect_props_from_spread_expression<'a>(
    expr: &'a Expression<'a>,
    source: &str,
    path: &Path,
    root_runtime_binding: &str,
    root_type_is_local: bool,
    imports: &FxHashMap<&'a str, RuntimeImport>,
    local_values: &FxHashMap<&'a str, &'a Expression<'a>>,
    visited: &mut RuntimePropVisitSet,
    cache: &RuntimePropResolveCache,
    props: &mut Vec<PropDefinition>,
) {
    match expr {
        Expression::Identifier(identifier) => {
            let name = identifier.name.as_str();
            let spread_type_root = if root_type_is_local {
                name
            } else {
                root_runtime_binding
            };
            if let Some(expr) = local_values.get(name) {
                collect_props_from_expression(
                    expr,
                    source,
                    path,
                    spread_type_root,
                    root_type_is_local,
                    imports,
                    local_values,
                    visited,
                    cache,
                    props,
                );
                return;
            }
            if let Some(import) = imports.get(name) {
                props.extend(resolve_imported_runtime_props(
                    path,
                    import.source.as_str(),
                    import.imported.as_str(),
                    spread_type_root,
                    visited,
                    cache,
                ));
            }
        }
        Expression::CallExpression(call) => {
            if let Some(name) = shape::call_expression_name(call)
                && let Some(import) = imports.get(name)
            {
                let mut imported_props = resolve_imported_runtime_props(
                    path,
                    import.source.as_str(),
                    import.imported.as_str(),
                    root_runtime_binding,
                    visited,
                    cache,
                );
                if root_type_is_local {
                    for prop in &mut imported_props {
                        prop.prop_type = Some(runtime_prop_return_shape_member_type(
                            name,
                            prop.name.as_str(),
                        ));
                    }
                }
                props.extend(imported_props);
                return;
            }
            shape::collect_props_from_string_array_helper_call(call, root_runtime_binding, props);
        }
        Expression::TSAsExpression(ts_as) => collect_props_from_spread_expression(
            &ts_as.expression,
            source,
            path,
            root_runtime_binding,
            root_type_is_local,
            imports,
            local_values,
            visited,
            cache,
            props,
        ),
        Expression::TSSatisfiesExpression(ts_satisfies) => collect_props_from_spread_expression(
            &ts_satisfies.expression,
            source,
            path,
            root_runtime_binding,
            root_type_is_local,
            imports,
            local_values,
            visited,
            cache,
            props,
        ),
        Expression::TSNonNullExpression(ts_non_null) => collect_props_from_spread_expression(
            &ts_non_null.expression,
            source,
            path,
            root_runtime_binding,
            root_type_is_local,
            imports,
            local_values,
            visited,
            cache,
            props,
        ),
        Expression::ParenthesizedExpression(parenthesized) => collect_props_from_spread_expression(
            &parenthesized.expression,
            source,
            path,
            root_runtime_binding,
            root_type_is_local,
            imports,
            local_values,
            visited,
            cache,
            props,
        ),
        _ => {}
    }
}
