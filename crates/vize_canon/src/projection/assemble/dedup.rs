//! Collapsing duplicate authored diagnostics.

use vize_carton::{FxHashSet, String};

use super::AssembledDiagnostic;

/// Identity of an authored diagnostic within one file: after projection,
/// distinct generated positions collapse onto one authored position (a
/// template binding read by the expression statement and by an undefined-name
/// check, a prop checked by its annotation and by the props literal), and the
/// checker reports the same finding at each (#1389). Severity is part of the
/// key so a genuine error+hint pair on one span survives.
type DiagnosticKey = (usize, Option<u32>, String, Option<u8>);

fn key<P>(diagnostic: &AssembledDiagnostic<P>) -> DiagnosticKey {
    (
        diagnostic.start,
        diagnostic.code,
        diagnostic.message.clone(),
        diagnostic.severity,
    )
}

/// Drop duplicates, keeping first-seen order.
///
/// One binding with a literal value is checked twice — by the per-prop
/// annotation and by the whole-props object literal — and TypeScript renders
/// the same complaint differently at the two sites: the annotation keeps the
/// literal (`Type '123' is not assignable …`) while object-property
/// elaboration widens the fresh literal (`Type 'number' is not assignable …`).
/// `vue-tsc` reports the widened form once, so when both spellings of one
/// complaint land on one span only the widened one survives (#4966).
pub(super) fn dedup<P>(diagnostics: Vec<AssembledDiagnostic<P>>) -> Vec<AssembledDiagnostic<P>> {
    let mut seen = FxHashSet::default();
    let mut deduped = Vec::with_capacity(diagnostics.len());
    for diagnostic in diagnostics {
        if seen.insert(key(&diagnostic)) {
            deduped.push(diagnostic);
        }
    }
    deduped.retain(|diagnostic| {
        widen_leading_literal_type(&diagnostic.message).is_none_or(|widened| {
            let mut key = key(diagnostic);
            key.2 = widened;
            !seen.contains(&key)
        })
    });
    deduped
}

/// The message with its leading `Type '<literal>'` widened to the literal's
/// primitive, including a single boolean property in a class object.
pub fn widen_leading_literal_type(message: &str) -> Option<String> {
    const PREFIX: &str = "Type '";
    const NEEDLE: &str = "' is not assignable to ";
    let rest = message.strip_prefix(PREFIX)?;
    let (literal, after) = rest.split_once(NEEDLE)?;
    let mut normalized = String::from(PREFIX);
    if let Some(widened) = widened_primitive_name(literal) {
        normalized.push_str(widened);
    } else {
        // An object binding such as :class="{ active: flag }" can also
        // retain a literal in one check and widen it in the other. Only
        // compare a single plain property. The full target and remaining
        // message still have to match at the same authored position.
        let member = literal.strip_prefix("{ ")?.strip_suffix("; }")?;
        let (name, value) = member.split_once(": ")?;
        if name.is_empty()
            || !name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'$'))
        {
            return None;
        }
        if !matches!(value, "true" | "false") {
            return None;
        }
        normalized.push_str("{ ");
        normalized.push_str(name);
        normalized.push_str(": boolean; }");
    }
    normalized.push_str(NEEDLE);
    normalized.push_str(after);
    Some(normalized)
}

fn widened_primitive_name(rendered: &str) -> Option<&'static str> {
    if rendered.len() >= 2 && rendered.starts_with('"') && rendered.ends_with('"') {
        return Some("string");
    }
    match rendered {
        "true" | "false" => Some("boolean"),
        _ if rendered.strip_suffix('n').is_some_and(|digits| {
            !digits.is_empty() && digits.chars().all(|ch| ch.is_ascii_digit() || ch == '-')
        }) =>
        {
            Some("bigint")
        }
        _ if rendered.parse::<f64>().is_ok() => Some("number"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::widen_leading_literal_type;

    #[test]
    fn a_single_boolean_member_keeps_its_name_and_entire_target() {
        let message = "Type '{ active: false; }' is not assignable to type 'string'.";
        assert_eq!(
            widen_leading_literal_type(message).as_deref(),
            Some("Type '{ active: boolean; }' is not assignable to type 'string'.")
        );
        for other in [
            "active: true; other: false",
            "active: boolean",
            "active: 1",
            "nested: { active: true; }",
        ] {
            assert!(widen_leading_literal_type(&message.replace("active: false", other)).is_none());
        }
    }
}
