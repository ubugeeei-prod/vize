//! The names a component's generated types print under.
//!
//! TypeScript prints a type by the alias that declares it, so a diagnostic
//! that reaches a component's instance or its component value names that
//! alias. Both are named after the component as its user knows it, its file:
//! `Child.vue` declares `ChildInstance` and `ChildComponent`, and a message
//! reads "Property 'hide' does not exist on type 'ChildInstance'".
//!
//! A projection without a file keeps the historical spelling. A name the
//! projection already spells anywhere, authored or generated, would shadow
//! that binding, so the next candidate is taken instead.

use vize_carton::{String, cstr};

/// The instance alias spelling of a projection without a file.
pub(crate) const UNNAMED_INSTANCE: &str = "$ComponentInstance";

/// `Child.vue` → `Child`; `my-button.vue` → `MyButton`; `[id].vue` → `Id`.
/// ASCII letters and digits only, so every result is a plain identifier; a
/// stem with none reads as `Vue`, and one that starts with a digit gets
/// `Vue` before it.
pub(crate) fn component_base(stem: &str) -> String {
    let mut base = String::with_capacity(stem.len() + 3);
    let mut word_start = true;
    for byte in stem.bytes() {
        if byte.is_ascii_alphanumeric() {
            if base.is_empty() && byte.is_ascii_digit() {
                base.push_str("Vue");
            }
            base.push(char::from(if word_start {
                byte.to_ascii_uppercase()
            } else {
                byte
            }));
            word_start = false;
        } else {
            word_start = true;
        }
    }
    if base.is_empty() {
        base.push_str("Vue");
    }
    base
}

/// The first of `{base}{suffix}`, `{base}Vue{suffix}` and then
/// `{base}{suffix}_…` that `source` does not spell as a whole identifier.
pub(crate) fn fresh_display_name(source: &str, base: &str, suffix: &str) -> String {
    let mut name = cstr!("{base}{suffix}");
    if !spells_identifier(source, &name) {
        return name;
    }
    name = cstr!("{base}Vue{suffix}");
    while spells_identifier(source, &name) {
        name.push('_');
    }
    name
}

/// The name a component exports its slots contract under.
const PUBLIC_SLOTS: &str = "Slots";

/// Name the slots contract of a projection of `stem`'s file by the name the
/// component already exports it under, `Slots`. When the SFC binds `Slots`
/// itself (`import type { Slots } from 'vue'`), the contract is named after
/// the file instead (`Child.vue` → `ChildSlots`). Without a file it keeps
/// the `$Slots` spelling.
pub(crate) fn name_slots(stem: Option<&str>, summary: &vize_croquis::Croquis) {
    name_slots_with(stem, |name| {
        crate::virtual_ts::helpers::hygiene::authored_binding(summary, name)
    });
}

/// Name the props a component resolves on top of the `Props` its own module
/// declares (models, defaults or setup-scoped props joined to it) after its
/// file: `Child.vue` → `ChildProps`, or `ChildVueProps` (then `_`-suffixed)
/// when the SFC binds that name. Called only where that alias is declared;
/// a projection without a file keeps the `$ResolvedProps` spelling.
pub(crate) fn name_resolved_props(summary: &vize_croquis::Croquis) {
    super::CURRENT.with_borrow_mut(|projection| {
        if let (Some(stem), None) = &projection.file {
            let name = file_named(&component_base(stem), "Props", |name| {
                crate::virtual_ts::helpers::hygiene::authored_binding(summary, name)
            });
            projection.file.1 = Some(name);
        }
    });
}

/// The spelling a file gave `base` in this projection, if any.
pub(super) fn spelling<'a>(projection: &'a super::Projection, base: &str) -> Option<&'a String> {
    match base {
        super::SLOTS => projection.slots.as_ref(),
        RESOLVED_PROPS => projection.file.1.as_ref(),
        _ => None,
    }
}

/// The resolved props alias spelling of a projection without a file.
const RESOLVED_PROPS: &str = "$ResolvedProps";

/// `{base}{suffix}`, or `{base}Vue{suffix}` and then `_` suffixes while
/// `bound` reports the SFC binds the candidate.
fn file_named(base: &str, suffix: &str, bound: impl Fn(&str) -> bool) -> String {
    let mut name = cstr!("{base}{suffix}");
    if bound(&name) {
        name = cstr!("{base}Vue{suffix}");
        while bound(&name) {
            name.push('_');
        }
    }
    name
}

/// [`name_slots`] over whichever names `bound` reports the SFC binds.
pub(super) fn name_slots_with(stem: Option<&str>, bound: impl Fn(&str) -> bool) {
    let Some(stem) = stem else {
        return;
    };
    super::CURRENT.with_borrow_mut(|projection| projection.file.0 = Some(String::from(stem)));
    if !bound(PUBLIC_SLOTS) {
        return super::set_slots(String::const_new(PUBLIC_SLOTS));
    }
    super::set_slots(file_named(&component_base(stem), "Slots", bound));
}

/// The instance alias for a projection of `stem`'s file.
pub(crate) fn instance_name(source: &str, stem: Option<&str>) -> String {
    match stem {
        Some(stem) => fresh_display_name(source, &component_base(stem), "Instance"),
        None => String::const_new(UNNAMED_INSTANCE),
    }
}

/// `name` as a whole identifier, spelled plainly or with Unicode escapes
/// (`Child\u0049nstance` declares `ChildInstance`). A projection is long, so
/// the scan uses memchr's SIMD finder; escapes are decoded only in the rare
/// source that has one.
pub(crate) fn spells_identifier(source: &str, name: &str) -> bool {
    let bytes = source.as_bytes();
    let boundary = |byte: &u8| !byte.is_ascii_alphanumeric() && !matches!(byte, b'_' | b'$');
    memchr::memmem::find_iter(bytes, name.as_bytes()).any(|start| {
        start
            .checked_sub(1)
            .and_then(|before| bytes.get(before))
            .is_none_or(boundary)
            && bytes.get(start + name.len()).is_none_or(boundary)
    }) || (memchr::memmem::find(bytes, b"\\u").is_some() && spells_escaped(source, name))
}

/// Whether an identifier written with a `\uXXXX` or `\u{X}` escape decodes to
/// `name`. Every identifier-like run counts, so one in a string or comment
/// only makes the choice more cautious.
fn spells_escaped(source: &str, name: &str) -> bool {
    let mut decoded = String::default();
    let mut escaped = false;
    let mut chars = source.chars().peekable();
    loop {
        let next = chars.peek().copied();
        match next {
            Some('\\') => {
                chars.next();
                if chars.next_if_eq(&'u').is_none() {
                    escaped = false;
                    decoded.clear();
                    continue;
                }
                let mut code = String::default();
                if chars.next_if_eq(&'{').is_some() {
                    while let Some(digit) = chars.next_if(|c| c.is_ascii_hexdigit()) {
                        code.push(digit);
                    }
                    chars.next_if_eq(&'}');
                } else {
                    while code.len() < 4 {
                        let Some(digit) = chars.next_if(|c| c.is_ascii_hexdigit()) else {
                            break;
                        };
                        code.push(digit);
                    }
                }
                match u32::from_str_radix(&code, 16).ok().and_then(char::from_u32) {
                    Some(character) => {
                        decoded.push(character);
                        escaped = true;
                    }
                    None => {
                        escaped = false;
                        decoded.clear();
                    }
                }
            }
            Some(character) if character.is_alphanumeric() || matches!(character, '_' | '$') => {
                chars.next();
                decoded.push(character);
            }
            _ => {
                if escaped && decoded == name {
                    return true;
                }
                escaped = false;
                decoded.clear();
                if chars.next().is_none() {
                    return false;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{component_base, fresh_display_name, instance_name};

    #[test]
    fn the_base_is_the_file_stem_in_pascal_case() {
        for (stem, base) in [
            ("Child", "Child"),
            ("my-button", "MyButton"),
            ("my_button", "MyButton"),
            ("myButton", "MyButton"),
            ("[id]", "Id"),
            ("[...slug]", "Slug"),
            ("index", "Index"),
            ("404", "Vue404"),
            ("日本語", "Vue"),
            ("", "Vue"),
        ] {
            assert_eq!(component_base(stem), base, "{stem}");
        }
    }

    #[test]
    fn a_spelled_name_takes_the_next_candidate() {
        assert_eq!(instance_name("type X = 1;", Some("Child")), "ChildInstance");
        assert_eq!(
            instance_name("const ChildInstance = 1;", Some("Child")),
            "ChildVueInstance"
        );
        assert_eq!(
            fresh_display_name("ChildInstance ChildVueInstance", "Child", "Instance"),
            "ChildVueInstance_"
        );
        assert_eq!(
            instance_name("type MyChildInstance = $ChildInstance;", Some("Child")),
            "ChildInstance"
        );
        assert_eq!(instance_name("", None), "$ComponentInstance");
    }

    #[test]
    fn an_escaped_spelling_counts_as_the_name_it_declares() {
        for source in [
            "export type Child\\u0049nstance = { authored: true };",
            "export type Child\\u{49}nstance = 1;",
            "type \\u0043hildInstance=1",
        ] {
            assert_eq!(
                instance_name(source, Some("Child")),
                "ChildVueInstance",
                "{source}"
            );
        }
        for source in [
            "type Child\\u0049nstanceX = 1;",
            "const x = '\\n'; type ChildVue = 1;",
            "type Other\\u0049nstance = 1;",
        ] {
            assert_eq!(
                instance_name(source, Some("Child")),
                "ChildInstance",
                "{source}"
            );
        }
    }
}
