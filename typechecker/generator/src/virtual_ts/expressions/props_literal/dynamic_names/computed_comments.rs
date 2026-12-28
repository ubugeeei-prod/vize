//! Keep authored compiler directives from crossing a contextual property boundary.
use std::borrow::Cow;

pub(super) fn mask_suppression_directives(expression: &str, retain_leading: bool) -> Cow<'_, str> {
    if !expression.contains("@ts-") {
        return Cow::Borrowed(expression);
    }
    let allocator = oxc_allocator::Allocator::default();
    // Expression context correctly recognizes regex, object and function
    // literals, and the newline keeps the synthetic suffix outside comments.
    const PREFIX: &str = "void (";
    let wrapped = vize_carton::cstr!("{PREFIX}{expression}\n);");
    let parsed =
        oxc_parser::Parser::new(&allocator, wrapped.as_str(), oxc_span::SourceType::ts()).parse();
    let mut masked = None;
    let mut leading_end = Some(0usize);
    for comment in &parsed.program.comments {
        let span = comment.content_span();
        let Some(start) = (span.start as usize).checked_sub(PREFIX.len()) else {
            continue;
        };
        let Some(end) = (span.end as usize).checked_sub(PREFIX.len()) else {
            continue;
        };
        let Some(content) = expression.get(start..end) else {
            continue;
        };
        let comment_start = start.saturating_sub(2);
        let comment_end = (comment.span.end as usize).saturating_sub(PREFIX.len());
        let is_leading = leading_end.is_some_and(|previous| {
            expression
                .get(previous..comment_start)
                .is_some_and(|gap| gap.trim().is_empty())
        });
        leading_end = is_leading.then_some(comment_end);
        let has_following_code = expression.get(comment_end..).is_some_and(|tail| {
            !vize_semantic::drawer::strip_js_comments(tail)
                .trim()
                .is_empty()
                && tail.contains(['\n', '\r', '\u{2028}', '\u{2029}'])
        });
        // Mask actual directive tokens only. Retain all comment delimiters,
        // line breaks, non-ASCII and unrelated trivia, with identical bytes.
        for (offset, _) in content.match_indices("@ts-") {
            let Some(tail) = content.get(offset..) else {
                continue;
            };
            let Some(token) = ["@ts-ignore", "@ts-expect-error", "@ts-nocheck", "@ts-check"]
                .into_iter()
                .find(|token| tail.starts_with(token))
            else {
                continue;
            };
            // A genuine leading suppression remains on its authored line
            // with a following executable line in the same binding. Retain
            // it only for the diagnostic-owning copy; file directives and
            // later/trailing directives cannot affect another property.
            if retain_leading
                && is_leading
                && has_following_code
                && matches!(token, "@ts-ignore" | "@ts-expect-error")
                && content.trim_start().starts_with(token)
            {
                continue;
            }
            let buffer = masked.get_or_insert_with(|| expression.to_owned());
            buffer.replace_range(
                start + offset..start + offset + token.len(),
                &" ".repeat(token.len()),
            );
        }
    }
    masked.map_or(Cow::Borrowed(expression), Cow::Owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn masks_only_parser_proven_comment_tokens_and_retains_byte_geometry() {
        for (source, expected) in [
            (
                "state.label /* @ts-ignore */",
                "state.label /*            */",
            ),
            (
                "state.label // @ts-expect-error\n",
                "state.label //                 \n",
            ),
            ("/* @ts-nocheck */ value", "/*             */ value"),
            ("'/* @ts-ignore */'", "'/* @ts-ignore */'"),
            (
                "\u{60}// @ts-expect-error\u{60}",
                "\u{60}// @ts-expect-error\u{60}",
            ),
            ("(/[/*] @ts-ignore/.source)", "(/[/*] @ts-ignore/.source)"),
            (
                "state.label /* 雪 @ts-ignore */",
                "state.label /* 雪            */",
            ),
        ] {
            let masked = mask_suppression_directives(source, true);
            assert_eq!(masked.as_ref(), expected);
            assert_eq!(masked.len(), source.len());
        }
    }
}
