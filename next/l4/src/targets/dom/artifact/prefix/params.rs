//! Alias / slot-param name extraction, ported from
//! `vize_atelier_core::codegen::v_for::helpers` (`extract_destructure_params`)
//! and `steps::v_slot::params` (`extract_slot_prop_names`).

use alloc::vec::Vec as StdVec;

use oxc_ast::ast::BindingPattern;
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_shared_lib::expression_guard::expression_is_safe_to_parse;
use vize_shared_lib::{Allocator, SmallVec, String};

/// Parameter names of a destructuring pattern string, in the shipped
/// codegen's text-scanning order.
pub(super) fn extract_destructure_params(trimmed: &str, params: &mut StdVec<String>) {
    walk_destructure_params(trimmed, &mut |param| {
        params.push(String::from(param));
        false
    });
}

/// Whether the shipped scanner would list `name` among the pattern's
/// parameters. Allocation-free: the default lane asks this per dynamic
/// key without materialising the list.
pub(in crate::targets::dom::artifact) fn destructure_params_contain(
    trimmed: &str,
    name: &str,
) -> bool {
    walk_destructure_params(trimmed, &mut |param| param == name)
}

/// The shipped scanner's walk; `visit` returns `true` to stop early (the
/// walk then reports `true`).
fn walk_destructure_params(trimmed: &str, visit: &mut dyn FnMut(&str) -> bool) -> bool {
    // Slot parameters may carry a TypeScript annotation after the authored
    // binding pattern (`{ item }: ListItem<Item>`). The shipped compiler
    // retains that pattern as a parameter AST and still records `item` as a
    // codegen-local. Keep the allocation-free default-lane scanner on the
    // binding side of that top-level annotation.
    let trimmed =
        split_at_top_level_char(trimmed, ':').map_or(trimmed, |(pattern, _)| pattern.trim());
    let mut pending = SmallVec::<[&str; 8]>::new();
    pending.push(trimmed);

    while let Some(trimmed) = pending.pop() {
        if trimmed.contains(',') && !trimmed.starts_with('{') && !trimmed.starts_with('[') {
            for part in split_top_level(trimmed).into_iter().rev() {
                if part == trimmed {
                    continue;
                }
                let part = part.trim();
                if !part.is_empty() {
                    pending.push(part);
                }
            }
            continue;
        }

        if let Some(inner) = trimmed.strip_prefix('{').and_then(|t| t.strip_suffix('}')) {
            for part in split_top_level(inner).into_iter().rev() {
                let part = part.trim();
                if let Some(rest) = part.strip_prefix("...") {
                    let rest = rest.trim();
                    if !rest.is_empty() {
                        pending.push(rest);
                    }
                    continue;
                }
                if let Some((_, value)) = split_at_top_level_char(part, ':') {
                    let value = strip_default_value(value.trim());
                    if !value.is_empty() {
                        pending.push(value);
                    }
                    continue;
                }
                let part = strip_default_value(part);
                if !part.is_empty() {
                    pending.push(part);
                }
            }
        } else if let Some(inner) = trimmed.strip_prefix('[').and_then(|t| t.strip_suffix(']')) {
            for part in split_top_level(inner).into_iter().rev() {
                let part = part.trim();
                if let Some(rest) = part.strip_prefix("...") {
                    let rest = rest.trim();
                    if !rest.is_empty() {
                        pending.push(rest);
                    }
                    continue;
                }
                let part = strip_default_value(part);
                if !part.is_empty() {
                    pending.push(part);
                }
            }
        } else if super::super::js::is_valid_js_identifier(trimmed) && visit(trimmed) {
            return true;
        }
    }
    false
}

fn split_top_level(s: &str) -> SmallVec<[&str; 8]> {
    let mut parts = SmallVec::new();
    let mut depth = 0i32;
    let mut quote = None;
    let mut start = 0;
    let mut prev = '\0';
    for (i, ch) in s.char_indices() {
        if let Some(open_quote) = quote {
            if ch == open_quote && prev != '\\' {
                quote = None;
            }
            prev = ch;
            continue;
        }
        match ch {
            '"' | '\'' | '`' => quote = Some(ch),
            '{' | '[' | '(' => depth += 1,
            '}' | ']' | ')' => depth -= 1,
            ',' if depth == 0 => {
                if let Some(part) = s.get(start..i) {
                    parts.push(part);
                }
                start = i + ch.len_utf8();
            }
            _ => {}
        }
        prev = ch;
    }
    if let Some(part) = s.get(start..) {
        parts.push(part);
    }
    parts
}

fn strip_default_value(pattern: &str) -> &str {
    match split_at_top_level_char(pattern, '=') {
        Some((before, _)) => before.trim(),
        None => pattern.trim(),
    }
}

/// `s` split around its first top-level `needle`, which is dropped.
fn split_at_top_level_char(s: &str, needle: char) -> Option<(&str, &str)> {
    let (before, rest) = s.split_at_checked(find_top_level_char(s, needle)?)?;
    Some((before, rest.strip_prefix(needle)?))
}

fn find_top_level_char(s: &str, needle: char) -> Option<usize> {
    let mut depth = 0i32;
    let mut quote = None;
    let mut prev = '\0';
    for (i, ch) in s.char_indices() {
        if let Some(open_quote) = quote {
            if ch == open_quote && prev != '\\' {
                quote = None;
            }
            prev = ch;
            continue;
        }
        match ch {
            '"' | '\'' | '`' => quote = Some(ch),
            '{' | '[' | '(' => depth += 1,
            '}' | ']' | ')' => depth -= 1,
            _ if ch == needle && depth == 0 => return Some(i),
            _ => {}
        }
        prev = ch;
    }
    None
}

/// Binding names of a slot props pattern, parsed as `let <pattern> = __slotProps`
/// in the TS dialect — the transform's `enter_v_slot_scope` names.
pub(super) fn extract_slot_prop_names(pattern: &str) -> StdVec<String> {
    let trimmed = pattern.trim();
    if trimmed.is_empty() || !expression_is_safe_to_parse(trimmed) {
        return StdVec::new();
    }
    let mut source = String::with_capacity(trimmed.len() + 18);
    source.push_str("let ");
    source.push_str(trimmed);
    source.push_str(" = __slotProps");

    let allocator = Allocator::new();
    let source_type = SourceType::default().with_typescript(true);
    let parsed = Parser::new(allocator.as_oxc(), source.as_str(), source_type).parse();
    let Some(oxc_ast::ast::Statement::VariableDeclaration(var_decl)) = parsed.program.body.first()
    else {
        return StdVec::new();
    };
    let Some(declarator) = var_decl.declarations.first() else {
        return StdVec::new();
    };
    let mut names = StdVec::new();
    collect_slot_binding_names(&declarator.id, &mut names);
    names
}

fn collect_slot_binding_names(pattern: &BindingPattern<'_>, names: &mut StdVec<String>) {
    let mut pending = SmallVec::<[&BindingPattern<'_>; 8]>::new();
    pending.push(pattern);
    while let Some(pattern) = pending.pop() {
        match pattern {
            BindingPattern::BindingIdentifier(id) => names.push(String::from(id.name.as_str())),
            BindingPattern::ObjectPattern(obj) => {
                if let Some(rest) = &obj.rest {
                    pending.push(&rest.argument);
                }
                for prop in obj.properties.iter().rev() {
                    pending.push(&prop.value);
                }
            }
            BindingPattern::ArrayPattern(arr) => {
                if let Some(rest) = &arr.rest {
                    pending.push(&rest.argument);
                }
                for elem in arr.elements.iter().rev().flatten() {
                    pending.push(elem);
                }
            }
            BindingPattern::AssignmentPattern(assign) => pending.push(&assign.left),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        destructure_params_contain, extract_destructure_params, extract_slot_prop_names,
        split_top_level,
    };
    use alloc::vec::Vec as StdVec;

    #[test]
    fn destructure_params_match_the_shipped_scanner() {
        let mut params = StdVec::new();
        extract_destructure_params(
            r#"{ id: itemId = fallback, user: { name = "a,b" }, tags: [firstTag = "x,y"] }"#,
            &mut params,
        );
        assert_eq!(params, ["itemId", "name", "firstTag"]);
        let mut params = StdVec::new();
        extract_destructure_params("item, index", &mut params);
        assert_eq!(params, ["item", "index"]);
        let mut params = StdVec::new();
        extract_destructure_params("$data.[label, value]", &mut params);
        assert!(params.is_empty());
    }

    #[test]
    fn destructure_params_contain_matches_the_list() {
        let pattern = r#"{ id: itemId = fallback, user: { name = "a,b" }, tags: [firstTag] }"#;
        assert!(destructure_params_contain(pattern, "itemId"));
        assert!(destructure_params_contain(pattern, "firstTag"));
        assert!(!destructure_params_contain(pattern, "fallback"));
        assert!(!destructure_params_contain(pattern, "id"));
        assert!(destructure_params_contain("item", "item"));
        assert!(!destructure_params_contain("item.value", "item"));
    }

    #[test]
    fn destructure_params_contain_ignores_typescript_slot_annotation() {
        let pattern = "{ item, meta: { index } }: ListItem<Item>";
        assert!(destructure_params_contain(pattern, "item"));
        assert!(destructure_params_contain(pattern, "index"));
        assert!(!destructure_params_contain(pattern, "meta"));
        assert!(!destructure_params_contain(pattern, "ListItem"));
    }

    #[test]
    fn split_top_level_ignores_commas_inside_strings() {
        assert_eq!(
            split_top_level(r#"id = "a,b", name: label, nested: { value: "c,d" }"#).as_slice(),
            [
                r#"id = "a,b""#,
                " name: label",
                r#" nested: { value: "c,d" }"#
            ]
        );
    }

    #[test]
    fn slot_prop_names_match_the_shipped_extractor() {
        assert_eq!(
            extract_slot_prop_names("{ item, index }"),
            ["item", "index"]
        );
        assert_eq!(
            extract_slot_prop_names("{ item: { id }, index = 0, ...rest }"),
            ["id", "index", "rest"]
        );
        assert_eq!(extract_slot_prop_names("props"), ["props"]);
        assert!(extract_slot_prop_names("").is_empty());
    }
}
