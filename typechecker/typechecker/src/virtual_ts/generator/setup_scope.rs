//! Resolve macro type dependencies in the same scope as their declarations.

use vize_semantic::Croquis;

use crate::virtual_ts::type_dependencies;

fn binding_is_import(summary: &Croquis, name: &str) -> bool {
    super::super::script_facts::binding_span(summary, name).is_some_and(|(start, end)| {
        summary
            .import_statements
            .iter()
            .any(|import| start >= import.start && end <= import.end)
    })
}

pub(in crate::virtual_ts) fn define_props_type_requires_setup_scope(summary: &Croquis) -> bool {
    summary
        .macros
        .define_props()
        .and_then(|call| call.type_args.as_ref())
        .is_some_and(|args| {
            super::generics::setup_signature(summary).1.is_some()
                || macro_type_requires_setup_scope(summary, args)
        })
}

/// A generic setup's local aliases are rebound to that invocation's type
/// parameters. Copying their bare names into a module-level `Emits<T>` would
/// instead instantiate the hoisted aliases with their fallback defaults.
/// Setup values and non-hoisted aliases are invisible at module scope.
pub(in crate::virtual_ts) fn define_emits_type_requires_setup_scope(summary: &Croquis) -> bool {
    public_macro_type_requires_setup_scope(
        summary,
        summary
            .macros
            .define_emits()
            .and_then(|call| call.type_args.as_deref()),
    )
}

pub(super) fn define_expose_type_requires_setup_scope(summary: &Croquis) -> bool {
    public_macro_type_requires_setup_scope(
        summary,
        summary
            .macros
            .define_expose()
            .and_then(|call| call.type_args.as_deref()),
    )
}

pub(in crate::virtual_ts) fn define_slots_type_requires_setup_scope(summary: &Croquis) -> bool {
    public_macro_type_requires_setup_scope(
        summary,
        summary
            .macros
            .define_slots()
            .and_then(|call| call.type_args.as_deref()),
    )
}

fn public_macro_type_requires_setup_scope(summary: &Croquis, type_args: Option<&str>) -> bool {
    type_args.is_some_and(|args| {
        macro_type_requires_setup_scope_with_generic_aliases(
            summary,
            args,
            super::generics::setup_signature(summary).1.is_some(),
        )
    })
}

/// Imports and hoisted declarations are visible to module-level aliases.
/// Setup values (including classes/enums in type position) and dependent local
/// types must be evaluated inside setup. The AST query excludes property names,
/// comments, string literals, generic parameters, mapped keys and infer locals.
pub(super) fn macro_type_requires_setup_scope(summary: &Croquis, type_args: &str) -> bool {
    macro_type_requires_setup_scope_with_generic_aliases(summary, type_args, false)
}

fn macro_type_requires_setup_scope_with_generic_aliases(
    summary: &Croquis,
    type_args: &str,
    generic_aliases: bool,
) -> bool {
    let inner = type_args
        .strip_prefix('<')
        .and_then(|text| text.strip_suffix('>'))
        .unwrap_or(type_args);
    let Some(names) = type_dependencies::free_names(inner) else {
        // Keep malformed authored type text in its original scope; the parser
        // diagnostic remains authoritative instead of inventing module errors.
        return true;
    };
    names.iter().any(|name| {
        if binding_is_import(summary, name) {
            return false;
        }
        if let Some(export) = summary
            .type_exports
            .iter()
            .find(|export| export.name == *name)
        {
            // Local aliases in a generic setup must bind that invocation's
            // arguments instead of the hoisted declaration's defaults. Keep
            // imported and independent inline contracts on their existing path.
            return !export.hoisted
                || (generic_aliases
                    && (summary.types.definitions().interfaces.contains_key(name)
                        || summary.types.definitions().type_aliases.contains_key(name)));
        }
        super::super::script_facts::contains_binding(summary, name)
            || summary.types.definitions().interfaces.contains_key(name)
            || summary.types.definitions().type_aliases.contains_key(name)
    })
}
