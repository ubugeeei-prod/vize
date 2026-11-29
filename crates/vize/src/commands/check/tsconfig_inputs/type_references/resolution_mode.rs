//! Ordered package exports for explicit triple-slash resolution modes.
//!
//! The ordinary declaration collector keeps its existing compatibility path.
//! An explicit `import`/`require` directive instead selects only its matching
//! conditions, in authored order, before the graph records snapshot targets.

use std::path::{Path, PathBuf};

use oxc_allocator::Allocator;
use oxc_ast::ast::{Expression, ObjectExpression, ObjectPropertyKind, Statement};
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_l0::FxHashSet;

mod conditions;
pub(super) use conditions::ReferenceConditions;
pub(crate) use conditions::TypeReferenceContext;

pub(super) fn export_entries(
    source: &str,
    package_root: &Path,
    subpath: Option<&str>,
    mode: &str,
    conditions: &ReferenceConditions,
) -> Option<Vec<PathBuf>> {
    let source = vize_l0::cstr!("({source}\n)");
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, source.as_str(), SourceType::mjs()).parse();
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return None;
    }
    let Statement::ExpressionStatement(statement) = parsed.program.body.first()? else {
        return None;
    };
    let Expression::ObjectExpression(package) = statement.expression.get_inner_expression() else {
        return None;
    };
    let exports = property(package, "exports")?;
    let key = subpath.map_or_else(|| ".".into(), |subpath| vize_l0::cstr!("./{subpath}"));
    let entry = match exports {
        Expression::ObjectExpression(object) => property(object, key.as_str()).or_else(|| {
            (subpath.is_none()
                && !object.properties.iter().any(|entry| {
                    matches!(entry, ObjectPropertyKind::ObjectProperty(entry)
                        if entry.key.static_name().is_some_and(|name| name.starts_with('.')))
                }))
            .then_some(exports)
        }),
        _ => subpath.is_none().then_some(exports),
    };
    let mut candidates = Vec::new();
    if let Some(entry) = entry {
        collect(entry, package_root, mode, conditions, &mut candidates);
    }
    Some(candidates)
}

fn property<'a, 'b>(object: &'b ObjectExpression<'a>, name: &str) -> Option<&'b Expression<'a>> {
    object
        .properties
        .iter()
        .rev()
        .find_map(|entry| match entry {
            ObjectPropertyKind::ObjectProperty(entry)
                if !entry.computed && entry.key.static_name().as_deref() == Some(name) =>
            {
                Some(&entry.value)
            }
            _ => None,
        })
}

fn collect(
    value: &Expression<'_>,
    root: &Path,
    mode: &str,
    conditions: &ReferenceConditions,
    out: &mut Vec<PathBuf>,
) {
    match value {
        Expression::StringLiteral(value) if value.value.starts_with("./") => {
            let target = super::normalize_path_lexically(&root.join(value.value.as_str()));
            if target.starts_with(root) {
                super::push_declaration_entry_candidate(out, target);
            }
        }
        Expression::ArrayExpression(array) => {
            for value in &array.elements {
                if let Some(value) = value.as_expression() {
                    collect(value, root, mode, conditions, out);
                }
            }
        }
        Expression::ObjectExpression(object) => {
            let mut visited = FxHashSet::default();
            for entry in &object.properties {
                let ObjectPropertyKind::ObjectProperty(entry) = entry else {
                    continue;
                };
                let Some(key) = entry.key.static_name().filter(|_| !entry.computed) else {
                    continue;
                };
                if !conditions.contains(key.as_ref(), mode)
                    || !visited.insert(vize_l0::String::from(key.as_ref()))
                {
                    continue;
                }
                // JSON keeps a duplicate key's first position but last value.
                if let Some(value) = property(object, key.as_ref()) {
                    collect(value, root, mode, conditions, out);
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests;
