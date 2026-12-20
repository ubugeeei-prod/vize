//! Native diagnostics for a script that is being typed.
//!
//! The script parser gives up on most unfinished statements. Unless the
//! analysis repairs the statement, the component then has no known bindings,
//! and the editor reports its syntax errors alone.
#![expect(clippy::expect_used, reason = "tests assert by panicking")]

use super::editor_typecheck_fixture::{
    resolve_test_tsgo_binary, state_for_fixture, write_corsa_config, write_vue_import_fixture,
};
use super::{DiagnosticService, sources};
use tower_lsp::lsp_types::{Diagnostic, NumberOrString, Position, Range, Url};

/// A parent whose template reads a computed ref and an imported component,
/// with `cou step;` as the statement being typed.
const PARENT: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/unparsed-script-syntax-only/Parent.vue.txt"
));
const CHILD: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/unparsed-script-syntax-only/Child.vue.txt"
));
const TYPED: &str = "cou step;";

fn published(source: &str) -> Option<Vec<Diagnostic>> {
    let corsa_path = resolve_test_tsgo_binary()?;
    let project = crate::test_support::tempdir().expect("temp project");
    write_vue_import_fixture(project.path());
    write_corsa_config(project.path(), &corsa_path);
    std::fs::write(project.path().join("src/Child.vue"), CHILD).expect("child source");
    let path = project.path().join("src/Parent.vue");
    std::fs::write(&path, source).expect("parent source");
    let uri = Url::from_file_path(&path).expect("file uri");
    let state = state_for_fixture(project.path(), &uri, source);
    state.load_workspace_config(project.path());
    Some(crate::runtime::block_on(DiagnosticService::collect_async(
        &state, &uri,
    )))
}

/// The range of the only `needle` in `source`, which stays on one line.
fn range_of(source: &str, needle: &str) -> Range {
    let (before, _) = source.split_once(needle).expect("needle");
    let line = before.matches('\n').count() as u32;
    let character = before.rsplit('\n').next().map_or(0, str::len) as u32;
    Range::new(
        Position::new(line, character),
        Position::new(line, character + needle.len() as u32),
    )
}

fn summary(diagnostics: &[Diagnostic]) -> Vec<(&str, Option<&NumberOrString>, &str, Range)> {
    diagnostics
        .iter()
        .map(|diagnostic| {
            (
                diagnostic.source.as_deref().unwrap_or_default(),
                diagnostic.code.as_ref(),
                diagnostic.message.as_str(),
                diagnostic.range,
            )
        })
        .collect()
}

#[test]
fn an_unfinished_statement_reports_its_syntax_error_alone() {
    let Some(diagnostics) = published(PARENT) else {
        return;
    };
    // Not TS2440 on the `Child` import, TS2304 on `cou` or TS2365 on
    // `doubled + 1`: the projection of this script knows no binding.
    assert_eq!(
        summary(&diagnostics),
        [(
            sources::TYPE_CHECKER,
            Some(&NumberOrString::Number(1434)),
            "Unexpected keyword or identifier.",
            range_of(PARENT, "cou"),
        )]
    );
}

#[test]
fn an_unclosed_block_keeps_the_script_parser_error() {
    let source = PARENT.replace(TYPED, "const open = {");
    let Some(diagnostics) = published(&source) else {
        return;
    };
    // The checker notices the missing brace past the script, where no
    // authored position exists, so it reports no syntax error of its own.
    let script_end = range_of(&source, "</script>").start;
    assert_eq!(
        summary(&diagnostics),
        [(
            sources::SCRIPT_PARSER,
            Some(&NumberOrString::String("script-parse-error".into())),
            "Script parse error: Expected `}` but found `EOF`",
            Range::new(script_end, Position::new(script_end.line, 1)),
        )]
    );
}

#[test]
fn a_statement_the_parser_recovers_from_keeps_its_type_errors() {
    let source = PARENT.replace(TYPED, "const total;\n  const wrong: number = doubled;");
    let Some(diagnostics) = published(&source) else {
        return;
    };
    let total = range_of(&source, "total");
    let wrong = range_of(&source, "wrong");
    assert_eq!(
        summary(&diagnostics),
        [
            (
                sources::TYPE_CHECKER,
                Some(&NumberOrString::Number(1155)),
                "'const' declarations must be initialized.",
                total,
            ),
            (
                sources::TYPE_CHECKER,
                Some(&NumberOrString::Number(7005)),
                "Variable 'total' implicitly has an 'any' type.",
                total,
            ),
            (
                sources::TYPE_CHECKER,
                Some(&NumberOrString::Number(2322)),
                "Type 'ComputedRef<number>' is not assignable to type 'number'.",
                wrong,
            ),
            (
                sources::TYPE_CHECKER,
                Some(&NumberOrString::Number(6133)),
                "'total' is declared but its value is never read.",
                total,
            ),
            (
                sources::TYPE_CHECKER,
                Some(&NumberOrString::Number(6133)),
                "'wrong' is declared but its value is never read.",
                wrong,
            ),
        ]
    );
}

#[test]
fn a_member_name_being_typed_keeps_its_type_errors() {
    // The analysis repairs an unfinished member name, so bindings stay known.
    let source = PARENT.replace(TYPED, "const wrong: number = doubled;\n  doubled.");
    let Some(diagnostics) = published(&source) else {
        return;
    };
    let wrong = range_of(&source, "wrong");
    let closing_brace = range_of(&source, "doubled.").end.line + 1;
    assert_eq!(
        summary(&diagnostics),
        [
            (
                sources::TYPE_CHECKER,
                Some(&NumberOrString::Number(1003)),
                "Identifier expected.",
                Range::new(
                    Position::new(closing_brace, 0),
                    Position::new(closing_brace, 1)
                ),
            ),
            (
                sources::TYPE_CHECKER,
                Some(&NumberOrString::Number(2322)),
                "Type 'ComputedRef<number>' is not assignable to type 'number'.",
                wrong,
            ),
            (
                sources::TYPE_CHECKER,
                Some(&NumberOrString::Number(6133)),
                "'wrong' is declared but its value is never read.",
                wrong,
            ),
        ]
    );
}

#[test]
fn a_type_error_found_before_the_statement_was_typed_stays() {
    use tower_lsp::lsp_types::TextDocumentContentChangeEvent;

    let Some(corsa_path) = resolve_test_tsgo_binary() else {
        return;
    };
    let project = crate::test_support::tempdir().expect("temp project");
    write_vue_import_fixture(project.path());
    write_corsa_config(project.path(), &corsa_path);
    std::fs::write(project.path().join("src/Child.vue"), CHILD).expect("child source");
    let path = project.path().join("src/Parent.vue");
    let parsed = PARENT.replace(TYPED, "const wrong: number = doubled;");
    std::fs::write(&path, &parsed).expect("parent source");
    let uri = Url::from_file_path(&path).expect("file uri");
    let state = state_for_fixture(project.path(), &uri, &parsed);
    state.load_workspace_config(project.path());
    let sync = DiagnosticService::collect(&state, &uri);
    let (family, _) = crate::runtime::block_on(DiagnosticService::collect_async_from_sync(
        &state, &uri, sync,
    ))
    .into_parts();
    assert!(
        state
            .documents
            .carry_native(&uri, 1, family.expect("family"))
    );

    // The statement is typed on its own line above the type error.
    let line = range_of(&parsed, "const wrong").start.line;
    let typed = TextDocumentContentChangeEvent {
        range: Some(Range::new(Position::new(line, 0), Position::new(line, 0))),
        range_length: None,
        text: "  cou step;\n".into(),
    };
    assert!(state.documents.apply_changes(&uri, vec![typed], 2));
    let source = parsed.replace("  const wrong", "  cou step;\n  const wrong");
    state.update_virtual_docs(&uri, &source);

    let diagnostics = crate::runtime::block_on(DiagnosticService::collect_async(&state, &uri));
    let wrong = range_of(&source, "wrong");
    assert_eq!(
        summary(&diagnostics),
        [
            (
                sources::TYPE_CHECKER,
                Some(&NumberOrString::Number(1434)),
                "Unexpected keyword or identifier.",
                range_of(&source, "cou"),
            ),
            (
                sources::TYPE_CHECKER,
                Some(&NumberOrString::Number(2322)),
                "Type 'ComputedRef<number>' is not assignable to type 'number'.",
                wrong,
            ),
            (
                sources::TYPE_CHECKER,
                Some(&NumberOrString::Number(6133)),
                "'wrong' is declared but its value is never read.",
                wrong,
            ),
        ]
    );
}

#[test]
fn an_incomplete_initializer_retains_the_native_expression_error() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/derived-editor-phases-14946/Entry.vue.txt"
    ));
    let Some(diagnostics) = published(source) else {
        return;
    };
    assert_eq!(
        summary(&diagnostics),
        [(
            sources::TYPE_CHECKER,
            Some(&NumberOrString::Number(1109)),
            "Expression expected.",
            range_of(source, ";"),
        )]
    );
}
