//! Find the end of a run the lexer state ignores: the first byte equal to
//! one of up to three needles.
//!
//! Runs in templates are short (indentation, an attribute value, a few
//! words), so the scan is inline SWAR, eight bytes per `u64` with no call
//! and no vector setup, instead of `memchr`: on short runs a call into a
//! SIMD routine costs more cycles than the byte loop it replaces. The first
//! byte is tested on its own because a run often ends right away.

const LO: u64 = 0x0101_0101_0101_0101;
const HI: u64 = 0x8080_8080_8080_8080;

/// High bit set in the bytes of `word` equal to `byte`. A byte above a true
/// match may also be set (a borrow), never one below it, so the lowest set
/// bit, even of several masks or'ed together, is the first match.
#[inline(always)]
const fn matches(word: u64, byte: u8) -> u64 {
    let x = word ^ (LO * byte as u64);
    x.wrapping_sub(LO) & !x & HI
}

/// Offset in `bytes` of the first byte equal to `a`, `b` or `c`.
///
/// Only the first-byte test is inlined into the lexer states; the word loop
/// stays one shared function, so three call sites do not grow every lexer
/// instantiation.
#[inline(always)]
pub(super) fn find3(bytes: &[u8], a: u8, b: u8, c: u8) -> Option<usize> {
    match bytes.first() {
        None => None,
        Some(&first) if first == a || first == b || first == c => Some(0),
        Some(_) => find3_words(bytes, a, b, c),
    }
}

/// [`find3`] that also tests the first word inline: for callers that are
/// already out of line, where the runs are short (attribute values) and a
/// second call would cost more than the bytes it skips.
#[inline(always)]
pub(super) fn find3_word_first(bytes: &[u8], a: u8, b: u8, c: u8) -> Option<usize> {
    let (words, _) = bytes.as_chunks::<8>();
    let Some(&first) = words.first() else {
        return bytes
            .iter()
            .position(|&byte| byte == a || byte == b || byte == c);
    };
    let word = u64::from_le_bytes(first);
    let found = matches(word, a) | matches(word, b) | matches(word, c);
    if found != 0 {
        return Some((found.trailing_zeros() / 8) as usize);
    }
    let rest = bytes.get(8..).unwrap_or_default();
    find3_words(rest, a, b, c).map(|offset| offset + 8)
}

#[inline(never)]
fn find3_words(bytes: &[u8], a: u8, b: u8, c: u8) -> Option<usize> {
    let (words, tail) = bytes.as_chunks::<8>();
    let mut offset = 0;
    for &word in words {
        let word = u64::from_le_bytes(word);
        let found = matches(word, a) | matches(word, b) | matches(word, c);
        if found != 0 {
            return Some(offset + (found.trailing_zeros() / 8) as usize);
        }
        offset += 8;
    }
    tail.iter()
        .position(|&byte| byte == a || byte == b || byte == c)
        .map(|position| offset + position)
}

#[cfg(test)]
mod tests {
    use super::{find3, find3_word_first};

    fn naive(bytes: &[u8], a: u8, b: u8, c: u8) -> Option<usize> {
        bytes.iter().position(|&x| x == a || x == b || x == c)
    }

    #[test]
    fn agrees_with_a_byte_loop_at_every_length_and_position() {
        // Each needle at every offset of buffers up to three words long, on
        // fillers that provoke borrows (0x00, 0x01, 0x7f, 0x80, 0xff), with
        // the byte after it one below the needle.
        let needles = [(b'<', b'&', b'{'), (b'"', b'&', b'&'), (0x00, 0x80, 0xff)];
        let fillers = [
            b' ', b'a', 0x00, 0x01, 0x7f, 0x80, 0x81, 0xfe, 0xff, b';', b'=', b'|',
        ];
        for &(a, b, c) in &needles {
            for &filler in &fillers {
                for len in 0..=24 {
                    let base = [filler; 24];
                    let base = &base[..len];
                    assert_eq!(find3(base, a, b, c), naive(base, a, b, c));
                    assert_eq!(find3_word_first(base, a, b, c), naive(base, a, b, c));
                    for at in 0..len {
                        for &needle in &[a, b, c] {
                            let mut bytes = [filler; 24];
                            let bytes = &mut bytes[..len];
                            bytes[at] = needle;
                            assert_eq!(find3(bytes, a, b, c), naive(bytes, a, b, c));
                            assert_eq!(find3_word_first(bytes, a, b, c), naive(bytes, a, b, c));
                            if at + 1 < len {
                                bytes[at + 1] = needle.wrapping_sub(1);
                                assert_eq!(find3(bytes, a, b, c), naive(bytes, a, b, c));
                                assert_eq!(find3_word_first(bytes, a, b, c), naive(bytes, a, b, c));
                            }
                        }
                    }
                }
            }
        }
    }
}
