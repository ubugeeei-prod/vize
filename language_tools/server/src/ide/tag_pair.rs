//! Resolve the open/close tag-name pair of the element under a cursor.
//!
//! Shared by `textDocument/linkedEditingRange` and
//! `textDocument/documentHighlight`: both answer "which tag names belong to the
//! element the caret is on?", and both are wrong in a way the user cannot see
//! when the answer is approximated. A document-wide name scan looks plausible
//! in a screenshot and is useless in a template with many `<div>`s, so the
//! nesting is modelled with a stack rather than matched by name.
//!
//! The caller supplies the byte region that is safe to read as markup (see
//! [`super::sfc_region`]); this module never decides that on its own, because
//! scanning a `<script>` body as markup makes `a < b` look like a tag.

/// Tag-name byte spans of the element under the cursor, in ascending document
/// order.
pub(crate) struct TagNames {
    /// The name the cursor is on, or the open-tag name when the pair resolved.
    pub(crate) first: (usize, usize),
    /// The counterpart name. `None` for a self-closing element, a void element
    /// (`<br>`, `<img>`), an open tag that is never closed, and a close tag
    /// with no open tag — none of which have a second name to keep in sync.
    pub(crate) second: Option<(usize, usize)>,
}

/// An element whose start tag has been seen but whose close tag has not.
#[derive(Clone, Copy)]
struct OpenTag<'a> {
    name: &'a str,
    name_span: (usize, usize),
}

/// Resolve the tag names of the element whose name `offset` sits on.
///
/// Returns `None` when the cursor is not on a tag name at all.
pub(crate) fn names_at(content: &str, region: (usize, usize), offset: usize) -> Option<TagNames> {
    let (region_start, region_end) = region;
    let bytes = content.as_bytes();
    let mut stack: Vec<OpenTag<'_>> = Vec::new();
    // Set when the cursor's own open tag is pushed. If the scan ends without
    // ever matching it, the element is unclosed and has a single name.
    let mut unclosed: Option<(usize, usize)> = None;
    let mut cursor = region_start;

    while cursor < region_end {
        if bytes.get(cursor) != Some(&b'<') {
            cursor += 1;
            continue;
        }

        let rest = content.get(cursor..region_end)?;
        if rest.starts_with("<!--") {
            cursor = rest
                .find("-->")
                .map_or(region_end, |relative| cursor + relative + 3);
            continue;
        }

        if bytes.get(cursor + 1) == Some(&b'/') {
            let name_start = cursor + 2;
            let name_end = tag_name_end(bytes, name_start, region_end);
            if name_end == name_start {
                // `</` with no name yet: a zero-width span the cursor would
                // "sit on", which must not become a zero-width highlight.
                cursor = rest
                    .find('>')
                    .map_or(region_end, |relative| cursor + relative + 1);
                continue;
            }
            let close_span = (name_start, name_end);
            let name = content.get(name_start..name_end)?;

            // `rposition` recovers from unclosed inner elements: the nearest
            // matching open tag wins.
            if let Some(index) = stack.iter().rposition(|open| open.name == name) {
                let open = stack.get(index).copied()?;
                stack.truncate(index);
                if contains(open.name_span, offset) || contains(close_span, offset) {
                    return Some(TagNames {
                        first: open.name_span,
                        second: Some(close_span),
                    });
                }
            } else if contains(close_span, offset) {
                // A close tag with no open tag: still a tag name, but nothing
                // is paired with it.
                return Some(TagNames {
                    first: close_span,
                    second: None,
                });
            }

            cursor = rest
                .find('>')
                .map_or(region_end, |relative| cursor + relative + 1);
            continue;
        }

        let name_start = cursor + 1;
        let name_end = tag_name_end(bytes, name_start, region_end);
        if name_end == name_start {
            cursor += 1;
            continue;
        }

        let name = content.get(name_start..name_end)?;
        let name_span = (name_start, name_end);
        // A start tag with no `>` is a name being typed (or a stray `<`): no tag
        // in the rest of the region can close either, so stop instead of
        // discarding the pair or unclosed name already resolved.
        let Some(tag_end) = start_tag_end(content, cursor, region_end) else {
            if contains(name_span, offset) {
                return Some(TagNames {
                    first: name_span,
                    second: None,
                });
            }
            break;
        };
        let self_closing = content
            .get(..tag_end - 1)
            .is_some_and(|head| head.trim_end().ends_with('/'));
        if self_closing || vize_shared_lib::is_void_tag(name) {
            if contains(name_span, offset) {
                return Some(TagNames {
                    first: name_span,
                    second: None,
                });
            }
        } else {
            if contains(name_span, offset) {
                unclosed = Some(name_span);
            }
            stack.push(OpenTag { name, name_span });
        }
        cursor = tag_end;
    }

    unclosed.map(|name_span| TagNames {
        first: name_span,
        second: None,
    })
}

/// The cursor counts as "on" a name when it is anywhere inside it, including the
/// position immediately after the last character — that is where an editor
/// leaves the caret while the user is typing the name.
#[inline]
fn contains(span: (usize, usize), offset: usize) -> bool {
    span.0 <= offset && offset <= span.1
}

fn tag_name_end(bytes: &[u8], name_start: usize, limit: usize) -> usize {
    name_start
        + bytes.get(name_start..limit).map_or(0, |name| {
            name.iter()
                .take_while(|byte| {
                    byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b':')
                })
                .count()
        })
}

/// Byte offset just past the `>` that closes the start tag at `tag_start`.
fn start_tag_end(content: &str, tag_start: usize, limit: usize) -> Option<usize> {
    let mut quote: Option<u8> = None;

    for (cursor, &byte) in content
        .as_bytes()
        .iter()
        .enumerate()
        .take(limit)
        .skip(tag_start + 1)
    {
        match quote {
            Some(open) if byte == open => quote = None,
            Some(_) => {}
            None if byte == b'"' || byte == b'\'' => quote = Some(byte),
            None if byte == b'>' => return Some(cursor + 1),
            None => {}
        }
    }

    None
}

#[cfg(test)]
mod tests {
    #![expect(clippy::string_slice, reason = "tests assert by panicking")]
    use super::names_at;

    /// Resolve the names at the caret marked with `|` and render them back into the
    /// input with `[...]` around each resolved span, so a table of cases reads as
    /// the markup the editor would highlight.
    fn resolved(marked: &str) -> Option<String> {
        let offset = marked
            .find('|')
            .expect("test input marks the caret with `|`");
        let content = marked.replace('|', "");
        let names = names_at(&content, (0, content.len()), offset)?;

        let mut rendered = String::with_capacity(content.len() + 4);
        let mut cursor = 0;
        for (start, end) in [Some(names.first), names.second].into_iter().flatten() {
            rendered.push_str(&content[cursor..start]);
            rendered.push('[');
            rendered.push_str(&content[start..end]);
            rendered.push(']');
            cursor = end;
        }
        rendered.push_str(&content[cursor..]);
        Some(rendered)
    }

    #[test]
    fn resolves_pairs_and_recovers_from_malformed_markup() {
        let cases = [
            // The pair resolves from either side of the element.
            ("<di|v>x</div>", Some("<[div]>x</[div]>")),
            ("<div>x</di|v>", Some("<[div]>x</[div]>")),
            // Nesting is resolved by stack depth, never by name.
            (
                "<div><di|v>x</div></div>",
                Some("<div><[div]>x</[div]></div>"),
            ),
            // An unclosed inner element does not hide the enclosing pair.
            ("<di|v><span>x</div>", Some("<[div]><span>x</[div]>")),
            // Elements with no second name to keep in sync.
            ("<b|r>", Some("<[br]>")),
            ("<di|v />", Some("<[div] />")),
            ("<di|v>x", Some("<[div]>x")),
            ("x</di|v>", Some("x</[div]>")),
            // Comments are text, not markup.
            (
                "<!-- <div> --><di|v>x</div>",
                Some("<!-- <div> --><[div]>x</[div]>"),
            ),
            // An unterminated start tag keeps its own name ...
            ("<div>x</div><sp|a", Some("<div>x</div><[spa]")),
            // ... and never discards what was already resolved before it.
            ("<di|v>x<spa", Some("<[div]>x<spa")),
            ("<di|v>x</div><spa", Some("<[div]>x</[div]><spa")),
            // A bare `<` in text is not a tag, with or without a `>` after it.
            ("<di|v>a < b</div>", Some("<[div]>a < b</[div]>")),
            ("<di|v>x</div>a < b", Some("<[div]>x</[div]>a < b")),
            // A close tag with no name yet has no span to highlight.
            ("<div>x</|", None),
            ("<div>x</| >", None),
            // The cursor is not on a tag name at all.
            ("<div>|x</div>", None),
        ];

        for (marked, expected) in cases {
            assert_eq!(resolved(marked).as_deref(), expected, "input: {marked}");
        }
    }
}
