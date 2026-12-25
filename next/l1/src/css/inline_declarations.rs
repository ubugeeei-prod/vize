use cssparser::{Parser, ParserInput, Token};

/// Expose raw inline declaration slices, split only on top-level semicolons.
/// Comments and whitespace before each declaration are discarded; values stay
/// authored. The tokenizer consumes nested component values and distinguishes
/// URL tokens from functions, hashes, at-keywords, and escaped strings.
pub fn for_each_inline_declaration(source: &str, mut emit: impl FnMut(&str)) {
    let mut input = ParserInput::new(source);
    let mut parser = Parser::new(&mut input);
    let mut start = parser.position();
    let mut leading = true;
    loop {
        match parser.next_including_whitespace_and_comments() {
            Ok(Token::Semicolon) => {
                let declaration = parser.slice_from(start);
                emit(declaration.strip_suffix(';').unwrap_or(declaration));
                start = parser.position();
                leading = true;
            }
            Ok(Token::WhiteSpace(_) | Token::Comment(_)) if leading => {
                start = parser.position();
            }
            Ok(_) => leading = false,
            Err(_) => break,
        }
    }
    emit(parser.slice_from(start));
}

#[cfg(test)]
mod tests {
    use super::for_each_inline_declaration;

    #[test]
    fn inline_declarations_keep_hashes_at_keywords_and_escaped_urls() {
        let source = r"/* lead */ --hash: #url(foo(bar);baz); --at: @url(foo(bar);baz); background-image: \75 rl(/icons/*/logo.svg); color: red";
        let mut expected = [
            "--hash: #url(foo(bar);baz)",
            "--at: @url(foo(bar);baz)",
            r"background-image: \75 rl(/icons/*/logo.svg)",
            "color: red",
        ]
        .into_iter();
        for_each_inline_declaration(source, |declaration| {
            assert_eq!(Some(declaration), expected.next());
        });
        assert_eq!(expected.next(), None);
    }

    #[test]
    fn inline_declarations_recover_after_bad_strings_but_keep_continuations() {
        for source in [
            "content: 'a\n; color: red",
            "content: 'a\r\n; color: red",
            "content: 'a\u{000c}; color: red",
        ] {
            let mut expected = [source.split_once(';').unwrap().0, "color: red"].into_iter();
            for_each_inline_declaration(source, |declaration| {
                assert_eq!(Some(declaration), expected.next());
            });
            assert_eq!(expected.next(), None);
        }

        let mut count = 0;
        for_each_inline_declaration("content: 'a\\\r\n;b'; color: red", |_| count += 1);
        assert_eq!(count, 2);
    }
}
