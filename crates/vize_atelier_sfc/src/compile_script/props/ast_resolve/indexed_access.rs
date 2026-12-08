use oxc_allocator::Allocator;
use oxc_ast::ast::{Statement, TSIndexedAccessType, TSSignature, TSType, TSTypeName};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType};
use vize_carton::{FxHashMap, String, ToCompactString};

use super::runtime_type_combine::{combine_runtime_js_types, join_skip_check};
use super::{
    collect_props_from_ts_type, finish_resolved_type_reference, literal_values_from_ts_type,
    property_key_name, resolve_type_reference_text, simple_type_name, source_for_span,
    ts_type_to_js_type_from_ast_inner, wrap_type_alias_source,
};

pub(super) fn resolve(
    indexed: &TSIndexedAccessType<'_>,
    source: &str,
    interfaces: Option<&FxHashMap<String, String>>,
    type_aliases: Option<&FxHashMap<String, String>>,
    seen: &mut Vec<String>,
) -> String {
    resolve_inner(indexed, source, interfaces, type_aliases, seen).unwrap_or_else(|| "null".into())
}

fn resolve_inner(
    indexed: &TSIndexedAccessType<'_>,
    source: &str,
    interfaces: Option<&FxHashMap<String, String>>,
    type_aliases: Option<&FxHashMap<String, String>>,
    seen: &mut Vec<String>,
) -> Option<String> {
    let keys = literal_values_from_ts_type(
        &indexed.index_type,
        source,
        interfaces,
        type_aliases,
        None,
        seen,
    )?;
    let mut js_types = Vec::new();
    for key in keys {
        js_types.push(resolve_property_runtime_type(
            &indexed.object_type,
            key.as_str(),
            source,
            interfaces,
            type_aliases,
            seen,
        )?);
    }

    Some(combine_runtime_js_types(js_types))
}

fn resolve_property_runtime_type(
    ts_type: &TSType<'_>,
    key: &str,
    source: &str,
    interfaces: Option<&FxHashMap<String, String>>,
    type_aliases: Option<&FxHashMap<String, String>>,
    seen: &mut Vec<String>,
) -> Option<String> {
    match ts_type {
        TSType::TSTypeLiteral(type_lit) => {
            for member in type_lit.members.iter() {
                match member {
                    TSSignature::TSPropertySignature(prop) => {
                        let Some(name) = property_key_name(&prop.key) else {
                            continue;
                        };
                        if name.as_str() != key {
                            continue;
                        }
                        return Some(
                            prop.type_annotation
                                .as_ref()
                                .map(|type_ann| {
                                    ts_type_to_js_type_from_ast_inner(
                                        &type_ann.type_annotation,
                                        source,
                                        interfaces,
                                        type_aliases,
                                        seen,
                                    )
                                })
                                .unwrap_or_else(|| "null".to_compact_string()),
                        );
                    }
                    TSSignature::TSMethodSignature(method) => {
                        let Some(name) = property_key_name(&method.key) else {
                            continue;
                        };
                        if name.as_str() == key {
                            return Some("Function".to_compact_string());
                        }
                    }
                    _ => {}
                }
            }
            None
        }
        TSType::TSParenthesizedType(paren) => resolve_property_runtime_type(
            &paren.type_annotation,
            key,
            source,
            interfaces,
            type_aliases,
            seen,
        ),
        TSType::TSTypeReference(type_ref) => resolve_type_reference_property(
            &type_ref.type_name,
            key,
            interfaces,
            type_aliases,
            seen,
        ),
        TSType::TSIndexedAccessType(object) => {
            // `Query["options"]["areas"]`: reduce the object to its property's
            // type text, then look the key up in that. The aliases it went
            // through stay on `seen` until the lookup is done, so a property
            // whose type refers back to them cannot be followed forever.
            let mark = seen.len();
            let resolved = indexed_access_type_text(object, source, interfaces, type_aliases, seen)
                .and_then(|text| {
                    with_parsed_type(&text, |object_type, object_source| {
                        resolve_property_runtime_type(
                            object_type,
                            key,
                            object_source,
                            interfaces,
                            type_aliases,
                            seen,
                        )
                    })
                });
            seen.truncate(mark);
            resolved
        }
        _ => resolve_property_runtime_type_by_collecting(
            ts_type,
            key,
            source,
            interfaces,
            type_aliases,
            seen,
        ),
    }
}

fn resolve_type_reference_property(
    type_name: &TSTypeName<'_>,
    key: &str,
    interfaces: Option<&FxHashMap<String, String>>,
    type_aliases: Option<&FxHashMap<String, String>>,
    seen: &mut Vec<String>,
) -> Option<String> {
    let name = simple_type_name(type_name)?;
    let resolved = resolve_type_reference_text(name, interfaces, type_aliases, seen)?;
    let object_literal = is_indexable_object_source(&resolved);
    let resolved = with_parsed_type(&resolved, |object_type, object_source| {
        // An alias of another indexed access (`type Options = Query["options"]`)
        // is as indexable as a literal; other alias bodies, such as a generic
        // instantiation, are not followed.
        if !object_literal && !matches!(object_type, TSType::TSIndexedAccessType(_)) {
            return None;
        }
        resolve_property_runtime_type(
            object_type,
            key,
            object_source,
            interfaces,
            type_aliases,
            seen,
        )
    });
    finish_resolved_type_reference(name, seen);
    resolved
}

fn is_indexable_object_source(type_source: &str) -> bool {
    type_source.trim().starts_with('{')
}

/// Parse `type_text` as a type and hand its AST and source to `f`.
fn with_parsed_type<R>(
    type_text: &str,
    f: impl FnOnce(&TSType<'_>, &str) -> Option<R>,
) -> Option<R> {
    let source = wrap_type_alias_source(type_text);
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, &source, SourceType::ts()).parse();
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return None;
    }
    let Some(Statement::TSTypeAliasDeclaration(alias)) = parsed.program.body.first() else {
        return None;
    };
    f(&alias.type_annotation, &source)
}

/// The source text of the type `indexed` names, for a single literal key.
/// Aliases resolved on the way are left on `seen` for the caller to drop.
fn indexed_access_type_text(
    indexed: &TSIndexedAccessType<'_>,
    source: &str,
    interfaces: Option<&FxHashMap<String, String>>,
    type_aliases: Option<&FxHashMap<String, String>>,
    seen: &mut Vec<String>,
) -> Option<String> {
    let keys = literal_values_from_ts_type(
        &indexed.index_type,
        source,
        interfaces,
        type_aliases,
        None,
        seen,
    )?;
    let [key] = keys.as_slice() else {
        return None;
    };
    property_type_text(
        &indexed.object_type,
        key.as_str(),
        source,
        interfaces,
        type_aliases,
        seen,
    )
}

fn property_type_text(
    ts_type: &TSType<'_>,
    key: &str,
    source: &str,
    interfaces: Option<&FxHashMap<String, String>>,
    type_aliases: Option<&FxHashMap<String, String>>,
    seen: &mut Vec<String>,
) -> Option<String> {
    match ts_type {
        TSType::TSTypeLiteral(type_lit) => type_lit.members.iter().find_map(|member| {
            let TSSignature::TSPropertySignature(prop) = member else {
                return None;
            };
            if property_key_name(&prop.key)?.as_str() != key {
                return None;
            }
            let type_ann = prop.type_annotation.as_ref()?;
            source_for_span(source, type_ann.type_annotation.span())
                .map(|text| text.trim().to_compact_string())
        }),
        TSType::TSParenthesizedType(paren) => property_type_text(
            &paren.type_annotation,
            key,
            source,
            interfaces,
            type_aliases,
            seen,
        ),
        TSType::TSTypeReference(type_ref) => {
            let name = simple_type_name(&type_ref.type_name)?;
            let resolved = resolve_type_reference_text(name, interfaces, type_aliases, seen)?;
            let object_literal = is_indexable_object_source(&resolved);
            with_parsed_type(&resolved, |object_type, object_source| {
                if !object_literal && !matches!(object_type, TSType::TSIndexedAccessType(_)) {
                    return None;
                }
                property_type_text(
                    object_type,
                    key,
                    object_source,
                    interfaces,
                    type_aliases,
                    seen,
                )
            })
        }
        TSType::TSIndexedAccessType(object) => {
            let text = indexed_access_type_text(object, source, interfaces, type_aliases, seen)?;
            with_parsed_type(&text, |object_type, object_source| {
                property_type_text(
                    object_type,
                    key,
                    object_source,
                    interfaces,
                    type_aliases,
                    seen,
                )
            })
        }
        _ => None,
    }
}

fn resolve_property_runtime_type_by_collecting(
    ts_type: &TSType<'_>,
    key: &str,
    source: &str,
    interfaces: Option<&FxHashMap<String, String>>,
    type_aliases: Option<&FxHashMap<String, String>>,
    seen: &mut Vec<String>,
) -> Option<String> {
    let mut props = Vec::new();
    if !collect_props_from_ts_type(ts_type, source, interfaces, type_aliases, seen, &mut props) {
        return None;
    }
    let (_, prop) = props.iter().find(|(name, _)| name.as_str() == key)?;
    Some(join_skip_check(&prop.js_type, prop.skip_check))
}

#[cfg(test)]
mod tests {
    use crate::compile_script::props::text_resolve::extract_prop_types_from_type_with_context;
    use vize_carton::{FxHashMap, ToCompactString};

    #[test]
    fn resolves_object_literal_alias_runtime_type() {
        let mut type_aliases: FxHashMap<vize_carton::String, vize_carton::String> =
            FxHashMap::default();
        type_aliases.insert(
            "ButtonProps".to_compact_string(),
            "{ color?: 'primary' | 'neutral'; ui?: { base?: string } }".to_compact_string(),
        );

        let props = extract_prop_types_from_type_with_context(
            "{ color?: ButtonProps['color']; ui?: ButtonProps['ui'] }",
            None,
            Some(&type_aliases),
        );

        let color = props
            .iter()
            .find(|(name, _)| name == "color")
            .expect("color prop should be extracted");
        assert_eq!(color.1.js_type.as_str(), "String");
        let ui = props
            .iter()
            .find(|(name, _)| name == "ui")
            .expect("ui prop should be extracted");
        assert_eq!(ui.1.js_type.as_str(), "Object");
    }

    #[test]
    fn resolves_indexed_access_whose_object_is_an_indexed_access() {
        let mut type_aliases: FxHashMap<vize_carton::String, vize_carton::String> =
            FxHashMap::default();
        type_aliases.insert(
            "Query".to_compact_string(),
            "{ options: { areas: { id: number }[]; owner: { id: number }; tag?: string } }"
                .to_compact_string(),
        );
        type_aliases.insert(
            "Options".to_compact_string(),
            "Query['options']".to_compact_string(),
        );
        type_aliases.insert(
            "Loop".to_compact_string(),
            "{ next: Loop['next']; self: { next: Loop['self']['next'] } }".to_compact_string(),
        );

        let props = extract_prop_types_from_type_with_context(
            "{ nested: Query['options']['areas']; viaAlias: Options['areas']; \
             viaAliasObject: Options['owner']; viaAliasString: Options['tag']; \
             direct: Query['options']; \
             union: Query['options']['owner' | 'areas']; cyclic: Loop['self']['next'] }",
            None,
            Some(&type_aliases),
        );

        let js_type = |name: &str| {
            props
                .iter()
                .find(|(prop, _)| prop == name)
                .map(|(_, info)| info.js_type.as_str())
                .expect("prop should be extracted")
        };
        assert_eq!(js_type("nested"), "Array");
        assert_eq!(js_type("viaAlias"), "Array");
        assert_eq!(js_type("viaAliasObject"), "Object");
        assert_eq!(js_type("viaAliasString"), "String");
        assert_eq!(js_type("direct"), "Object");
        assert_eq!(js_type("union"), "[Object, Array]");
        assert_eq!(js_type("cyclic"), "null");
    }

    #[test]
    fn does_not_follow_non_literal_alias_runtime_type() {
        let mut type_aliases: FxHashMap<vize_carton::String, vize_carton::String> =
            FxHashMap::default();
        type_aliases.insert(
            "Button".to_compact_string(),
            "ComponentConfig<typeof theme, AppConfig, 'button'>".to_compact_string(),
        );
        type_aliases.insert(
            "ComponentConfig".to_compact_string(),
            "{ variants?: { size?: 'sm' | 'md' }; slots?: { base?: string } }".to_compact_string(),
        );

        let props = extract_prop_types_from_type_with_context(
            "{ size?: Button['variants']['size']; ui?: Button['slots'] }",
            None,
            Some(&type_aliases),
        );

        let size = props
            .iter()
            .find(|(name, _)| name == "size")
            .expect("size prop should be extracted");
        assert_eq!(size.1.js_type.as_str(), "null");
        let ui = props
            .iter()
            .find(|(name, _)| name == "ui")
            .expect("ui prop should be extracted");
        assert_eq!(ui.1.js_type.as_str(), "null");
    }
}
