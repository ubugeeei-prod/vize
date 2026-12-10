//! The TSX required-prop check under `exactOptionalPropertyTypes`.
//!
//! A required prop met by a definite kebab key may also arrive through an
//! optional camel key, for example from a spread. Without the option that
//! camel key may hold `undefined`, which would replace the kebab value, so the
//! check keeps the prop required. With the option the camel key is either
//! absent or holds the declared type, so the kebab key meets the prop and the
//! camel value is still checked as an optional prop.
//!
//! Only a component with a required prop whose kebab key differs from its camel
//! key can tell the two apart. Every other component, and every program without
//! the option, keeps the shared guard text byte for byte.

use std::borrow::Cow;

use oxc_allocator::Allocator;
use oxc_ast::ast::{PropertyKey, Statement, TSSignature, TSType};
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::{String, cstr};
use vize_croquis::Croquis;

const COMPONENT_PROP_HELPERS: &str = include_str!("../../component_prop_helpers.txt");
const GUARD_DECLARATION: &str = "type $ComponentInputGuard<";
const INSTANCE_DECLARATION: &str = "type $ComponentInstanceFor<";
/// The required keys absent from the authored attributes.
const ABSENT_KEYS: &str = "N = Exclude<$RequiredKeys<T>, keyof A>, M = ";
/// Also the required keys whose kebab key is definite. Only attributes with a
/// hyphenated key reach the per-key test.
const EXACT_ABSENT_KEYS: &str = "N = Exclude<$RequiredKeys<T>, keyof A> | (keyof A & `${string}-${string}` extends never ? never : $RequiredKeys<T> & keyof A extends infer K ? K extends string ? $KebabCase<K> extends K ? never : A extends { [P in $KebabCase<K>]: unknown } ? K : never : never : never), M = ";
/// The installed-SDK import list names both aliases this file declares instead.
const IMPORTED_ALIASES: &str = "  $ComponentInputGuard,\n  $ComponentInstanceFor,\n";

/// Whether this component's TSX check follows `exactOptionalPropertyTypes`.
pub(super) fn applies(summary: &Croquis, exact_optional_property_types: bool) -> bool {
    exact_optional_property_types
        // A generic component's constructor does not use the guard.
        && super::super::generics::setup_signature(summary).0.is_none()
        && may_require_kebab_distinct_prop(summary)
}

/// Helper text whose guard follows `exactOptionalPropertyTypes`: the embedded
/// guard is rewritten, and an import list stops importing the guard and its
/// only user so that this file declares both.
pub(super) fn helpers(helpers: &str, enabled: bool) -> Cow<'_, str> {
    if !enabled {
        return Cow::Borrowed(helpers);
    }
    if helpers.contains(ABSENT_KEYS) {
        return Cow::Owned(helpers.replace(ABSENT_KEYS, EXACT_ABSENT_KEYS));
    }
    if helpers.contains(IMPORTED_ALIASES) {
        let mut text = helpers.replace(IMPORTED_ALIASES, "");
        text.push_str(&local_declarations());
        return Cow::Owned(text);
    }
    Cow::Borrowed(helpers)
}

/// The guard and its only user, declared in this file over the shared helpers.
/// A module-scope alias shadows the program-wide one of the same name.
pub(super) fn local_declarations() -> String {
    let line = |prefix: &str| {
        COMPONENT_PROP_HELPERS
            .lines()
            .find(|line| line.starts_with(prefix))
            .unwrap_or_default()
    };
    cstr!(
        "{}\n{}\n",
        line(GUARD_DECLARATION).replace(ABSENT_KEYS, EXACT_ABSENT_KEYS),
        line(INSTANCE_DECLARATION)
    )
}

/// Whether a required prop may have a kebab key other than its camel key.
/// Props the analysis cannot list count as such.
fn may_require_kebab_distinct_prop(summary: &Croquis) -> bool {
    if summary
        .macros
        .models()
        .iter()
        .any(|model| model.required && kebab_distinct(&model.name))
    {
        return true;
    }
    let Some(call) = summary.macros.define_props() else {
        // Without `defineProps`, only a plain script can declare props.
        return summary
            .scopes
            .iter()
            .any(|scope| scope.kind == vize_croquis::ScopeKind::NonScriptSetup);
    };
    if let Some(type_args) = call.type_args.as_deref() {
        return literal_required_keys(type_args)
            .is_none_or(|keys| keys.iter().any(|key| kebab_distinct(key)));
    }
    let listed = call
        .runtime_args
        .as_deref()
        .map(str::trim_start)
        .is_some_and(|args| args.starts_with('[') || args.starts_with('{'));
    !listed
        || summary
            .macros
            .props()
            .iter()
            .any(|prop| prop.required && kebab_distinct(&prop.name))
}

/// `$KebabCase` inserts a hyphen before each character `Lowercase` changes.
fn kebab_distinct(name: &str) -> bool {
    name.chars()
        .any(|character| !character.to_lowercase().eq([character]))
}

/// The required keys of a props type made only of type literals, or `None`
/// when any part is another type.
fn literal_required_keys(type_args: &str) -> Option<Vec<String>> {
    let type_args = type_args.trim();
    let type_args = type_args
        .strip_prefix('<')
        .and_then(|inner| inner.strip_suffix('>'))
        .unwrap_or(type_args);
    let source = cstr!("type __Props = {type_args};");
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, &source, SourceType::ts()).parse();
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return None;
    }
    let [Statement::TSTypeAliasDeclaration(alias)] = parsed.program.body.as_slice() else {
        return None;
    };
    let mut keys = Vec::new();
    collect_required_keys(&alias.type_annotation, &mut keys)?;
    Some(keys)
}

fn collect_required_keys(ty: &TSType<'_>, keys: &mut Vec<String>) -> Option<()> {
    match ty {
        TSType::TSTypeLiteral(literal) => {
            for member in &literal.members {
                match member {
                    TSSignature::TSPropertySignature(property) => {
                        let name = property_name(&property.key)?;
                        if !property.optional {
                            keys.push(name);
                        }
                    }
                    TSSignature::TSMethodSignature(method) => {
                        let name = property_name(&method.key)?;
                        if !method.optional {
                            keys.push(name);
                        }
                    }
                    TSSignature::TSCallSignatureDeclaration(_)
                    | TSSignature::TSConstructSignatureDeclaration(_) => {}
                    TSSignature::TSIndexSignature(_) => return None,
                }
            }
            Some(())
        }
        TSType::TSParenthesizedType(inner) => collect_required_keys(&inner.type_annotation, keys),
        TSType::TSUnionType(union) => union
            .types
            .iter()
            .try_for_each(|part| collect_required_keys(part, keys)),
        TSType::TSIntersectionType(intersection) => intersection
            .types
            .iter()
            .try_for_each(|part| collect_required_keys(part, keys)),
        _ => None,
    }
}

fn property_name(key: &PropertyKey<'_>) -> Option<String> {
    match key {
        PropertyKey::StaticIdentifier(identifier) => Some(String::from(identifier.name.as_str())),
        PropertyKey::StringLiteral(literal) => Some(String::from(literal.value.as_str())),
        _ => None,
    }
}

#[cfg(test)]
mod tests;
