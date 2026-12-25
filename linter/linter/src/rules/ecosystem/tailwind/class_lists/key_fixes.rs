//! Safe normalization of quoted class-map keys.
//!
//! Whitespace normalization and duplicate removal preserve a key's class set.
//! Comparing that set with every sibling also catches collisions created by
//! several independently selected edits. Unknown computed/spread keys decline
//! fixes; diagnostics still keep their authored ranges.

use oxc_ast::ast::{ObjectExpression, ObjectPropertyKind, PropertyKey};

pub(super) fn normalization_fix_safe(object: &ObjectExpression<'_>, index: usize) -> bool {
    let Some(ObjectPropertyKind::ObjectProperty(property)) = object.properties.get(index) else {
        return false;
    };
    let Some(key) = property.key.static_name() else {
        return false;
    };
    let classes = class_set(&key);
    // A quoted `__proto__` key is a prototype setter, not an own property.
    // Normalizing spaces/duplicates must never create that special spelling.
    if classes == ["__proto__"] {
        return false;
    }
    object.properties.iter().enumerate().all(|(other, entry)| {
        if other == index {
            return true;
        }
        let ObjectPropertyKind::ObjectProperty(sibling) = entry else {
            return false;
        };
        if sibling.computed
            && !matches!(
                sibling.key,
                PropertyKey::StringLiteral(_) | PropertyKey::NumericLiteral(_)
            )
        {
            return false;
        }
        sibling
            .key
            .static_name()
            .is_some_and(|key| classes != class_set(&key))
    })
}

fn class_set(key: &str) -> Vec<&str> {
    let mut classes = key.split_ascii_whitespace().collect::<Vec<_>>();
    classes.sort_unstable();
    classes.dedup();
    classes
}
