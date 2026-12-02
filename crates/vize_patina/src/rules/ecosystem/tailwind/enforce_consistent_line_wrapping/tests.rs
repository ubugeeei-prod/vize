use super::TailwindEnforceConsistentLineWrapping;
use crate::linter::{LintResult, Linter};
use crate::rule::RuleRegistry;
use crate::rules::ecosystem::tailwind::test_support::{fixed, found};

fn lint(rule: TailwindEnforceConsistentLineWrapping, source: &str) -> LintResult {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(rule));
    Linter::with_registry(registry).lint_template(source, "Card.vue")
}

const LONG: &str = "<section>\n  <div class=\"flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm\">Card</div>\n</section>";

#[test]
fn a_long_line_is_wrapped_one_level_deeper_up_to_the_print_width() {
    let result = lint(TailwindEnforceConsistentLineWrapping::default(), LONG);
    assert_eq!(result.diagnostics.len(), 1);
    assert_eq!(
        result.diagnostics[0].message.as_str(),
        "Class list makes its line longer than 80 characters"
    );
    assert_eq!(
        fixed(LONG, &result),
        "<section>\n  <div class=\"\n    flex items-center justify-between gap-4 rounded-lg border border-slate-200\n    bg-white p-4 shadow-sm\n  \">Card</div>\n</section>"
    );
}

#[test]
fn the_wrapped_layout_and_short_lines_are_valid() {
    let wrapped = "<section>\n  <div class=\"\n    flex items-center justify-between gap-4 rounded-lg border border-slate-200\n    bg-white p-4 shadow-sm\n  \">Card</div>\n</section>";
    for source in [
        wrapped,
        "<div class=\"flex p-4\">x</div>",
        "<div :class=\"'a b c d e f g h i j k l m n o p q r s t u v w x y z aa bb cc dd ee ff gg hh ii jj'\">x</div>",
    ] {
        let result = lint(TailwindEnforceConsistentLineWrapping::default(), source);
        assert_eq!(found(source, &result), [], "{source}");
    }
}

#[test]
fn an_inconsistent_wrap_and_classes_per_line_are_rewrapped() {
    let source = "<div class=\"\n  flex\n  p-4 text-sm\n\">x</div>";
    let result = lint(
        TailwindEnforceConsistentLineWrapping::new(None, Some(2)),
        source,
    );
    assert_eq!(
        found(source, &result),
        [(
            "\n  flex\n  p-4 text-sm\n",
            "Class list is not wrapped consistently".into()
        )]
    );
    assert_eq!(
        fixed(source, &result),
        "<div class=\"\n  flex p-4\n  text-sm\n\">x</div>"
    );
}

#[test]
fn a_short_line_over_the_class_limit_names_the_limit_and_fixes_once() {
    let source = "<div class=\"flex p-4 text-sm\">x</div>";
    let result = lint(
        TailwindEnforceConsistentLineWrapping::new(Some(80), Some(2)),
        source,
    );
    assert_eq!(
        found(source, &result),
        [(
            "flex p-4 text-sm",
            "Class list has more than 2 classes on one line".into()
        )]
    );
    let output = fixed(source, &result);
    assert_eq!(output, "<div class=\"\n  flex p-4\n  text-sm\n\">x</div>");
    assert!(
        lint(
            TailwindEnforceConsistentLineWrapping::new(Some(80), Some(2)),
            &output
        )
        .diagnostics
        .is_empty()
    );
}
