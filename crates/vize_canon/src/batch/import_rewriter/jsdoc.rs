//! Module specifiers named by JSDoc types in a JavaScript source.
//!
//! TypeScript resolves `{import("./model").Item}` and `@import { Item } from
//! "./model"` like any other import of a JavaScript file. The parser keeps both
//! as comment text, so a lowered or mirrored module stays unreachable from them
//! unless their literals are collected here.

use std::ops::Range;

use oxc_allocator::Allocator;
use oxc_ast::ast::Comment;
use oxc_ast_visit::Visit;
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::String;

use super::collect::{ModuleSpecifierCollector, SpanOccurrence};

/// Append every JSDoc module literal of `source`, as content spans.
pub(super) fn collect(source: &str, comments: &[Comment], out: &mut Vec<SpanOccurrence>) {
    let before = out.len();
    for comment in comments {
        let (start, end) = (comment.span.start as usize, comment.span.end as usize);
        let Some(text) = source.get(start..end) else {
            continue;
        };
        if text.starts_with("/**") && text.contains("import") {
            collect_types(text, 0..text.len(), false, start, out);
        }
    }
    if out.len() > before {
        out.sort_by_key(|occurrence| occurrence.0);
    }
}

/// Collect from `range` of `text`, which is itself a type when `in_type`.
fn collect_types(
    text: &str,
    range: Range<usize>,
    in_type: bool,
    base: usize,
    out: &mut Vec<SpanOccurrence>,
) {
    let bytes = text.as_bytes();
    // `import(...)` is a type only inside a `{...}` type expression or a
    // `@template` default; the same words in a description are prose.
    let mut depth = usize::from(in_type);
    let mut at = range.start;
    while at < range.end
        && let Some(&byte) = bytes.get(at)
    {
        match byte {
            b'{' => depth += 1,
            b'}' => depth = depth.saturating_sub(1),
            // A quoted type is a literal, whatever its text spells.
            b'"' | b'\'' if depth > 0 => {
                if let Some(end) = quoted_end(bytes, at) {
                    at = end;
                    continue;
                }
            }
            b'@' if text.get(at..).is_some_and(|rest| is_word(rest, "@import")) => {
                let Some(end) = push_import_tag(text, at + "@import".len(), base, out) else {
                    at += 1;
                    continue;
                };
                at = end;
                continue;
            }
            b'@' if text
                .get(at..)
                .is_some_and(|rest| is_word(rest, "@template")) =>
            {
                at = collect_template_tag(text, at + "@template".len(), base, out);
                continue;
            }
            b'i' if depth > 0
                && !at
                    .checked_sub(1)
                    .and_then(|before| bytes.get(before))
                    .is_some_and(|byte| is_identifier(*byte))
                && text.get(at..).is_some_and(|rest| is_word(rest, "import")) =>
            {
                let open = skip_space(bytes, at + "import".len());
                if bytes.get(open) == Some(&b'(')
                    && let Some(end) = group_end(bytes, open)
                    && push_module(text, (at, end), "type T=", base, out).is_some()
                {
                    at = end;
                    continue;
                }
            }
            _ => {}
        }
        at += 1;
    }
}

/// `@template {Constraint} A, [B=Default]`: the constraint and each default.
/// Returns where the description starts.
fn collect_template_tag(
    text: &str,
    start: usize,
    base: usize,
    out: &mut Vec<SpanOccurrence>,
) -> usize {
    let bytes = text.as_bytes();
    let mut at = skip_space(bytes, start);
    if bytes.get(at) == Some(&b'{') {
        let Some(end) = type_group_end(bytes, at) else {
            return at;
        };
        collect_types(text, at..end, true, base, out);
        at = skip_space(bytes, end);
    }
    loop {
        if bytes.get(at) == Some(&b'[') {
            let Some(end) = type_group_end(bytes, at) else {
                return at;
            };
            collect_types(text, at..end, true, base, out);
            at = end;
        } else {
            while bytes.get(at).is_some_and(|byte| is_identifier(*byte)) {
                at += 1;
            }
        }
        let comma = skip_space(bytes, at);
        if bytes.get(comma) != Some(&b',') {
            return at;
        }
        at = skip_space(bytes, comma + 1);
    }
}

/// `@import <clause> from "<module>"`: the literal after the tag's own `from`,
/// with its `with { ... }` attributes. `start` follows the tag name.
pub(in crate::batch) fn import_tag_literal(text: &str, start: usize) -> Option<Range<usize>> {
    let rest = text.get(start..)?;
    // The clause ends at its own literal, or at the next tag.
    let tag = rest
        .find(['@', '"', '\''])
        .map_or(rest, |next| rest.get(..next).unwrap_or(rest));
    let from = tag.rfind("from").map(|from| start + from + "from".len())?;
    let bytes = text.as_bytes();
    let literal = skip_space(bytes, from);
    if !matches!(bytes.get(literal), Some(b'"' | b'\'')) {
        return None;
    }
    let literal_end = quoted_end(bytes, literal)?;
    let with = skip_space(bytes, literal_end);
    let end = text
        .get(with..)
        .filter(|rest| is_word(rest, "with"))
        .map(|_| skip_space(bytes, with + "with".len()))
        .filter(|open| bytes.get(*open) == Some(&b'{'))
        .and_then(|open| group_end(bytes, open))
        .unwrap_or(literal_end);
    Some(literal..end)
}

fn push_import_tag(
    text: &str,
    start: usize,
    base: usize,
    out: &mut Vec<SpanOccurrence>,
) -> Option<usize> {
    let literal = import_tag_literal(text, start)?;
    push_module(text, (literal.start, literal.end), "import ", base, out)?;
    Some(literal.end)
}

/// Parse `prefix` and the `start..end` bytes of `text` as TypeScript, which
/// decodes the module literal and reads its `resolution-mode`.
fn push_module(
    text: &str,
    (start, end): (usize, usize),
    prefix: &str,
    base: usize,
    out: &mut Vec<SpanOccurrence>,
) -> Option<()> {
    let mut code = String::from(prefix);
    // Blank the `*` that starts a continuation line, keeping byte offsets.
    let mut line_start = false;
    for ch in text.get(start..end)?.chars() {
        code.push(if line_start && ch == '*' { ' ' } else { ch });
        line_start = ch == '\n' || line_start && ch.is_whitespace();
    }
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, &code, SourceType::ts()).parse();
    let mut collector = ModuleSpecifierCollector::new();
    collector.visit_program(&parsed.program);
    let (from, to, specifier, mode) = collector.specifiers.into_iter().next()?;
    let offset = |at: u32| (base + start + at as usize - prefix.len()) as u32;
    out.push((offset(from), offset(to), specifier, mode));
    Some(())
}

/// The end of the string literal whose opening quote is at `open`.
fn quoted_end(bytes: &[u8], open: usize) -> Option<usize> {
    let quote = bytes.get(open)?;
    let mut at = open + 1;
    loop {
        match bytes.get(at)? {
            b'\n' => return None,
            b'\\' if bytes.get(at + 1) != Some(&b'\n') => at += 2,
            byte if byte == quote => return Some(at + 1),
            _ => at += 1,
        }
    }
}

/// The end of the bracketed group opened at `open`, ignoring quoted brackets.
fn group_end(bytes: &[u8], open: usize) -> Option<usize> {
    let mut depth = 0usize;
    let mut at = open;
    loop {
        match bytes.get(at)? {
            b'"' | b'\'' => {
                at = quoted_end(bytes, at)?;
                continue;
            }
            b'(' | b'{' | b'[' => depth += 1,
            b')' | b'}' | b']' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return Some(at + 1);
                }
            }
            _ => {}
        }
        at += 1;
    }
}

/// The end of the type group opened at `open`, which also ignores brackets in
/// template literal types outside their `${...}` substitutions.
fn type_group_end(bytes: &[u8], open: usize) -> Option<usize> {
    let mut depth = 0usize;
    let mut at = open;
    loop {
        match bytes.get(at)? {
            b'"' | b'\'' => {
                at = quoted_end(bytes, at)?;
                continue;
            }
            b'`' => {
                at = template_literal_end(bytes, at)?;
                continue;
            }
            b'(' | b'{' | b'[' => depth += 1,
            b')' | b'}' | b']' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return Some(at + 1);
                }
            }
            _ => {}
        }
        at += 1;
    }
}

/// The end of the template literal type whose backtick is at `open`.
fn template_literal_end(bytes: &[u8], open: usize) -> Option<usize> {
    let mut at = open + 1;
    loop {
        match bytes.get(at)? {
            b'\\' => at += 2,
            b'`' => return Some(at + 1),
            b'$' if bytes.get(at + 1) == Some(&b'{') => at = type_group_end(bytes, at + 1)?,
            _ => at += 1,
        }
    }
}

/// Skip whitespace and the ` * ` that starts a continuation line.
fn skip_space(bytes: &[u8], mut at: usize) -> usize {
    while bytes
        .get(at)
        .is_some_and(|byte| byte.is_ascii_whitespace() || *byte == b'*')
    {
        at += 1;
    }
    at
}

fn is_word(text: &str, word: &str) -> bool {
    text.strip_prefix(word)
        .is_some_and(|rest| !rest.bytes().next().is_some_and(is_identifier))
}

fn is_identifier(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'$')
}

#[cfg(test)]
mod tests {
    use oxc_span::SourceType;

    use super::super::collect::collect_specifier_spans;
    use crate::PackageResolutionMode;

    fn specifiers(source: &str, source_type: SourceType) -> Vec<&str> {
        collect_specifier_spans(source, source_type)
            .into_iter()
            .map(|(start, end, ..)| source.get(start as usize..end as usize).unwrap())
            .collect()
    }

    #[test]
    fn javascript_reads_jsdoc_module_types_in_source_order() {
        let source = "/** @import { A } from './a' */\n\
             import { b } from './b';\n\
             /**\n * @param {Array<import(\"./c.vue\").C>} c\n\
              * @param {typeof import('./d')} d see import('./prose')\n */\n\
             export const f = (c, d) => b;\n\
             /* {import('./plain-comment')} */\n\
             // {import('./line-comment')}\n";
        assert_eq!(
            specifiers(source, SourceType::mjs()),
            ["./a", "./b", "./c.vue", "./d"]
        );
        assert_eq!(specifiers(source, SourceType::ts()), ["./b"]);
    }

    #[test]
    fn a_template_tag_reads_its_constraint_and_defaults() {
        for (tag, expected) in [
            ("@template [T=import('./a').A]", &["./a"][..]),
            (
                "@template {import('./a').A} T @template [U=Pick<import('./b').B, 'b'>]",
                &["./a", "./b"],
            ),
            (
                "@template T, [U={ a: import('./a').A[] }], [V=import('./b').B]",
                &["./a", "./b"],
            ),
            ("@template T see [import('./prose')]", &[]),
            ("@template [T=import('./a').A", &[]),
            (
                "@template {`]` | import('./dep.vue').Props} T",
                &["./dep.vue"],
            ),
            (
                "@template {`a${'}'}b]` | import('./a').A} T, [U=`]${`)`}` | import('./b').B]",
                &["./a", "./b"],
            ),
        ] {
            let source = ["/** ", tag, " @typedef {T} X */ void 0;"].concat();
            assert_eq!(specifiers(&source, SourceType::mjs()), expected, "{source}");
        }
    }

    #[test]
    fn an_import_tag_reads_its_whole_literal() {
        for (literal, expected) in [
            ("'./from'", "./from"),
            ("'@scope/pkg'", "@scope/pkg"),
            ("\"./a's\"", "./a's"),
        ] {
            let source = [
                "/** @import { fromA } from ",
                literal,
                " */ export const a = 1;",
            ]
            .concat();
            assert_eq!(specifiers(&source, SourceType::mjs()), [expected]);
        }
    }

    #[test]
    fn an_unfinished_jsdoc_type_names_no_module() {
        for source in [
            "/** @type {import(} */ export const a = 1;",
            "/** @type {import('./a} */ export const a = 1;",
            "/** @import { A } */ export const a = 1;",
            "/** @type {reimport('./a')} */ export const a = 1;",
        ] {
            assert!(specifiers(source, SourceType::mjs()).is_empty(), "{source}");
        }
    }

    #[test]
    fn a_module_literal_is_decoded_and_keeps_its_source_span() {
        for (source, authored, decoded) in [
            (
                r"/** @type {import('./\u0050anel.vue').P} */ export const a = 1;",
                r"./\u0050anel.vue",
                "./Panel.vue",
            ),
            (
                r"/** @import { P } from './it\'s.vue' */ export const a = 1;",
                r"./it\'s.vue",
                "./it's.vue",
            ),
        ] {
            let start = source.find(authored).unwrap();
            assert_eq!(
                collect_specifier_spans(source, SourceType::mjs()),
                [(
                    start as u32,
                    (start + authored.len()) as u32,
                    vize_carton::String::from(decoded),
                    PackageResolutionMode::Contextual,
                )]
            );
        }
    }

    #[test]
    fn an_explicit_resolution_mode_is_kept() {
        for (source, expected) in [
            (
                "/** @type {import('pkg', { with: { 'resolution-mode': 'require' } }).T} */",
                PackageResolutionMode::Require,
            ),
            (
                "/**\n * @type {import(\n *   'pkg',\n *   { with: { 'resolution-mode': 'import' } }\n * ).T}\n */",
                PackageResolutionMode::Import,
            ),
            (
                "/** @import { T } from 'pkg' with { 'resolution-mode': 'require' } */",
                PackageResolutionMode::Require,
            ),
            (
                "/** @import { T } from 'pkg' */",
                PackageResolutionMode::Contextual,
            ),
        ] {
            let source = [source, " export const a = 1;"].concat();
            let start = source.find("pkg").unwrap() as u32;
            assert_eq!(
                collect_specifier_spans(&source, SourceType::mjs()),
                [(start, start + 3, vize_carton::String::from("pkg"), expected)],
                "{source}"
            );
        }
    }

    #[test]
    fn a_string_literal_type_names_no_module() {
        let source =
            r#"/** @type {"import('./Panel.vue')" | import('./a').A} */ export const a = 1;"#;
        assert_eq!(specifiers(source, SourceType::mjs()), ["./a"]);
    }
}
