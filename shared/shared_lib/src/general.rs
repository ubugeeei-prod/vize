//! General utility functions shared across the compiler.

use crate::String;
use phf::phf_set;

pub mod quoted_name;

/// Reserved props that should not be passed to components
pub static RESERVED_PROPS: phf::Set<&'static str> = phf_set! {
    "", "key", "ref", "ref_for", "ref_key",
    "onVnodeBeforeMount", "onVnodeMounted",
    "onVnodeBeforeUpdate", "onVnodeUpdated",
    "onVnodeBeforeUnmount", "onVnodeUnmounted"
};

/// Built-in tags
pub static BUILTIN_TAGS: phf::Set<&'static str> = phf_set! {
    "slot", "component"
};

/// Built-in directives
///
/// `slots` is the plural sibling of `slot`: it carries the object a component
/// spreads into its slots object (`<B v-slots={slots}/>`, the
/// `@vue/babel-plugin-jsx` spelling for slot forwarding, #3467).
/// `vize_atelier_core`'s slot codegen consumes it, so — exactly like `slot` — it
/// must never reach the custom-directive path and compile to a
/// `resolveDirective("slots")` lookup for a directive that does not exist.
pub static BUILTIN_DIRECTIVES: phf::Set<&'static str> = phf_set! {
    "bind", "cloak", "else-if", "else", "for", "html", "if",
    "model", "on", "once", "pre", "show", "slot", "slots", "text", "memo"
};

/// Check if a property name is reserved
#[inline]
pub fn is_reserved_prop(key: &str) -> bool {
    RESERVED_PROPS.contains(key)
}

/// Check if a tag is a built-in tag
#[inline]
pub fn is_builtin_tag(tag: &str) -> bool {
    BUILTIN_TAGS.contains(tag)
}

/// Whether an element's original opening tag has this semantic name.
///
/// Semantic casts retain their full authored span. Inspect at most the name
/// and its delimiter, without parsing or allocating. Empty synthetic spans
/// keep their existing tag-based behavior.
#[inline]
pub fn is_authored_tag(source: &str, span: crate::Span, tag: &str) -> bool {
    if span.is_empty() {
        return true;
    }
    let start = span.start as usize;
    let bytes = source.as_bytes();
    bytes.get(start) == Some(&b'<')
        && bytes.get(start + 1..start + 1 + tag.len()) == Some(tag.as_bytes())
        && bytes
            .get(start + 1 + tag.len())
            .is_some_and(|byte| byte.is_ascii_whitespace() || matches!(byte, b'/' | b'>'))
}

/// Check if a directive is a built-in directive
#[inline]
pub fn is_builtin_directive(name: &str) -> bool {
    BUILTIN_DIRECTIVES.contains(name)
}

/// Check if a key is an event handler (starts with "on" + uppercase letter)
#[inline]
pub fn is_on(key: &str) -> bool {
    // "on" followed by anything but a lowercase ASCII letter.
    matches!(key.as_bytes(), [b'o', b'n', third, ..] if !third.is_ascii_lowercase())
}

/// Check if a key is a native event handler (starts with "on" + lowercase letter)
#[inline]
pub fn is_dom_event_prop(key: &str) -> bool {
    // "on" followed by a lowercase ASCII letter.
    matches!(key.as_bytes(), [b'o', b'n', third, ..] if third.is_ascii_lowercase())
}

/// Check if a key is a model listener (starts with "onUpdate:")
#[inline]
pub fn is_model_listener(key: &str) -> bool {
    key.starts_with("onUpdate:")
}

/// Convert kebab-case to camelCase
/// Example: "foo-bar" -> "fooBar"
#[inline]
pub fn camelize(s: &str) -> String {
    let mut result = String::with_capacity(s.len());
    let mut start = 0;
    for at in memchr::memchr_iter(b'-', s.as_bytes()) {
        if let Some(&next) = s
            .as_bytes()
            .get(at + 1)
            .filter(|next| next.is_ascii_alphanumeric() || **next == b'_')
        {
            // The delimiter and admitted successor are ASCII, so both ends
            // are UTF-8 boundaries. Copy unchanged text without decoding it.
            result.push_str(s.get(start..at).unwrap_or_default());
            result.push(char::from(next.to_ascii_uppercase()));
            start = at + 2;
        }
    }
    result.push_str(s.get(start..).unwrap_or_default());
    result
}

/// Convert camelCase to kebab-case
/// Example: "fooBar" -> "foo-bar"
#[inline]
pub fn hyphenate(s: &str) -> String {
    let mut result = String::with_capacity(s.len() + 4);

    for (i, c) in s.chars().enumerate() {
        if c.is_ascii_uppercase() && i > 0 {
            result.push('-');
            result.push(c.to_ascii_lowercase());
        } else {
            result.push(c);
        }
    }

    result
}

/// Capitalize the first letter
/// Example: "foo" -> "Foo"
#[inline]
pub fn capitalize(s: &str) -> String {
    if s.is_empty() {
        return String::new("");
    }

    let mut chars = s.chars();
    match chars.next() {
        None => String::new(""),
        Some(first) => {
            let mut result = String::with_capacity(s.len());
            result.push(first.to_ascii_uppercase());
            result.push_str(chars.as_str());
            result
        }
    }
}

/// Convert a string to an event handler key
/// Example: "click" -> "onClick"
pub fn to_handler_key(s: &str) -> String {
    let mut chars = s.chars();
    let Some(first) = chars.next() else {
        return String::new("");
    };

    let mut result = String::with_capacity(s.len() + 2);
    result.push_str("on");
    result.push(first.to_ascii_uppercase());
    result.push_str(chars.as_str());
    result
}

/// `on` + `capitalize(camelize(s))`, camelized straight into the key with
/// camelize's own loop instead of through an intermediate string.
pub fn camelized_handler_key(s: &str) -> String {
    let mut key = String::with_capacity(s.len() + 2);
    key.push_str("on");
    let mut start = 0;
    for at in memchr::memchr_iter(b'-', s.as_bytes()) {
        if let Some(&next) = s
            .as_bytes()
            .get(at + 1)
            .filter(|next| next.is_ascii_alphanumeric() || **next == b'_')
        {
            key.push_str(s.get(start..at).unwrap_or_default());
            key.push(char::from(next.to_ascii_uppercase()));
            start = at + 2;
        }
    }
    key.push_str(s.get(start..).unwrap_or_default());
    // capitalize uppercases an ASCII first character only.
    if let Some(first) = key.as_mut_str().get_mut(2..3) {
        first.make_ascii_uppercase();
    }
    key
}

#[cfg(test)]
mod name_case_tests {
    use super::{camelize, camelized_handler_key, capitalize, to_handler_key};

    #[test]
    fn camelized_handler_keys_match_the_two_step_rewrite() {
        for name in [
            "click",
            "event-00",
            "update:modelValue",
            "a--b",
            "-a",
            "a-",
            "",
            "é-x",
        ] {
            let mut expected = crate::String::from("on");
            expected.push_str(&capitalize(&camelize(name)));
            assert_eq!(camelized_handler_key(name), expected, "{name}");
        }
    }

    fn scalar_camelize(source: &str) -> std::string::String {
        let mut result = std::string::String::new();
        let mut characters = source.chars().peekable();
        while let Some(character) = characters.next() {
            if character == '-'
                && characters
                    .peek()
                    .is_some_and(|next| next.is_ascii_alphanumeric() || *next == '_')
            {
                if let Some(next) = characters.next() {
                    result.push(next.to_ascii_uppercase());
                }
            } else {
                result.push(character);
            }
        }
        result
    }

    fn scalar_capitalize(source: &str) -> std::string::String {
        source
            .chars()
            .enumerate()
            .map(|(at, character)| {
                if at == 0 {
                    character.to_ascii_uppercase()
                } else {
                    character
                }
            })
            .collect()
    }

    fn check(source: &str) {
        assert_eq!(camelize(source), scalar_camelize(source), "{source:?}");
        let capitalized = scalar_capitalize(source);
        assert_eq!(capitalize(source), capitalized, "{source:?}");
        let handler = if source.is_empty() {
            std::string::String::new()
        } else {
            ["on", capitalized.as_str()].concat()
        };
        assert_eq!(to_handler_key(source), handler, "{source:?}");
    }

    fn walk(source: &mut std::string::String, depth: usize) {
        check(source);
        if depth == 0 {
            return;
        }
        for character in [
            'a', 'Z', '-', '_', '0', '.', '\0', '\n', 'é', '雪', '😀', '\u{301}',
        ] {
            source.push(character);
            walk(source, depth - 1);
            source.pop();
        }
    }

    #[test]
    fn short_names_match_scalar_transformations() {
        walk(&mut std::string::String::new(), 4);
    }

    #[test]
    fn names_cross_inline_heap_and_vector_boundaries() {
        for length in [
            0, 1, 15, 16, 17, 22, 23, 24, 31, 32, 33, 63, 64, 65, 255, 256, 4096,
        ] {
            for unit in ["a", "é", "😀", "-", "a-", "-a", "-0", "-_", "-é", "--Z"] {
                let source = unit.repeat(length);
                check(&source);
                check(&["雪", source.as_str(), "-😀_tail-"].concat());
            }
        }
    }
}

/// Get the modifiers prop name for v-model
pub fn get_modifier_prop_name(name: &str) -> String {
    let base = if name == "modelValue" || name == "model-value" {
        "model"
    } else {
        name
    };

    let suffix = if name == "model" { "$" } else { "" };

    crate::cstr!("{base}Modifiers{suffix}")
}

/// Check if a string is a valid JavaScript identifier
pub fn is_simple_identifier(s: &str) -> bool {
    if s.is_empty() {
        return false;
    }

    let mut chars = s.chars();

    // First character must be letter, underscore, or $
    match chars.next() {
        Some(c) if c.is_alphabetic() || c == '_' || c == '$' => {}
        _ => return false,
    }

    // Rest must be alphanumeric, underscore, or $
    chars.all(|c| c.is_alphanumeric() || c == '_' || c == '$')
}

/// Remove a generated `_ctx.` prefix only when the full property name is
/// a local binding. A local such as `item` cannot claim `_ctx.itemLabelKey`.
pub fn strip_ctx_prefix_for_locals(content: &str, is_local: impl Fn(&str) -> bool) -> String {
    const PREFIX: &str = "_ctx.";
    let mut result = String::with_capacity(content.len());
    let mut cursor = 0;
    for (start, _) in content.match_indices(PREFIX) {
        // `my_ctx.item` and `obj._ctx.item` are not the generated prefix.
        let head = content.get(..start).unwrap_or_default();
        if head
            .chars()
            .next_back()
            .is_some_and(|ch| ch == '.' || oxc_syntax::identifier::is_identifier_part(ch))
        {
            continue;
        }
        let name_at = start + PREFIX.len();
        let tail = content.get(name_at..).unwrap_or_default();
        let name_len = tail
            .char_indices()
            .find(|&(_, ch)| !oxc_syntax::identifier::is_identifier_part(ch))
            .map_or(tail.len(), |(offset, _)| offset);
        let name = tail.get(..name_len).unwrap_or_default();
        if !name.is_empty() && is_local(name) {
            result.push_str(content.get(cursor..start).unwrap_or_default());
            cursor = name_at;
        }
    }
    result.push_str(content.get(cursor..).unwrap_or_default());
    result
}

/// Generate a props access expression
pub fn gen_props_access_exp(name: &str) -> String {
    if is_simple_identifier(name) {
        let mut result = String::with_capacity("__props.".len() + name.len());
        result.push_str("__props.");
        result.push_str(name);
        result
    } else {
        let mut result = String::with_capacity("__props[]".len() + name.len() + 2);
        result.push_str("__props[");
        push_json_string_literal(&mut result, name);
        result.push(']');
        result
    }
}

#[inline]
fn push_hex_digit(out: &mut String, value: u8) {
    if let Some(digit) = char::from_digit(u32::from(value & 0xF), 16) {
        out.push(digit);
    }
}

fn push_json_string_literal(out: &mut String, value: &str) {
    out.push('"');
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{08}' => out.push_str("\\b"),
            '\u{0c}' => out.push_str("\\f"),
            ch if (ch as u32) < 0x20 => {
                let byte = ch as u8;
                out.push_str("\\u00");
                push_hex_digit(out, byte >> 4);
                push_hex_digit(out, byte & 0x0f);
            }
            ch => out.push(ch),
        }
    }
    out.push('"');
}

/// Check if a tag can have its value set directly
pub fn can_set_value_directly(tag_name: &str) -> bool {
    tag_name != "PROGRESS" && !tag_name.contains('-')
}

#[cfg(test)]
mod tests {
    use super::{
        camelize, capitalize, gen_props_access_exp, hyphenate, is_on, is_simple_identifier,
        strip_ctx_prefix_for_locals, to_handler_key,
    };

    #[test]
    fn test_is_on() {
        assert!(is_on("onClick"));
        assert!(is_on("onUpdate"));
        assert!(!is_on("onclick"));
        assert!(!is_on("on"));
    }

    #[test]
    fn test_camelize() {
        assert_eq!(camelize("foo-bar"), "fooBar");
        assert_eq!(camelize("foo-bar-baz"), "fooBarBaz");
        assert_eq!(camelize("foo"), "foo");
        assert_eq!(camelize("foo-"), "foo-");
        assert_eq!(camelize("a--b"), "a-B");
        assert_eq!(camelize("foo-.bar"), "foo-.bar");
        assert_eq!(camelize("-foo"), "Foo");
    }

    #[test]
    fn test_hyphenate() {
        assert_eq!(hyphenate("fooBar"), "foo-bar");
        assert_eq!(hyphenate("fooBarBaz"), "foo-bar-baz");
        assert_eq!(hyphenate("foo"), "foo");
    }

    #[test]
    fn test_capitalize() {
        assert_eq!(capitalize("foo"), "Foo");
        assert_eq!(capitalize(""), "");
        assert_eq!(capitalize("Foo"), "Foo");
    }

    #[test]
    fn test_to_handler_key() {
        assert_eq!(to_handler_key("click"), "onClick");
        assert_eq!(to_handler_key("update"), "onUpdate");
        assert_eq!(to_handler_key(""), "");
    }

    #[test]
    fn test_is_simple_identifier() {
        assert!(is_simple_identifier("foo"));
        assert!(is_simple_identifier("_foo"));
        assert!(is_simple_identifier("$foo"));
        assert!(is_simple_identifier("foo123"));
        assert!(!is_simple_identifier("123foo"));
        assert!(!is_simple_identifier("foo-bar"));
        assert!(!is_simple_identifier(""));
    }

    #[test]
    fn slot_locals_strip_only_complete_identifier_names() {
        assert_eq!(
            strip_ctx_prefix_for_locals(
                "_ctx.item[_ctx.itemLabelKey] + _ctx.item_ + _ctx.item$ + _ctx.item1 + _ctx.item雪 + _ctx.item\u{0301} + _ctx.値",
                |name| matches!(name, "item" | "値")
            ),
            "item[_ctx.itemLabelKey] + _ctx.item_ + _ctx.item$ + _ctx.item1 + _ctx.item雪 + _ctx.item\u{0301} + 値"
        );
        assert_eq!(
            strip_ctx_prefix_for_locals("my_ctx.item + obj._ctx.item + (_ctx.item)", |name| {
                name == "item"
            }),
            "my_ctx.item + obj._ctx.item + (item)"
        );
    }

    #[test]
    fn test_gen_props_access_exp_escapes_keys() {
        assert_eq!(gen_props_access_exp("foo"), "__props.foo");
        assert_eq!(gen_props_access_exp("foo-bar"), "__props[\"foo-bar\"]");
        assert_eq!(
            gen_props_access_exp("quote\"slash\\line\n"),
            "__props[\"quote\\\"slash\\\\line\\n\"]"
        );
    }
}
