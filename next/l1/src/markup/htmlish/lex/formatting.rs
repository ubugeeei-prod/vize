//! Borrowed syntax boundaries for formatting original markup.
//!
//! This retains the formatter's ASCII name and recovery policy. It does not
//! admit a compiler token stream or assert that the surrounding markup is valid.

mod opening;
pub use opening::{Attribute, OpeningTag, visit_opening_tag};

/// The formatter recovery profile's ASCII name vocabulary.
#[inline(always)]
pub fn is_tag_name_char(byte: u8) -> bool {
    matches!(byte, b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b':' | b'.')
}

/// Observe a closing tag's authored name and the first byte after its tail.
///
/// Names keep their original case. After the ASCII name, recovery consumes
/// bytes through `>` or EOF, including an unfinished closing tag. The returned
/// name borrows the original input; no owned name or decoded spelling is made.
#[inline]
pub fn closing_tag(text: &str, start: usize) -> Option<(&str, usize)> {
    let source = text.as_bytes();
    let tag_start = start.checked_add(2)?;
    if source.get(start..tag_start) != Some(b"</".as_slice()) {
        return None;
    }
    let mut pos = tag_start;
    while source.get(pos).copied().is_some_and(is_tag_name_char) {
        pos += 1;
    }
    if pos == tag_start {
        return None;
    }
    let name = text.get(tag_start..pos)?;
    while source.get(pos).is_some_and(|&byte| byte != b'>') {
        pos += 1;
    }
    if source.get(pos) == Some(&b'>') {
        pos += 1;
    }
    Some((name, pos))
}

#[cfg(test)]
mod tests {
    use super::closing_tag;

    #[test]
    fn names_borrow_original_bytes_and_keep_recovery_boundaries() {
        for (source, start, name, consumed, tail) in [
            ("</div>tail", 0, "div", "</div>", "tail"),
            ("</FooBAR>tail", 0, "FooBAR", "</FooBAR>", "tail"),
            ("</X.Y:Z_1->tail", 0, "X.Y:Z_1-", "</X.Y:Z_1->", "tail"),
            ("</div extra>tail", 0, "div", "</div extra>", "tail"),
            ("</div資料>tail", 0, "div", "</div資料>", "tail"),
            ("</div", 0, "div", "</div", ""),
            ("prefix</div>tail", 6, "div", "</div>", "tail"),
            (
                "</ComponentNameBeyondInline>tail",
                0,
                "ComponentNameBeyondInline",
                "</ComponentNameBeyondInline>",
                "tail",
            ),
        ] {
            let observed = closing_tag(source, start);
            assert_eq!(observed, Some((name, start + consumed.len())), "{source}");
            if let Some((borrowed, end)) = observed {
                assert_eq!(source.get(end..), Some(tail));
                assert_eq!(borrowed.as_ptr(), source.as_ptr().wrapping_add(start + 2));
            }
        }
    }

    #[test]
    fn missing_names_and_non_closing_entries_are_not_observations() {
        for source in ["", "<", "</", "</>", "</ div>", "</資料>", "<div>"] {
            assert_eq!(closing_tag(source, 0), None, "{source}");
        }
    }
}
