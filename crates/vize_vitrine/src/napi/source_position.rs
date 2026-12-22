//! Where a byte offset falls in a source, with lines as ECMAScript ends them.

/// One-based line and zero-based UTF-16 column of a byte offset.
///
/// LF, CR, U+2028 and U+2029 each end a line, and CRLF ends one.
pub(super) fn position(source: &str, offset: usize) -> Option<(u32, u32)> {
    let before = source.get(..offset)?;
    let mut line = 1_u32;
    let mut line_start = 0;
    for (index, character) in before.char_indices() {
        let ends_line = match character {
            '\n' | '\u{2028}' | '\u{2029}' => true,
            '\r' => source.as_bytes().get(index + 1) != Some(&b'\n'),
            _ => false,
        };
        if ends_line {
            line = line.checked_add(1)?;
            line_start = index + character.len_utf8();
        }
    }
    let column = before.get(line_start..)?.encode_utf16().count();
    Some((line, u32::try_from(column).ok()?))
}

#[cfg(test)]
mod tests {
    use super::position;

    #[test]
    fn every_line_terminator_ends_one_line() {
        for terminator in ["\n", "\r", "\r\n", "\u{2028}", "\u{2029}"] {
            let source = ["a", terminator, terminator, "é😀x"].concat();
            assert_eq!(
                position(&source, source.len() - 1),
                Some((3, 3)),
                "{terminator:?}"
            );
        }
    }

    #[test]
    fn an_offset_inside_crlf_is_still_on_the_line_it_ends() {
        assert_eq!(position("a\r\nb", 2), Some((1, 2)));
        assert_eq!(position("a\r\nb", 3), Some((2, 0)));
    }

    #[test]
    fn an_offset_outside_the_source_has_no_position() {
        assert_eq!(position("a", 2), None);
        assert_eq!(position("é", 1), None);
    }
}
