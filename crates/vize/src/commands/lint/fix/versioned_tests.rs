use super::*;
use std::cell::Cell;
use vize_patina::{Fix, LintDiagnostic};

fn fixture(edits: Vec<TextEdit>) -> LintResult {
    LintResult {
        filename: "display.vue".into(),
        diagnostics: vec![
            LintDiagnostic::warn("test/versioned-fix", "controlled replacement", 0, 0)
                .with_fix(Fix::with_edits("controlled edits", edits)),
        ],
        error_count: 0,
        warning_count: 1,
    }
}

#[test]
fn the_actual_inline_producer_buffer_and_path_survive_into_each_snapshot() {
    let path = Path::new("actual/Unicode.vue");
    let mut document = AutofixDocument::new(path, "α🙂z".into());
    let calls = Cell::new(0);
    let buffer = Cell::new(0usize);
    let mut producer = |actual: &Path, source: &str| {
        assert_eq!(actual, path);
        buffer.set(source.as_ptr() as usize);
        calls.set(calls.get() + 1);
        if source == "α🙂z" {
            fixture(vec![TextEdit::replace(2, 6, "🌱")])
        } else {
            assert_eq!(source, "α🌱z");
            fixture(Vec::new())
        }
    };

    document.produce(&mut producer);
    {
        let snapshot = document.snapshot().unwrap();
        assert_eq!(snapshot.root().source().as_ptr() as usize, buffer.get());
        assert_eq!(snapshot.version(), 0);
        assert_eq!(snapshot.key().1, 0);
    }
    let fixed = document.apply_fixes().unwrap();
    assert_eq!(fixed, "α🌱z");
    document.accept(fixed, &mut producer);
    let current = document.snapshot().unwrap();
    assert_eq!(calls.get(), 2);
    assert_eq!(current.root().source().as_ptr() as usize, buffer.get());
    assert_eq!(current.version(), 1);
    assert_eq!(current.key().1, 1);
    assert!(document.apply_fixes().is_none());
}

#[test]
fn equal_paths_and_reset_versions_do_not_reuse_a_previous_cli_owner() {
    let path = Path::new("actual/Empty.vue");
    let mut first = AutofixDocument::new(path, "".into());
    let mut reopened = AutofixDocument::new(path, "".into());
    first.produce(&mut |_, _| fixture(vec![TextEdit::insert(0, "!")]));
    reopened.produce(&mut |_, _| fixture(vec![TextEdit::insert(0, "!")]));
    let original = first.snapshot().unwrap();
    let current = reopened.snapshot().unwrap();
    assert_eq!(original.version(), current.version());
    let selected = original
        .select_edits([(Span::new(0, 0), "!")])
        .unwrap()
        .unwrap();
    // Reuse even the same physical empty root to isolate the actual owner key.
    let foreign = VersionedSource::new(current.key(), current.version(), original.root());
    assert_eq!(
        selected.as_edit_set().check_current(foreign),
        Err(EditError::SnapshotMismatch),
    );
    assert_eq!(
        selected.as_edit_set().apply(foreign),
        Err(EditError::SnapshotMismatch),
    );
}

#[test]
fn original_unicode_crlf_and_ordered_insertions_match_the_legacy_cli_policy() {
    let mut document = AutofixDocument::new(Path::new("actual/App.vue"), "α🙂z\r\n".into());
    let mut edits = Some(vec![
        TextEdit::replace(1, 2, "invalid boundary"),
        TextEdit::replace(6, 2, "reversed"),
        TextEdit::replace(0, u32::MAX, "outside source"),
        TextEdit::insert(2, "A"),
        TextEdit::insert(2, "B"),
        TextEdit::replace(2, 6, "🌱"),
        TextEdit::replace(2, 6, "loses overlap"),
        TextEdit::insert(6, "!"),
    ]);
    document.produce(&mut |_, source| {
        assert_eq!(source, "α🙂z\r\n");
        fixture(edits.take().unwrap())
    });
    let fixed = document.apply_fixes();
    assert_eq!(fixed.as_deref(), Some("αAB🌱!z\r\n"));
    assert_eq!(fixed, apply_lint_fixes(&document.source, document.result()),);
}

#[test]
fn no_plan_is_available_without_a_producer_or_from_an_empty_fix() {
    let mut document = AutofixDocument::new(Path::new("actual/App.vue"), "original".into());
    assert!(document.result().diagnostics.is_empty());
    assert_eq!(document.result().error_count, 0);
    assert_eq!(document.result().warning_count, 0);
    assert!(document.apply_fixes().is_none());
    document.produce(&mut |_, source| {
        assert_eq!(source, "original");
        fixture(Vec::new())
    });
    assert!(document.apply_fixes().is_none());
    assert_eq!(document.revision, 0);
    assert_eq!(document.source, "original");
}

#[test]
fn invalid_only_raw_batches_keep_the_buffer_revision_and_single_producer_call() {
    for text in ["", "α🙂z", "abcdefghijklmnopqrstuvwx"] {
        let path = Path::new("actual/InvalidOnly.vue");
        let mut document = AutofixDocument::new(path, text.into());
        let calls = Cell::new(0);
        let mut producer = |actual: &Path, source: &str| {
            assert_eq!(actual, path);
            assert_eq!(source, text);
            calls.set(calls.get() + 1);
            let mut edits = vec![
                TextEdit::replace(2, 1, "reversed"),
                TextEdit::replace(0, u32::MAX, "outside source"),
            ];
            if text == "α🙂z" {
                edits.push(TextEdit::replace(1, 2, "not a character boundary"));
            }
            fixture(edits)
        };
        document.produce(&mut producer);
        let original_buffer = document.source.as_ptr();
        assert!(document.apply_fixes().is_none());
        assert!(apply_lint_fixes(&document.source, document.result()).is_none());
        stabilize_document(&mut document, &mut producer);
        assert_eq!(calls.get(), 1);
        assert_eq!(document.revision, 0);
        assert_eq!(document.source.as_str(), text);
        assert_eq!(document.source.as_ptr(), original_buffer);
        assert_eq!(document.result().warning_count, 1);
        assert_eq!(document.result().diagnostics.len(), 1);
    }
}
