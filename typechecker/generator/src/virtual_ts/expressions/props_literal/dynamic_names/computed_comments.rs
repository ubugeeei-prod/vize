//! Keep authored compiler directives from crossing a contextual property boundary.
use std::borrow::Cow;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum SuppressionPolicy {
    MaskAll,
    LeadingOptIn,
    Contained,
}

pub(super) fn mask_suppression_directives(
    expression: &str,
    policy: SuppressionPolicy,
) -> Cow<'_, str> {
    if !expression.contains("@ts-") {
        return Cow::Borrowed(expression);
    }
    let allocator = oxc_allocator::Allocator::default();
    // Expression context correctly recognizes regex, object and function
    // literals, and the newline keeps the synthetic suffix outside comments.
    const PREFIX: &str = "void (";
    let wrapped = vize_carton::cstr!("{PREFIX}{expression}\n);");
    let parsed = oxc_parser::Parser::new(&allocator, wrapped.as_str(), oxc_span::SourceType::ts())
        .with_config(oxc_parser::config::TokensParserConfig)
        .parse();
    let mut masked = None;
    let mut leading_end = Some(0usize);
    let mut retains_authored_comments = policy == SuppressionPolicy::Contained;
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
        let is_suppression = ["@ts-ignore", "@ts-expect-error"]
            .into_iter()
            .any(|token| content.trim_start().starts_with(token));
        // Slot values follow the standalone owner's leading opt-in.
        // Existing dynamic model inputs retain contained directives.
        retains_authored_comments |=
            policy == SuppressionPolicy::LeadingOptIn && is_leading && is_suppression;
        // Require a real token on a later authored line, never the synthetic
        // expression wrapper or the next contextual property. In particular,
        // a terminal directive cannot apply to a line outside this binding.
        let directive_start = expression
            .get(comment_start..comment_end)
            .and_then(recognized_suppression_offset)
            .map(|offset| comment_start + offset);
        let has_following_code = expression.get(comment_end..).is_some_and(|tail| {
            let Some(newline) = tail.find(['\n', '\r', '\u{2028}', '\u{2029}']) else {
                return false;
            };
            let after = PREFIX.len() + comment_end + newline;
            let next = parsed
                .tokens
                .partition_point(|token| (token.start() as usize) <= after);
            parsed.tokens.get(next).is_some_and(|token| {
                token.start() < token.end()
                    && (token.end() as usize) <= PREFIX.len() + expression.len()
            })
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
            // Preserve binding-local suppressions in the diagnostic owner
            // according to the caller's existing comment-retention policy.
            // Inference-only copies, file directives and escaping terminal
            // directives are always masked.
            if retains_authored_comments
                && has_following_code
                && matches!(token, "@ts-ignore" | "@ts-expect-error")
                && directive_start == Some(start + offset)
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

// Match TypeScript's scanner, not arbitrary substrings in comment text.
// For a block comment it scans only the final physical line, allowing a
// contiguous slash/star prefix followed by ECMAScript whitespace. A line
// comment accepts two or three opening slashes in TS6; TS7 accepts
// additional slashes. Preserve the raw spelling for the provider to decide.
fn recognized_suppression_offset(comment: &str) -> Option<usize> {
    use vize_shared_lib::expression_guard::scan::is_ecmascript_whitespace;
    let text = if let Some(body) = comment.strip_prefix("//") {
        body.trim_start_matches('/')
    } else if comment.starts_with("/*") {
        comment
            .rsplit(['\n', '\r', '\u{2028}', '\u{2029}'])
            .next()?
            .trim_start_matches(is_ecmascript_whitespace)
            .trim_start_matches(['/', '*'])
    } else {
        return None;
    };
    let directive = text.trim_start_matches(is_ecmascript_whitespace);
    ["@ts-ignore", "@ts-expect-error"]
        .into_iter()
        .any(|token| directive.starts_with(token))
        .then_some(comment.len() - directive.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recognizes_exact_typescript_comment_directive_spellings() {
        for (comment, expected) in [
            ("/** @ts-ignore */", Some(4)),
            ("/****\t@ts-ignore */", Some(6)),
            ("/// @ts-ignore", Some(4)),
            ("//// @ts-ignore", Some(5)),
            ("///// @ts-ignore", Some(6)),
            ("//\t@ts-ignore", Some(3)),
            ("/* * @ts-ignore */", None),
            ("/*\n * @ts-ignore */", Some(6)),
            ("/* @ts-ignore\n */", None),
            ("/*\n ***\t@ts-expect-error */", Some(8)),
            ("/* @ts-ignore and @ts-expect-error */", Some(3)),
            ("/* /@ts-ignore */", None),
            ("/*\u{feff}@ts-ignore */", Some(5)),
            ("/*\u{0085}@ts-ignore */", None),
        ] {
            assert_eq!(
                recognized_suppression_offset(comment),
                expected,
                "{comment:?}"
            );
        }
    }

    #[test]
    fn model_keeps_alternate_contained_directives_but_masks_escaping_and_slot_copies() {
        let source = "items[/** @ts-ignore */\nstate.missing]";
        let masked = "items[/**            */\nstate.missing]";
        assert_eq!(
            mask_suppression_directives(source, SuppressionPolicy::Contained).as_ref(),
            source
        );
        assert_eq!(
            mask_suppression_directives(source, SuppressionPolicy::LeadingOptIn).as_ref(),
            masked
        );
        assert_eq!(
            mask_suppression_directives(source, SuppressionPolicy::MaskAll).as_ref(),
            masked
        );
        let source = "items[/// @ts-ignore\nstate.missing] /** @ts-ignore */";
        let expected = "items[/// @ts-ignore\nstate.missing] /**            */";
        assert_eq!(
            mask_suppression_directives(source, SuppressionPolicy::Contained).as_ref(),
            expected
        );
        let source = "items[/** @ts-ignore and @ts-expect-error */\nstate.missing]";
        let expected = "items[/** @ts-ignore and                  */\nstate.missing]";
        assert_eq!(
            mask_suppression_directives(source, SuppressionPolicy::Contained).as_ref(),
            expected
        );
        let source = "/** @ts-ignore */\nitems[/// @ts-ignore\nstate.missing]";
        let expected = "/**            */\nitems[///           \nstate.missing]";
        assert_eq!(
            mask_suppression_directives(source, SuppressionPolicy::LeadingOptIn).as_ref(),
            expected
        );
    }

    #[test]
    fn retains_only_contained_suppressions_after_leading_opt_in() {
        let value = "/* @ts-ignore */\n() => {\n // @ts-ignore\n return missing\n}";
        assert_eq!(
            mask_suppression_directives(value, SuppressionPolicy::LeadingOptIn).as_ref(),
            value
        );
        let masked = "/*            */\n() => {\n //           \n return missing\n}";
        assert_eq!(
            mask_suppression_directives(value, SuppressionPolicy::MaskAll).as_ref(),
            masked
        );
        let source = "() => {\n // @ts-ignore\n return missing\n}";
        let expected = "() => {\n //           \n return missing\n}";
        assert_eq!(
            mask_suppression_directives(source, SuppressionPolicy::LeadingOptIn).as_ref(),
            expected
        );
        let terminal =
            "/* @ts-ignore */\n() => {\n // @ts-expect-error\n return missing\n} /* @ts-ignore */";
        let expected =
            "/* @ts-ignore */\n() => {\n // @ts-expect-error\n return missing\n} /*            */";
        assert_eq!(
            mask_suppression_directives(terminal, SuppressionPolicy::LeadingOptIn).as_ref(),
            expected
        );
        let terminal = "/* @ts-ignore */\nstate.label /* @ts-ignore */\n";
        let expected = "/* @ts-ignore */\nstate.label /*            */\n";
        assert_eq!(
            mask_suppression_directives(terminal, SuppressionPolicy::LeadingOptIn).as_ref(),
            expected
        );
    }

    #[test]
    fn contained_model_suppressions_do_not_require_leading_opt_in() {
        let source = "items[/* @ts-ignore */\nstate.missing]";
        assert_eq!(
            mask_suppression_directives(source, SuppressionPolicy::Contained).as_ref(),
            source
        );
        let masked = "items[/*            */\nstate.missing]";
        assert_eq!(
            mask_suppression_directives(source, SuppressionPolicy::LeadingOptIn).as_ref(),
            masked
        );
        assert_eq!(
            mask_suppression_directives(source, SuppressionPolicy::MaskAll).as_ref(),
            masked
        );
        let source = "items[/* @ts-expect-error */\nstate.missing] /* @ts-ignore */";
        let expected = "items[/* @ts-expect-error */\nstate.missing] /*            */";
        assert_eq!(
            mask_suppression_directives(source, SuppressionPolicy::Contained).as_ref(),
            expected
        );
    }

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
            let masked = mask_suppression_directives(source, SuppressionPolicy::LeadingOptIn);
            assert_eq!(masked.as_ref(), expected);
            assert_eq!(masked.len(), source.len());
        }
    }
}
