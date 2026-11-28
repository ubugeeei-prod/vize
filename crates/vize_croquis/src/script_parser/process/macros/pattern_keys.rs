//! The keys a destructuring pattern reads from its source object.

use oxc_ast::ast::{ObjectPattern, PropertyKey};
use vize_carton::CompactString;

use super::super::bindings::get_binding_pattern_name;

/// The name an identifier or string key reads from the source object.
pub(super) fn pattern_key_name(key: &PropertyKey<'_>) -> Option<CompactString> {
    match key {
        PropertyKey::StaticIdentifier(id) => Some(CompactString::new(id.name.as_str())),
        PropertyKey::StringLiteral(s) | PropertyKey::StaticStringLiteral(s) => {
            Some(crate::js_str::string_literal_value(s))
        }
        _ => None,
    }
}

pub(super) fn collect_object_pattern_keys(obj: &ObjectPattern<'_>) -> Vec<CompactString> {
    let mut keys = Vec::new();

    for prop in obj.properties.iter() {
        if let Some(key_name) = pattern_key_name(&prop.key) {
            keys.push(key_name);
        } else if let Some(name) = get_binding_pattern_name(&prop.value) {
            keys.push(CompactString::new(&name));
        }
    }

    if obj.rest.is_some() {
        keys.push(CompactString::new("(rest)"));
    }

    keys
}
