use vize_shared_lib::String as CompactString;

pub(super) fn is_synthetic_content_mapper_identifier(text: &str) -> bool {
    text.starts_with("__vize_prop_check_")
}

/// Where `original` first occurs in `generated`. Most spans project their
/// authored text unchanged, at the start of the generated range, so a prefix
/// compare answers before a substring searcher is built for the needle.
pub(super) fn verbatim_offset(generated: &str, original: &str) -> Option<usize> {
    if generated.as_bytes().starts_with(original.as_bytes()) {
        return Some(0);
    }
    memchr::memmem::find(generated.as_bytes(), original.as_bytes())
}

/// Property navigation (`foo-bar` → `fooBar`) is an alias. A shorthand value
/// or public-instance read stays an atom so the diagnostic names the binding
/// (`ariaLabelledby`), not the authored attribute.
pub(super) fn span_kind(
    generated_file: &str,
    generated_range: std::ops::Range<usize>,
    original: &str,
) -> super::ContentMapperSpanKind {
    let generated = generated_file.get(generated_range.clone()).unwrap_or("");
    let binding = generated_file
        .get(..generated_range.start)
        .is_some_and(|prefix| {
            prefix.ends_with("__vize_public_instance.")
                || prefix.ends_with("void (")
                || prefix.ends_with("= (")
        });
    if !binding && is_alias_projection(generated, original) {
        super::ContentMapperSpanKind::Alias
    } else {
        super::ContentMapperSpanKind::Atom
    }
}

pub(super) fn is_alias_projection(generated: &str, original: &str) -> bool {
    let generated_name = unquoted_ts_string(generated);
    let original_name = unquoted_ts_string(original);
    if !is_vue_name_projection(generated_name) || !is_vue_name_projection(original_name) {
        return false;
    }
    if generated_name == original_name {
        return generated != original;
    }
    if original_name == "v-model" && generated_name == "modelValue" {
        return true;
    }
    if original_name.contains('-') && !original_name.ends_with('-') {
        let camel = vue_template_camelize(original_name);
        if generated_name == camel || generated_name == vize_shared_lib::capitalize(&camel) {
            return true;
        }
    }
    generated_name.strip_prefix("update:") == Some(original_name)
}

fn unquoted_ts_string(text: &str) -> &str {
    if let [first @ (b'\'' | b'"' | b'`'), .., last] = text.as_bytes()
        && first == last
    {
        text.get(1..text.len() - 1).unwrap_or(text)
    } else {
        text
    }
}

fn is_vue_name_projection(text: &str) -> bool {
    !text.is_empty()
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'$' | b'-' | b':'))
}

fn vue_template_camelize(text: &str) -> CompactString {
    let mut result = CompactString::with_capacity(text.len());
    let mut capitalize_next = false;
    for character in text.chars() {
        if character == '-' {
            capitalize_next = true;
        } else if capitalize_next {
            result.push(character.to_ascii_uppercase());
            capitalize_next = false;
        } else {
            result.push(character);
        }
    }
    result
}

/// A captured v-model target has a real binding, a synthetic property
/// and the enclosing cast. Even if the binding is named `value` (or
/// `val`), the property belongs to Ref, never to the authored symbol.
pub(super) fn push_sub_spans(
    result: &mut Vec<super::SpanCandidate>,
    source: &str,
    generated: &str,
    mapping: &super::VizeMapping,
    diagnostic_ranges: &mut Vec<std::ops::Range<usize>>,
) {
    let property = match mapping.sub_spans.as_slice() {
        [binding, alias, target]
            if binding.src_range == alias.src_range
                && binding.gen_range.end < alias.gen_range.start
                && target.gen_range.end == alias.gen_range.end
                && target.gen_range.start < binding.gen_range.start
                && generated.get(alias.gen_range.clone()) == Some("value") =>
        {
            Some(&alias.gen_range)
        }
        _ => None,
    };
    for span in &mapping.sub_spans {
        if property == Some(&span.gen_range) {
            diagnostic_ranges.push(span.gen_range.clone());
            result.push(super::SpanCandidate {
                generated: span.gen_range.clone(),
                original: span.src_range.clone(),
                kind: super::ContentMapperSpanKind::Atom,
            });
        } else {
            result.extend(super::candidate(
                source,
                generated,
                span.gen_range.clone(),
                span.src_range.clone(),
            ));
        }
    }
}
