//! Stock raw-Program custody and complete public diagnostic vectors.
#![cfg(feature = "native")]

use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::{Allocator, cstr};
use vize_ir_l1::embed::authored_program::AuthoredProgram;
use vize_shared_lib::SourceRoot;
use vize_typechecker::ImportSourceMap;
use vize_typechecker::projection::{
    AssembledDiagnostic, AssembledOrigin, AssemblyPolicy, AuthoredSource, FinishedDiagnostic,
    ProjectedDocument, assemble_diagnostics,
};

#[test]
fn original_raw_unambiguous_ts_program_keeps_the_stock_public_observation() {
    for source in [
        "",
        "// @ts-expect-error\nmissing",
        "// @ts-ignore\nmissing; const separate = 1;",
        "// @ts-ignore\nmissing\n<!-- script-only HTML comment\n",
        "// @ts-ignore\nmissing\nexport {}\n<!-- module HTML comment\n",
        "// @ts-ignore\nmissing + '&amp;'",
        "// @ts-ignore\nmissing + &amp;",
        "// @ts-ignore\nmissing(",
        "/* @ts-expect-error\nmissing",
        "// @flow\nconst value: = missing",
        "// @ts-ignore\nmissing\nconst value: number = 1;",
        "// @ts-ignore\nmissing\nconst node = <div/>;",
        "\u{feff}// @ts-expect-error\r\n日本😀 + missing\r\n",
        "// @ts-ignore\u{2028}missing\u{2029}",
        "/* explanation\n * @ts-expect-error */\nmissing",
        "// @ts-ignore\nmissing\n/** @type {string} */ const value = 1;",
    ] {
        let old_arena = oxc_allocator::Allocator::default();
        let old = Parser::new(&old_arena, source, SourceType::ts()).parse();
        let root = SourceRoot::new(source).unwrap();
        let arena = Allocator::new();
        let owner = AuthoredProgram::parse(&arena, root.whole_block(), SourceType::ts());
        let actual = owner.parsed();
        assert!(core::ptr::eq(owner.block().source(), source));
        assert_eq!(owner.block().start(), 0);
        assert_eq!(owner.source_type(), SourceType::ts());
        assert!(owner.source_type().is_unambiguous());
        assert_eq!(actual.panicked, old.panicked, "{source:?}");
        assert_eq!(actual.is_flow_language, old.is_flow_language, "{source:?}");
        assert_eq!(
            cstr!("{:?}", actual.program),
            cstr!("{:?}", old.program),
            "{source:?}"
        );
        assert_eq!(
            cstr!("{:?}", actual.module_record),
            cstr!("{:?}", old.module_record),
            "{source:?}"
        );
        assert_eq!(
            cstr!("{:?}", actual.diagnostics),
            cstr!("{:?}", old.diagnostics),
            "{source:?}"
        );
        assert_eq!(actual.irregular_whitespaces, old.irregular_whitespaces);
        assert_eq!(cstr!("{:?}", actual.tokens), cstr!("{:?}", old.tokens));
    }
}

fn finished(source: &str, needle: &str, code: u32) -> FinishedDiagnostic<&'static str> {
    let start = source.find(needle).unwrap();
    FinishedDiagnostic {
        document: 0,
        start,
        end: start + needle.len(),
        code: Some(code),
        severity: Some(1),
        message: if code == 2578 {
            "Unused '@ts-expect-error' directive.".into()
        } else {
            "Property 'missing' does not exist on type 'ComponentInstance'.".into()
        },
        payload: "original-finished-payload",
    }
}

fn unchanged(input: &FinishedDiagnostic<&'static str>) -> AssembledDiagnostic<&'static str> {
    AssembledDiagnostic {
        start: input.start,
        end: input.end,
        code: input.code,
        severity: input.severity,
        message: input.message.clone(),
        origin: AssembledOrigin::Checker(input.payload),
    }
}

fn assemble(
    source: &str,
    input: Vec<FinishedDiagnostic<&'static str>>,
) -> Vec<AssembledDiagnostic<&'static str>> {
    let map = ImportSourceMap::empty();
    let documents = [ProjectedDocument {
        generated: source,
        import_map: &map,
        mapping: None,
        tsx: false,
    }];
    assemble_diagnostics(
        &AuthoredSource::vue(source),
        &documents,
        input,
        AssemblyPolicy {
            report_unused: true,
        },
    )
}

#[test]
fn a_raw_program_with_separate_statements_consumes_the_complete_public_pair() {
    let source = "<template>{{\n// @ts-expect-error\nmissing; const separate = 1;\n}}</template>";
    assert_eq!(
        assemble(
            source,
            vec![
                finished(source, "// @ts-expect-error", 2578),
                finished(source, "missing", 2339),
            ],
        ),
        Vec::new()
    );
}

#[test]
fn a_trailing_html_comment_keeps_the_original_unambiguous_program_goal() {
    let source =
        "<template>{{\n// @ts-expect-error\nmissing\n<!-- script-only HTML comment\n}}</template>";
    assert_eq!(
        assemble(
            source,
            vec![
                finished(source, "// @ts-expect-error", 2578),
                finished(source, "missing", 2339),
            ],
        ),
        Vec::new()
    );
}

#[test]
fn a_markup_error_anywhere_keeps_every_public_diagnostic_field() {
    for source in [
        "<template><div>{{\n// @ts-expect-error\nmissing\n}}</template>",
        "<template>{{\n// @ts-expect-error\nmissing\n}}<div></template>",
        "<template><div id='first' id='second'/>{{\n// @ts-expect-error\nmissing\n}}</template>",
    ] {
        let input = vec![
            finished(source, "// @ts-expect-error", 2578),
            finished(source, "missing", 2339),
        ];
        let expected: Vec<_> = input.iter().map(unchanged).collect();
        assert_eq!(assemble(source, input), expected, "{source:?}");
    }
}

#[test]
fn decoded_entities_never_authorize_a_different_raw_source_program() {
    for expression in ["missing + '&amp;'", "missing + '&#x61;'"] {
        let source = cstr!("<template>{{{{\n// @ts-expect-error\n{expression}\n}}}}</template>");
        let input = vec![
            finished(&source, "// @ts-expect-error", 2578),
            finished(&source, "missing", 2339),
        ];
        let expected: Vec<_> = input.iter().map(unchanged).collect();
        assert_eq!(assemble(&source, input), expected, "{source:?}");
    }
}

#[test]
fn frozen_interpolation_keeps_the_complete_public_pair() {
    let source =
        "<template><section v-pre>{{\n// @ts-expect-error\nmissing\n}}</section></template>";
    let input = vec![
        finished(source, "// @ts-expect-error", 2578),
        finished(source, "missing", 2339),
    ];
    let expected: Vec<_> = input.iter().map(unchanged).collect();
    assert_eq!(assemble(source, input), expected);
}
