//! Check the byte-oriented paths against independent scalar definitions.
use super::{camelize, capitalize, to_handler_key};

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
        format!("on{capitalized}")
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
            check(&format!("雪{source}-😀_tail-"));
        }
    }
}
