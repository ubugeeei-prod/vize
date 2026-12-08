//! Catalog of the template compiler's diagnostic codes (`vize_relief::ErrorCode`).
//!
//! Every code has a `compiler/<name>.message` — its headline, whose `en` text
//! is byte-identical to `ErrorCode::message()` so English output never moves —
//! and a `compiler/<name>.help` saying what to do about it. `<name>` is
//! `ErrorCode::name()`. `tests/tooling/davinci-diagnostic-catalog.test.ts`
//! enumerates the enum's variants from source and fails when a code lacks
//! either entry in any locale or when an `en` message drifts from the enum.
//!
//! The table is split by the enum's own sections: HTML tokenizer errors here,
//! Vue template syntax in [`crate::i18n_compiler_template`], directive and
//! mode errors in [`crate::i18n_compiler_directive`].

use rustc_hash::FxHashMap;

type MessageMap = FxHashMap<&'static str, &'static str>;

/// Insert every compiler-code entry into the English message map.
pub(crate) fn register(messages: &mut MessageMap) {
    let tables = [
        ENTRIES,
        crate::i18n_compiler_template::ENTRIES,
        crate::i18n_compiler_directive::ENTRIES,
    ];
    for &(key, en) in tables.into_iter().flatten() {
        messages.insert(key, en);
    }
}

/// HTML tokenizer errors, `(key, en)`.
static ENTRIES: &[(&str, &str)] = &[
    (
        "compiler/abrupt-closing-of-empty-comment.message",
        "Illegal comment.",
    ),
    (
        "compiler/abrupt-closing-of-empty-comment.help",
        "write a comment as `<!-- … -->`; `<!-->` and `<!--->` end it too early",
    ),
    (
        "compiler/cdata-in-html-content.message",
        "CDATA section is allowed only in XML context.",
    ),
    (
        "compiler/cdata-in-html-content.help",
        "`<![CDATA[ … ]]>` only works inside `<svg>` or `<math>`; escape the text instead",
    ),
    (
        "compiler/duplicate-attribute.message",
        "Duplicate attribute.",
    ),
    (
        "compiler/duplicate-attribute.help",
        "remove one of the two, or merge their values",
    ),
    (
        "compiler/end-tag-with-attributes.message",
        "End tag cannot have attributes.",
    ),
    (
        "compiler/end-tag-with-attributes.help",
        "move the attributes to the matching start tag",
    ),
    (
        "compiler/end-tag-with-trailing-solidus.message",
        "Trailing solidus not allowed in end tags.",
    ),
    (
        "compiler/end-tag-with-trailing-solidus.help",
        "write `</div>`, not `</div/>`",
    ),
    (
        "compiler/eof-before-tag-name.message",
        "Unexpected EOF in tag.",
    ),
    (
        "compiler/eof-before-tag-name.help",
        "the file ends right after `<`; finish the tag or remove the stray `<`",
    ),
    ("compiler/eof-in-cdata.message", "EOF in CDATA section."),
    ("compiler/eof-in-cdata.help", "close the section with `]]>`"),
    ("compiler/eof-in-comment.message", "EOF in comment."),
    (
        "compiler/eof-in-comment.help",
        "close the comment with `-->`",
    ),
    (
        "compiler/eof-in-script-html-comment-like-text.message",
        "EOF in script.",
    ),
    (
        "compiler/eof-in-script-html-comment-like-text.help",
        "a `<!--` inside `<script>` is never closed; remove it or close it with `-->`",
    ),
    ("compiler/eof-in-tag.message", "EOF in tag."),
    (
        "compiler/eof-in-tag.help",
        "finish the tag with `>` before the end of the file",
    ),
    (
        "compiler/incorrectly-closed-comment.message",
        "Incorrectly closed comment.",
    ),
    (
        "compiler/incorrectly-closed-comment.help",
        "close comments with `-->`, not `--!>`",
    ),
    (
        "compiler/incorrectly-opened-comment.message",
        "Incorrectly opened comment.",
    ),
    (
        "compiler/incorrectly-opened-comment.help",
        "open comments with `<!--`; `<!` alone starts a bogus comment",
    ),
    (
        "compiler/invalid-first-character-of-tag-name.message",
        "Invalid first character of tag name.",
    ),
    (
        "compiler/invalid-first-character-of-tag-name.help",
        "a tag name starts with an ASCII letter; write `&lt;` for a literal `<`",
    ),
    (
        "compiler/missing-attribute-value.message",
        "Attribute value expected.",
    ),
    (
        "compiler/missing-attribute-value.help",
        "give the attribute a value after `=`, or remove the `=`",
    ),
    (
        "compiler/missing-end-tag-name.message",
        "End tag name expected.",
    ),
    (
        "compiler/missing-end-tag-name.help",
        "`</>` is not an end tag; name the element, as in `</div>`",
    ),
    (
        "compiler/missing-whitespace-between-attributes.message",
        "Whitespace expected between attributes.",
    ),
    (
        "compiler/missing-whitespace-between-attributes.help",
        "separate the attributes with a space",
    ),
    (
        "compiler/nested-comment.message",
        "Nested comments are not allowed.",
    ),
    (
        "compiler/nested-comment.help",
        "a comment cannot contain `<!--`; close the outer comment first",
    ),
    (
        "compiler/unexpected-character-in-attribute-name.message",
        "Unexpected character in attribute name.",
    ),
    (
        "compiler/unexpected-character-in-attribute-name.help",
        "`\"`, `'` and `<` cannot appear in an attribute name; check for a missing `=` or quote",
    ),
    (
        "compiler/unexpected-character-in-unquoted-attribute-value.message",
        "Unexpected character in unquoted attribute value.",
    ),
    (
        "compiler/unexpected-character-in-unquoted-attribute-value.help",
        "quote the value: one containing `\"`, `'`, `<`, `=` or `` ` `` must be quoted",
    ),
    (
        "compiler/unexpected-equals-sign-before-attribute-name.message",
        "Unexpected equals sign before attribute name.",
    ),
    (
        "compiler/unexpected-equals-sign-before-attribute-name.help",
        "an attribute name cannot start with `=`; remove the stray `=`",
    ),
    (
        "compiler/unexpected-null-character.message",
        "Unexpected null character.",
    ),
    (
        "compiler/unexpected-null-character.help",
        "remove the U+0000 character; it usually means a corrupted file or stray binary data",
    ),
    (
        "compiler/unexpected-question-mark-instead-of-tag-name.message",
        "Invalid tag name.",
    ),
    (
        "compiler/unexpected-question-mark-instead-of-tag-name.help",
        "`<?` starts a processing instruction, which HTML does not support; remove it",
    ),
    (
        "compiler/unexpected-solidus-in-tag.message",
        "Unexpected solidus in tag.",
    ),
    (
        "compiler/unexpected-solidus-in-tag.help",
        "a `/` is only allowed right before `>`, to self-close the tag",
    ),
    (
        "compiler/missing-semicolon-after-character-reference.message",
        "Missing semicolon after character reference.",
    ),
    (
        "compiler/missing-semicolon-after-character-reference.help",
        "terminate the character reference with `;`, for example `&amp;`",
    ),
    (
        "compiler/unknown-named-character-reference.message",
        "Unknown named character reference.",
    ),
    (
        "compiler/unknown-named-character-reference.help",
        "use a defined HTML character reference, or escape the leading `&` as `&amp;`",
    ),
    (
        "compiler/absence-of-digits-in-numeric-character-reference.message",
        "Numeric character reference has no digits.",
    ),
    (
        "compiler/absence-of-digits-in-numeric-character-reference.help",
        "add the code point's digits, as in `&#38;` or `&#x26;`, or escape the leading `&` as `&amp;`",
    ),
    (
        "compiler/character-reference-outside-unicode-range.message",
        "Character reference outside the Unicode range.",
    ),
    (
        "compiler/character-reference-outside-unicode-range.help",
        "use a code point no greater than `&#x10FFFF;`",
    ),
    (
        "compiler/null-character-reference.message",
        "Null character reference.",
    ),
    (
        "compiler/null-character-reference.help",
        "remove the reference; U+0000 renders as U+FFFD",
    ),
    (
        "compiler/control-character-reference.message",
        "Control character reference.",
    ),
    (
        "compiler/control-character-reference.help",
        "remove the reference, or write the intended visible character",
    ),
    (
        "compiler/surrogate-character-reference.message",
        "Surrogate character reference.",
    ),
    (
        "compiler/surrogate-character-reference.help",
        "reference the whole code point, as in `&#x1F600;`, instead of one surrogate half",
    ),
    (
        "compiler/noncharacter-character-reference.message",
        "Noncharacter character reference.",
    ),
    (
        "compiler/noncharacter-character-reference.help",
        "remove the reference; noncharacters are not for interchange",
    ),
    (
        "compiler/control-character-in-input-stream.message",
        "Control character in input stream.",
    ),
    (
        "compiler/control-character-in-input-stream.help",
        "remove the invisible control character; HTML does not allow it in a template",
    ),
];
