//! File-relative type directives are pragmas only in leading line comments.

use std::ops::Range;

pub(super) struct TypeDirective<'a> {
    pub(super) types: &'a str,
    pub(super) mode: Option<&'a str>,
}

/// Yield the exact byte spans of leading `/// <reference types=... />` comments.
/// Match TypeScript's header scan without parsing a declaration's whole body.
pub(super) fn leading_type_directives(
    source: &str,
) -> impl Iterator<Item = (Range<usize>, TypeDirective<'_>)> {
    let mut rest = if source.starts_with("#!") {
        line_end(source).1
    } else {
        source
    };
    std::iter::from_fn(move || {
        loop {
            rest = rest.trim_start_matches(is_whitespace);
            if rest.starts_with("//") {
                let start = source.len() - rest.len();
                let (comment, tail) = line_end(rest);
                rest = tail;
                if let Some(directive) = type_directive(comment) {
                    return Some((start..start + comment.len(), directive));
                }
            } else {
                // Code begins here. Slash-shaped text later in the file can be a
                // real comment, template literal text, or part of another token.
                rest = rest.strip_prefix("/*")?.split_once("*/")?.1;
            }
        }
    })
}

fn line_end(source: &str) -> (&str, &str) {
    let end = source
        .find(['\r', '\n', '\u{2028}', '\u{2029}'])
        .unwrap_or(source.len());
    source.split_at(end)
}

fn is_whitespace(ch: char) -> bool {
    ch.is_whitespace() || ch == '\u{feff}'
}

fn type_directive(comment: &str) -> Option<TypeDirective<'_>> {
    let body = comment
        .strip_prefix("///")?
        .trim_start_matches(is_whitespace)
        .strip_prefix('<')?;
    let (tag, mut body) = body.split_at(body.find(is_whitespace)?);
    if !tag.eq_ignore_ascii_case("reference") {
        return None;
    }
    let mut types = None;
    let mut mode = None;
    loop {
        let trimmed = body.trim_start_matches(is_whitespace);
        if trimmed.starts_with("/>") {
            return Some(TypeDirective {
                types: types?,
                mode,
            });
        }
        // TypeScript only recognizes attributes preceded by whitespace, but
        // a glued attribute must not discard an earlier spaced attribute.
        let separated = trimmed.len() != body.len();
        let (name, remainder) =
            trimmed.split_at(trimmed.find(|ch| ch == '=' || is_whitespace(ch))?);
        let value = remainder
            .trim_start_matches(is_whitespace)
            .strip_prefix('=')?
            .trim_start_matches(is_whitespace);
        let quote = value.chars().next()?;
        if !matches!(quote, '\'' | '"') {
            return None;
        }
        let (value, tail) = value.strip_prefix(quote)?.split_once(quote)?;
        if separated && types.is_none() && name.eq_ignore_ascii_case("types") {
            types = Some(value);
        } else if separated && mode.is_none() && name.eq_ignore_ascii_case("resolution-mode") {
            mode = Some(value);
        }
        body = tail;
    }
}

#[cfg(test)]
mod tests {
    use super::leading_type_directives;

    #[test]
    fn returns_only_leading_reference_comments_and_their_exact_spans() {
        let header = "/// <reference data=\"sometypes='./bad'\" TYPES \t= './ok' resolution-mode = \"require\" /> trailing";
        let source = vize_shared_lib::cstr!(
            "#!/usr/bin/env node\r\n// Ordinary comment mentioning <reference types='./bad' />\r\n//// <reference types='./bad' />\r\n/*\r\n/// <reference types='./bad' />\r\n*/ {header}\r\ndeclare let text: `\r\n/// <reference types='./bad' />\r\n`;\r\n/// <reference types='./bad' />"
        );
        let actual = leading_type_directives(&source)
            .map(|(span, directive)| (source.get(span), directive.types, directive.mode))
            .collect::<Vec<_>>();
        assert_eq!(actual, [(Some(header), "./ok", Some("require"))]);
    }

    #[test]
    fn stops_comments_at_typescript_line_terminators() {
        let source = "\u{feff}// Ordinary comment\u{2028}/// <reference types = './ok'/>\u{2029}declare const done: string;";
        let actual = leading_type_directives(source)
            .map(|(span, directive)| (source.get(span), directive.types))
            .collect::<Vec<_>>();
        assert_eq!(actual, [(Some("/// <reference types = './ok'/>"), "./ok")]);
    }

    #[test]
    fn ignores_glued_attributes_without_discarding_other_attributes() {
        for (text, expected) in [
            (
                r#"/// <reference types="./ok"resolution-mode="require"/>"#,
                Some(("./ok", None)),
            ),
            (
                r#"/// <reference resolution-mode="require"types="./no"/>"#,
                None,
            ),
            (
                r#"/// <reference name="noop"types="./no" types="./yes"/>"#,
                Some(("./yes", None)),
            ),
            (
                r#"/// <reference types="./ok"name="noop" resolution-mode = "require"/>"#,
                Some(("./ok", Some("require"))),
            ),
        ] {
            let actual = leading_type_directives(text)
                .map(|(_, directive)| (directive.types, directive.mode))
                .collect::<Vec<_>>();
            assert_eq!(actual, expected.into_iter().collect::<Vec<_>>(), "{text}");
        }
    }
}
