use tower_lsp::lsp_types::{Position, Range};
use vize_shared_lib::{String, cstr};
use vize_typechecker::virtual_ts::VizeMapping;

use super::{map_declaration_range, only_trivia};
use crate::ide::{diagnostics::VirtualTsResult, offset_to_position};

fn range(text: &str, start: usize, end: usize) -> Range {
    let position = |offset| {
        let (line, character) = offset_to_position(text, offset);
        Position::new(line, character)
    };
    Range::new(position(start), position(end))
}

fn fixture(body: &str, prefix: &str) -> (String, VirtualTsResult, Range, Range) {
    let source_prefix = "<script lang=\"ts\">\r\n// 日本語 🌱\r\n";
    let source = cstr!("{source_prefix}{body}\r\n</script>");
    let code = cstr!("{prefix}{body}");
    let name = body.find("葉(").expect("function name");
    let declaration = range(&code, 0, code.len());
    let selection = range(&code, prefix.len() + name, prefix.len() + name + "葉".len());
    let result = VirtualTsResult {
        code,
        source_mappings: vec![VizeMapping {
            gen_range: prefix.len()..prefix.len() + body.len(),
            src_range: source_prefix.len()..source_prefix.len() + body.len(),
            sub_spans: vec![],
        }],
        semantic_links: vec![],
        prop_default_key_links: vec![],
        diagnostic_mappings: vec![],
        import_source_map: vize_typechecker::ImportSourceMap::empty(),
    };
    (source, result, declaration, selection)
}

#[test]
fn unmapped_native_leading_comments_keep_the_whole_verbatim_declaration() {
    for ending in ["\n", "\r\n"] {
        for body in [
            String::from("export function 葉(value: string): string { return value }"),
            cstr!(
                "/** Authored 🌱 docs. */{ending}export function 葉(value: string): string {{{ending}  return value{ending}}}"
            ),
        ] {
            let prefix =
                cstr!("// Unmapped generated module heading{ending}/* generated */{ending}");
            let (source, result, declaration, selection) = fixture(&body, &prefix);
            let authored_start = source.find(body.as_str()).expect("authored function");
            let expected = range(&source, authored_start, authored_start + body.len());
            assert_eq!(
                map_declaration_range(&source, &result, declaration, selection),
                Some(expected),
                "whole declaration and authored documentation: {ending:?} {body}"
            );
            assert_ne!(expected.start, expected.end);
            let name = source.find("葉(").expect("authored name");
            let selection_range = vize_typechecker_session::LspRange {
                start: vize_typechecker_session::LspPosition {
                    line: selection.start.line,
                    character: selection.start.character,
                },
                end: vize_typechecker_session::LspPosition {
                    line: selection.end.line,
                    character: selection.end.character,
                },
            };
            assert_eq!(
                super::super::mapping::map_virtual_result_lsp_range_to_source(
                    &source,
                    &result,
                    &selection_range
                ),
                Some(range(&source, name, name + "葉".len())),
                "selection remains the identifier"
            );
        }
    }
}

#[test]
fn declaration_recovery_never_skips_unmapped_code_or_unfinished_comments() {
    for prefix in [
        "const generated = 1;\n",
        "/* unfinished\n",
        "// no line break",
    ] {
        let (source, result, declaration, selection) = fixture("export function 葉() {}", prefix);
        assert_eq!(
            map_declaration_range(&source, &result, declaration, selection),
            None
        );
    }
}

#[test]
fn declaration_recovery_does_not_cross_authored_rows() {
    let (source, mut result, declaration, selection) =
        fixture("export function 葉() {}", "// mapped comment\n");
    result.source_mappings.push(VizeMapping {
        gen_range: 0..3,
        src_range: 0..3,
        sub_spans: vec![],
    });
    assert_eq!(
        map_declaration_range(&source, &result, declaration, selection),
        None
    );
}

#[test]
fn declaration_recovery_requires_the_whole_body_to_be_verbatim_and_owned() {
    let (source, mut result, declaration, selection) =
        fixture("export function 葉() {}", "// generated\n");
    let mapping = result.source_mappings.first_mut().expect("declaration row");
    let row = mapping.clone();
    mapping.src_range.end -= 1;
    assert_eq!(
        map_declaration_range(&source, &result, declaration, selection),
        None
    );
    *result.source_mappings.first_mut().expect("declaration row") = row.clone();
    let changed = source.replace("export", "EXPORT");
    assert_eq!(
        map_declaration_range(&changed, &result, declaration, selection),
        None
    );
    let mapping = result.source_mappings.first_mut().expect("declaration row");
    mapping.gen_range.end -= 1;
    mapping.src_range.end -= 1;
    assert_eq!(
        map_declaration_range(&source, &result, declaration, selection),
        None
    );
    *result.source_mappings.first_mut().expect("declaration row") = row;
    let mapped_start = range(&result.code, "// generated\n".len(), result.code.len());
    assert_eq!(
        map_declaration_range(&source, &result, mapped_start, selection),
        None
    );
}

#[test]
fn declaration_prefix_uses_lexical_trivia_instead_of_a_heading_allowlist() {
    for prefix in [
        "",
        " \r\n",
        "// any text\n",
        "/* any text */\n",
        "// 日本語 🌱\u{2028}",
        "\u{feff}// generated\n",
        "\t\u{b}\u{c}\u{a0}\u{1680}\u{2000}\u{200a}\u{202f}\u{205f}\u{3000}/* generated */\r\n",
    ] {
        assert!(only_trivia(prefix), "{prefix:?}");
    }
    for prefix in [
        "'// comment'",
        "/* unfinished",
        "// no newline",
        ";",
        "function",
        "\u{0085}// generated\n",
        "\u{180e}// generated\n",
        "\u{200b}// generated\n",
    ] {
        assert!(!only_trivia(prefix), "{prefix:?}");
    }
}
