use super::{ANIMATION_PATTERN, KEYFRAMES_PATTERN, code_mask, contains_keyframe_keyword};
use regex::Regex;

fn capture_ranges(pattern: &Regex, input: &str) -> Vec<Vec<Option<(usize, usize)>>> {
    pattern
        .captures_iter(input)
        .map(|capture| {
            capture
                .iter()
                .map(|matched| matched.map(|value| (value.start(), value.end())))
                .collect()
        })
        .collect()
}

#[test]
fn ascii_patterns_preserve_unicode_reference_capture_ranges() {
    let keyframes = Regex::new(r"(?i)@(?:-webkit-|-moz-|-o-)?keyframes\s+([_a-z][\w-]*)")
        .expect("reference keyframe pattern");
    let animation = Regex::new(r"(?i)(?:^|[;{])\s*(?:-webkit-)?animation(?:-name)?\s*:\s*")
        .expect("reference animation pattern");
    let optimized_keyframes = KEYFRAMES_PATTERN.as_ref().expect("ASCII keyframe pattern");
    let optimized_animation = ANIMATION_PATTERN.as_ref().expect("ASCII animation pattern");
    for css in [
        ".a { color: red; }",
        "@media (min-width: 1px) { .a { color: red; } }",
        "@KEYFRAMES turn { to { opacity: 0; } } .a { ANIMATION: turn 1s; }",
        "@-webkit-keyframes _turn-1 { to { opacity: 0; } } .a { -webkit-animation-name: _turn-1; }",
        "/* @keyframes hidden {} */ .a { content: '@keyframes hidden {}'; }",
        ".雪 { content: 'café 😀'; } @keyframes spin { to { opacity: 0; } }",
        "@keyframes café { to { opacity: 0; } } .a { animation-name: café; }",
        "@Keyframeſ turn {} .a { animation-name: turn; }",
        "@keyframes\u{2003}turn {} .a { animation: turn 1s; }",
        r#".a { content: "escaped \" @keyframes hidden"; } @keyframes real {}"#,
    ] {
        let mask = code_mask(css);
        assert_eq!(mask.len(), css.len());
        assert!(mask.is_ascii());
        let mask = std::str::from_utf8(&mask).expect("ASCII mask");
        if keyframes.is_match(mask) {
            assert!(contains_keyframe_keyword(css));
            assert!(mask.as_bytes().contains(&b'@'));
        }
        assert_eq!(
            capture_ranges(optimized_keyframes, mask),
            capture_ranges(&keyframes, mask),
            "keyframe capture offsets for {css}"
        );
        assert_eq!(
            capture_ranges(optimized_animation, mask),
            capture_ranges(&animation, mask),
            "animation capture offsets for {css}"
        );
    }
}

#[test]
fn keyword_prefilter_accepts_every_ascii_case_and_vendor_variant() {
    for bits in 0..512 {
        let word: std::string::String = b"keyframes"
            .iter()
            .enumerate()
            .map(|(index, byte)| {
                char::from(if bits & (1 << index) == 0 {
                    *byte
                } else {
                    byte.to_ascii_uppercase()
                })
            })
            .collect();
        for vendor in ["", "-webkit-", "-moz-", "-o-"] {
            let css = format!("@{vendor}{word} spin {{to {{opacity: 0}}}}");
            assert!(contains_keyframe_keyword(&css), "{css}");
        }
    }
    for css in [
        "",
        "k",
        "K",
        "keyframe",
        "Keyframe",
        "keyframeſ",
        "Keyframes",
    ] {
        assert!(!contains_keyframe_keyword(css), "{css}");
    }
}
