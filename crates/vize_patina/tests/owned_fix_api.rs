use vize_l0::diag::{Fix as OwnedFix, TextEdit as OwnedEdit};
use vize_patina::{Fix, LintDiagnostic, TextEdit};

#[test]
fn public_patina_fix_paths_accept_the_actual_l0_owned_type_without_conversion() {
    let edit: TextEdit = OwnedEdit::insert(1, "first");
    let fix: Fix = OwnedFix::with_edits("same type", vec![edit, TextEdit::insert(1, "second")]);
    let diagnostic =
        LintDiagnostic::warn("vue/no-multi-spaces", "compatibility", 0, 2).with_fix(fix);
    let original = diagnostic.fix.unwrap();
    let owned: OwnedFix = original;
    assert_eq!(owned.apply("ab"), "asecondfirstb");
    assert_eq!(
        serde_json::to_string(&owned).unwrap(),
        r#"{"message":"same type","edits":[{"start":1,"end":1,"new_text":"first"},{"start":1,"end":1,"new_text":"second"}]}"#,
    );
    let message: vize_carton::String = owned.message;
    let canonical: vize_l0::String = message;
    assert_eq!(canonical, "same type");
    let legacy_span: vize_carton::Span = vize_l0::Span::new(1, 2);
    let canonical_span: vize_l0::Span = legacy_span;
    assert_eq!(canonical_span, vize_l0::Span::new(1, 2));
}
