use super::PropInfo;
use crate::facts::{imported_render_target_at, template_usage_is_shadowed};
use crate::module_paths::{import_candidates, normalize_logical_path};
use crate::registry::{ModuleEntry, ModuleRegistry};
use std::path::Path;
use vize_carton::{CompactString, FxHashMap, String, camelize};
use vize_semantic::macros::MacroKind;

mod builtin_attr;
mod type_compatibility;

pub(super) use type_compatibility::prop_type_accepts_actual;

pub(super) use builtin_attr::is_builtin_attr;

pub(super) struct PassedComponentUsage {
    pub(super) component_name: CompactString,
    pub(super) props: Vec<PassedPropInfo>,
    pub(super) has_spread_attrs: bool,
    pub(super) start: u32,
    pub(super) end: u32,
}

pub(super) struct PassedPropInfo {
    pub(super) name: CompactString,
    pub(super) name_is_dynamic: bool,
    pub(super) value: Option<CompactString>,
    pub(super) start: u32,
    pub(super) end: u32,
    pub(super) is_dynamic: bool,
}

/// Extract matched usages and explicit props passed to a specific component from the analysis.
///
/// Uses component_usages to find props passed to the component.
pub(super) fn extract_passed_props_for_component(
    analysis: &vize_semantic::Croquis,
    component_name: &str,
    aliases: &[CompactString],
) -> Vec<PassedComponentUsage> {
    let (mut usages, concrete_matches) =
        extract_authored_passed_props_with_match(analysis, component_name, aliases);

    if usages.is_empty() && !concrete_matches {
        usages.push(PassedComponentUsage {
            component_name: CompactString::new(component_name),
            props: Vec::new(),
            has_spread_attrs: false,
            start: 0,
            end: 0,
        });
    }

    usages
}

/// Extract only authored usages, without inventing the missing-usage fallback.
pub(super) fn extract_authored_passed_props_for_component(
    analysis: &vize_semantic::Croquis,
    component_name: &str,
    aliases: &[CompactString],
) -> Vec<PassedComponentUsage> {
    extract_authored_passed_props_with_match(analysis, component_name, aliases).0
}

fn extract_authored_passed_props_with_match(
    analysis: &vize_semantic::Croquis,
    component_name: &str,
    aliases: &[CompactString],
) -> (Vec<PassedComponentUsage>, bool) {
    let mut usages = Vec::new();
    let mut concrete_matches = false;

    for usage in vize_semantic::facts::component_usage_list(analysis) {
        // Match component name (case-insensitive for kebab-case vs PascalCase)
        if (aliases.is_empty() && component_names_match(usage.name.as_str(), component_name))
            || aliases
                .iter()
                .any(|alias| component_names_match(usage.name.as_str(), alias.as_str()))
        {
            concrete_matches = true;
            if template_usage_is_shadowed(analysis, &usage) {
                continue;
            }
            let props = usage
                .props
                .iter()
                .map(|prop| PassedPropInfo {
                    name: prop.name.clone(),
                    name_is_dynamic: prop.name_is_dynamic,
                    value: prop.value.clone(),
                    start: prop.start,
                    end: prop.end,
                    is_dynamic: prop.is_dynamic,
                })
                .collect();

            usages.push(PassedComponentUsage {
                component_name: usage.name.clone(),
                props,
                has_spread_attrs: usage.has_spread_attrs,
                start: usage.start,
                end: usage.end,
            });
        }
    }

    (usages, concrete_matches)
}

/// Whether an authored `<NuxtPage>` prop reaches the rendered route component.
///
/// Nuxt consumes its declared control props before forwarding the remaining
/// attrs through `RouterView`. A runtime prop name stays conservative because
/// it cannot be proven to name one of those controls.
pub(super) fn nuxt_page_forwards_prop(prop: &PassedPropInfo) -> bool {
    prop.name_is_dynamic
        || !matches!(
            prop.name.as_str(),
            "name" | "transition" | "keepalive" | "route" | "pageKey" | "page-key"
        )
}

pub(super) fn define_props_offset(entry: &ModuleEntry) -> u32 {
    entry
        .analysis
        .macros
        .all_calls()
        .iter()
        .find(|call| matches!(call.kind, MacroKind::DefineProps | MacroKind::DefineModel))
        .map_or(0, |call| call.start)
}

pub(super) fn has_passed_prop(usage: &PassedComponentUsage, name: &str) -> bool {
    usage
        .props
        .iter()
        .any(|prop| !prop.name_is_dynamic && prop_names_match(prop.name.as_str(), name))
}

pub(super) fn has_dynamic_prop_name(usage: &PassedComponentUsage) -> bool {
    usage.props.iter().any(|prop| prop.name_is_dynamic)
}

pub(super) fn declared_prop<'a>(
    props: &'a FxHashMap<CompactString, PropInfo>,
    name: &str,
) -> Option<(&'a CompactString, &'a PropInfo)> {
    props.get_key_value(name).or_else(|| {
        props
            .iter()
            .find(|(prop_name, _)| prop_names_match(name, prop_name.as_str()))
    })
}

fn prop_names_match(left: &str, right: &str) -> bool {
    left == right || camelize(left) == camelize(right)
}

pub(super) fn actual_literal_type(prop: &PassedPropInfo) -> Option<CompactString> {
    if !prop.is_dynamic {
        // A static attribute is a string literal, not the wide `string` type.
        // `name="check"` is `"check"`, so it can match `"check" | "close"`.
        return Some(match prop.value.as_deref() {
            Some(value) => quote_static_attribute(value),
            None => CompactString::const_new("true"),
        });
    }

    let value = prop.value.as_deref()?.trim();
    if is_string_literal(value) || is_boolean_literal(value) || is_numeric_literal(value) {
        Some(CompactString::new(value))
    } else {
        None
    }
}

fn quote_static_attribute(value: &str) -> CompactString {
    let mut quoted = String::from("\"");
    for character in value.chars() {
        match character {
            '\\' => quoted.push_str("\\\\"),
            '"' => quoted.push_str("\\\""),
            '\n' => quoted.push_str("\\n"),
            _ => quoted.push(character),
        }
    }
    quoted.push('"');
    CompactString::new(&quoted)
}

fn is_string_literal(value: &str) -> bool {
    let bytes = value.as_bytes();
    matches!(
        (bytes.first(), bytes.last()),
        (Some(b'\''), Some(b'\'')) | (Some(b'"'), Some(b'"'))
    )
}

fn is_boolean_literal(value: &str) -> bool {
    matches!(value, "true" | "false")
}

fn is_numeric_literal(value: &str) -> bool {
    value.parse::<f64>().is_ok_and(f64::is_finite)
}

pub(super) fn imported_aliases_for_child(
    registry: &ModuleRegistry,
    parent_entry: &ModuleEntry,
    child_entry: &ModuleEntry,
) -> Vec<CompactString> {
    let parent_dir = parent_entry.path.parent();
    let mut aliases = Vec::new();

    for scope in parent_entry.analysis.scopes.iter() {
        let vize_semantic::ScopeData::ExternalModule(data) = scope.data() else {
            continue;
        };

        if !import_targets_path(data.source.as_str(), parent_dir, child_entry.path.as_path()) {
            continue;
        }

        aliases.extend(scope.bindings().map(|(name, _)| CompactString::new(name)));
    }

    // The render-tree resolver already follows named/default re-export
    // chains. Attribute matching must use that same resolved identity rather
    // than comparing the barrel path with the final SFC path.
    for usage in vize_semantic::facts::component_usage_list(&parent_entry.analysis) {
        if imported_render_target_at(registry, parent_entry.id, &usage) == Some(child_entry.id)
            && !aliases.contains(&usage.name)
        {
            aliases.push(usage.name);
        }
    }

    aliases
}

fn import_targets_path(specifier: &str, from_dir: Option<&Path>, target: &Path) -> bool {
    let normalized_target = normalize_logical_path(target.to_path_buf());
    // The component-suffix fallback (`target` ends with the candidate path) lets
    // a flat in-memory/playground file matched by bare filename line up with a
    // `target` that carries a directory prefix. It must NOT apply to relative
    // specifiers (`./`, `../`): their directory is meaningful, so `./Child.vue`
    // may only match its sibling, never a same-named file in a different
    // directory. Relative specifiers therefore require exact canonical equality.
    let allow_suffix = !is_relative_specifier(specifier);
    import_candidates(specifier, from_dir)
        .into_iter()
        .any(|candidate| {
            candidate == normalized_target
                || (allow_suffix && normalized_target.ends_with(&candidate))
        })
}

/// Whether an import specifier is relative (`./` or `../`).
fn is_relative_specifier(specifier: &str) -> bool {
    specifier.starts_with("./")
        || specifier.starts_with("../")
        || specifier == "."
        || specifier == ".."
}

fn component_names_match(left: &str, right: &str) -> bool {
    left == right || to_pascal_case(left) == to_pascal_case(right)
}

/// Convert kebab-case to PascalCase.
#[inline]
fn to_pascal_case(s: &str) -> String {
    s.split('-')
        .map(|part| {
            let mut chars = part.chars();
            match chars.next() {
                None => String::default(),
                Some(c) => c.to_uppercase().chain(chars).collect(),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{
        PassedPropInfo, actual_literal_type, import_targets_path, is_builtin_attr,
        nuxt_page_forwards_prop, prop_type_accepts_actual,
    };
    use std::path::Path;
    use vize_carton::CompactString;
    use vize_semantic::types::TypeDefinitions;

    #[test]
    fn nuxt_page_filters_static_controls_but_keeps_forwarded_and_dynamic_names() {
        let probes = [
            ("name", false),
            ("transition", false),
            ("keepalive", false),
            ("route", false),
            ("pageKey", false),
            ("page-key", false),
            ("order", false),
            ("name", true),
        ];
        let retained = probes
            .into_iter()
            .filter(|(name, dynamic)| {
                nuxt_page_forwards_prop(&PassedPropInfo {
                    name: CompactString::new(*name),
                    name_is_dynamic: *dynamic,
                    value: None,
                    start: 0,
                    end: 0,
                    is_dynamic: true,
                })
            })
            .collect::<Vec<_>>();

        assert_eq!(retained, vec![("order", false), ("name", true)]);
    }

    #[test]
    fn incomplete_types_cannot_prove_a_static_prop_mismatch() {
        let mut definitions = TypeDefinitions::new();
        definitions.add_type_alias("Recursive", "Recursive");
        definitions.add_type_alias("Mixed", "number | ImportedType");
        definitions.add_type_alias(
            "ItemProperty",
            "string | ((item: Record<string, unknown>) => string)",
        );
        for expected in [
            "ImportedType",
            "Mixed",
            "Recursive",
            "ItemProperty",
            "ImportedType['name']",
            "T extends true ? string : number",
            "string & { readonly brand: unique symbol }",
        ] {
            assert!(
                prop_type_accepts_actual(expected, "\"name\"", &definitions),
                "{expected}"
            );
        }
        assert!(!prop_type_accepts_actual(
            "number | (() => string)",
            "\"name\"",
            &definitions
        ));
        assert!(!prop_type_accepts_actual(
            "('small' | 'large')",
            "'nope'",
            &definitions
        ));
        assert!(prop_type_accepts_actual(
            "'small' | 'large'",
            "'small'",
            &definitions
        ));
        assert!(prop_type_accepts_actual("true", "true", &definitions));
        assert!(!prop_type_accepts_actual("true", "false", &definitions));
        assert!(prop_type_accepts_actual("0", "-0", &definitions));
        assert!(prop_type_accepts_actual("-1", "-1", &definitions));
        assert!(!prop_type_accepts_actual("-1", "-2", &definitions));
        for value in ["NaN", "Infinity", "-Infinity"] {
            let prop = PassedPropInfo {
                name: CompactString::const_new("number"),
                name_is_dynamic: false,
                value: Some(CompactString::new(value)),
                start: 0,
                end: 0,
                is_dynamic: true,
            };
            assert_eq!(actual_literal_type(&prop), None);
        }
    }

    #[test]
    fn static_attribute_text_matches_a_literal_union_member() {
        let mut definitions = TypeDefinitions::new();
        definitions.add_type_alias("IconName", "\"check\" | \"close\"");
        let check = PassedPropInfo {
            name: CompactString::const_new("name"),
            name_is_dynamic: false,
            value: Some(CompactString::const_new("check")),
            start: 0,
            end: 0,
            is_dynamic: false,
        };
        let actual = actual_literal_type(&check).unwrap();
        assert_eq!(actual.as_str(), "\"check\"");
        assert!(prop_type_accepts_actual(
            "IconName",
            actual.as_str(),
            &definitions
        ));
        assert!(prop_type_accepts_actual(
            "| \"text\" | \"decimal\" | \"numeric\"",
            "\"decimal\"",
            &definitions
        ));
        assert!(!prop_type_accepts_actual(
            "\"check\" | \"close\"",
            "\"nope\"",
            &definitions
        ));
        assert!(!prop_type_accepts_actual("number", "\"1\"", &definitions));
        assert!(prop_type_accepts_actual(
            "string",
            "\"check\"",
            &definitions
        ));
    }

    #[test]
    fn test_is_builtin_attr() {
        assert!(is_builtin_attr("key"));
        assert!(is_builtin_attr("ref"));
        assert!(is_builtin_attr("v-model"));
        assert!(!is_builtin_attr("myProp"));
        assert!(!is_builtin_attr("customAttr"));
    }

    /// `./Button.vue` imported from `pages/` must not be treated as targeting
    /// `admin/Button.vue`: relative specifiers require exact canonical equality,
    /// so the prop-validation alias mapping never crosses directories.
    #[test]
    fn relative_import_targets_only_sibling() {
        let from_dir = Some(Path::new("pages"));
        assert!(import_targets_path(
            "./Button.vue",
            from_dir,
            Path::new("pages/Button.vue")
        ));
        assert!(!import_targets_path(
            "./Button.vue",
            from_dir,
            Path::new("admin/Button.vue")
        ));
    }

    /// When the parent is at the project root (flat in-memory/playground), its
    /// `from_dir` is empty and `./Button.vue` normalizes to the bare
    /// `Button.vue`. The relative-specifier guard prevents that bare candidate
    /// from suffix-matching a nested `admin/Button.vue`, so the alias mapping
    /// still does not cross directories. A root-level sibling does resolve.
    #[test]
    fn relative_import_from_root_targets_only_root_sibling() {
        let from_dir = Some(Path::new(""));
        assert!(import_targets_path(
            "./Button.vue",
            from_dir,
            Path::new("Button.vue")
        ));
        assert!(!import_targets_path(
            "./Button.vue",
            from_dir,
            Path::new("admin/Button.vue")
        ));
        assert!(!import_targets_path(
            "./Button.vue",
            None,
            Path::new("admin/Button.vue")
        ));
    }

    /// A bare specifier in a flat virtual/playground project still matches a
    /// `target` that carries a directory prefix, via the component-suffix fallback.
    #[test]
    fn bare_import_targets_via_suffix_for_virtual_projects() {
        assert!(import_targets_path(
            "Button.vue",
            None,
            Path::new("components/Button.vue")
        ));
    }
}
