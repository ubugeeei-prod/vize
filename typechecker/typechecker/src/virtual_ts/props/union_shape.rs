//! Whether an authored props type can be a union.

use super::{
    inner_macro_type,
    model_base::authored_type_is,
    template_model::{has_top_level_type_operator, is_plain_inline_type_literal},
};
use oxc_ast::ast::TSType;
use vize_semantic::{
    Croquis, TypeExportKind,
    types::{TypeDeclarationKind, TypeLookup},
};

/// `false` only when the authored text proves one object type: runtime props,
/// an inline literal or intersection of literals, an alias of either, or an
/// interface. An imported name counts only when the type world already holds its
/// declaration; every other type may resolve to a union.
pub(crate) fn props_may_be_union(summary: &Croquis, script: Option<&str>) -> bool {
    let Some(authored) = summary
        .macros
        .define_props()
        .and_then(|call| call.type_args.as_deref())
        .map(|type_args| inner_macro_type(type_args.trim()).trim())
    else {
        return false;
    };
    if is_object_literal_type(authored) {
        return false;
    }
    if has_top_level_type_operator(authored) {
        return true;
    }
    let name = match authored.split_once('<') {
        // `Props<T>['key']` starts like a reference but may select a union.
        Some(_) if !authored_type_is(authored, |ty| matches!(ty, TSType::TSTypeReference(_))) => {
            return true;
        }
        Some((name, _)) => name.trim_end(),
        None => authored,
    };
    let Some(local) = summary
        .type_exports
        .iter()
        .find(|local| local.name.as_str() == name)
    else {
        return !imported_object_type(summary, name);
    };
    match local.kind {
        TypeExportKind::Interface => false,
        TypeExportKind::Type => !script
            .and_then(|script| script.get(local.start as usize..local.end as usize))
            .and_then(|declaration| declaration.split_once('='))
            .is_some_and(|(head, body)| {
                head.trim_end().ends_with(name)
                    && is_object_literal_type(body.trim_end().trim_end_matches(';'))
            }),
    }
}

/// Whether the already resolved type world declares `name` as one object type.
/// A lookup only: it never loads a module.
fn imported_object_type(summary: &Croquis, name: &str) -> bool {
    let Some(world) = summary.types.resolved_world() else {
        return false;
    };
    let TypeLookup::Found(id) = world.resolve(&world.root_module, name) else {
        return false;
    };
    world
        .declaration(&id)
        .is_some_and(|declaration| match declaration.kind {
            TypeDeclarationKind::Interface => true,
            TypeDeclarationKind::Alias => is_object_literal_type(declaration.body.trim()),
        })
}

/// One object literal, or an intersection of only object literals. Braces inside
/// strings and comments do not delimit a literal, so text that may contain
/// either is parsed.
fn is_object_literal_type(type_text: &str) -> bool {
    let needs_parse = type_text.contains(['\'', '"', '`', '/']);
    if !needs_parse && is_plain_inline_type_literal(type_text) {
        return true;
    }
    (needs_parse || type_text.contains('&'))
        && authored_type_is(type_text, |ty| match ty {
            TSType::TSTypeLiteral(_) => true,
            TSType::TSIntersectionType(intersection) => intersection
                .types
                .iter()
                .all(|operand| matches!(operand, TSType::TSTypeLiteral(_))),
            _ => false,
        })
}

#[cfg(test)]
mod tests {
    use super::props_may_be_union;
    use vize_semantic::script_parser::parse_script_setup;

    fn may_be_union(script: &str) -> bool {
        let summary = parse_script_setup(script).into_croquis();
        props_may_be_union(&summary, Some(script))
    }

    #[test]
    fn a_proven_object_type_is_not_a_union() {
        for script in [
            "defineProps({ a: String })",
            "defineProps<{ a: 'x' | 'y'; b: (v: 1 | 2) => void }>()",
            "defineProps<{ a: '}' | '{'; /* } */ b: string }>()",
            "type Props = { a: '}' };\ndefineProps<Props>()",
            "interface Props { a: string }\ndefineProps<Props>()",
            "interface Props<T> { a: T }\ndefineProps<Props<string | number>>()",
            "type Props = { a: string };\ndefineProps<Props>()",
            "defineProps<{ a: 1 | 2 } & { b: '&' }>()",
            "type Props = { a?: 1 } & { b?: 2 }\ndefineProps<Props>()",
            "const count = defineModel<number>()",
        ] {
            assert!(!may_be_union(script), "{script}");
        }
    }

    #[test]
    fn everything_else_may_be_one() {
        for script in [
            "defineProps<{ a: 1 } | { b: 2 }>()",
            "defineProps<{ a: '{' } | { a: '}' }>()",
            "type Props = { a: '{' } | { a: '}' };\ndefineProps<Props>()",
            "defineProps<{ a: 1 } & ({ b: 2 } | { c: 3 })>()",
            "defineProps<{ a: 1 } & { b: 2 } | { c: 3 }>()",
            "type B = { b: 2 } | { c: 3 };\ntype Props = { a: 1 } & B;\ndefineProps<Props>()",
            "type Props = { a: 1 } | { b: 2 };\ndefineProps<Props>()",
            "type Props<T = {}> = { a: T };\ndefineProps<Props>()",
            "import type { Props } from './types'\ndefineProps<Props>()",
            "defineProps<Partial<{ a: 1 }>>()",
            "interface Props<T> { a: T }\ndefineProps<Props<{ b: 1 } | { c: 2 }>['a']>()",
            "interface Props { a: { b: 1 } | { c: 2 } }\ndefineProps<Props['a']>()",
        ] {
            assert!(may_be_union(script), "{script}");
        }
    }
}
