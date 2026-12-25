use super::TailwindEnforceConsistentLineWrapping;
use crate::linter::{LintResult, Linter};
use crate::rule::RuleRegistry;
use crate::rules::ecosystem::tailwind::test_support::{config, config_with, fixed, found};
use vize_shared_lib::config::{ConfigDocument, TailwindEntry};

/// The rule in a project whose `linter.tailwind.entry` is `src/app.css`.
fn wrapping(
    print_width: Option<u32>,
    classes_per_line: Option<u32>,
) -> TailwindEnforceConsistentLineWrapping {
    TailwindEnforceConsistentLineWrapping::configured(config(), print_width, classes_per_line)
}

fn lint(rule: TailwindEnforceConsistentLineWrapping, source: &str) -> LintResult {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(rule));
    Linter::with_registry(registry).lint_template(source, "Card.vue")
}

const LONG: &str = "<section>\n  <div class=\"flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm\">Card</div>\n</section>";

#[test]
fn a_long_line_is_wrapped_one_level_deeper_up_to_the_print_width() {
    let result = lint(wrapping(None, None), LONG);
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
        let result = lint(wrapping(None, None), source);
        assert_eq!(found(source, &result), [], "{source}");
    }
}

#[test]
fn an_inconsistent_wrap_and_classes_per_line_are_rewrapped() {
    let source = "<div class=\"\n  flex\n  p-4 text-sm\n\">x</div>";
    let result = lint(wrapping(None, Some(2)), source);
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
    let result = lint(wrapping(Some(80), Some(2)), source);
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
        lint(wrapping(Some(80), Some(2)), &output)
            .diagnostics
            .is_empty()
    );
}

#[test]
fn files_without_a_tailwind_entry_are_left_alone() {
    let unset = TailwindEnforceConsistentLineWrapping::default();
    assert_eq!(found(LONG, &lint(unset, LONG)), []);
    let unmatched = TailwindEnforceConsistentLineWrapping::configured(
        config_with(TailwindEntry::Globs(vec![(
            "apps/web/**".into(),
            "apps/web/src/app.css".into(),
        )])),
        None,
        None,
    );
    assert_eq!(found(LONG, &lint(unmatched, LONG)), []);
}

const FIXTURE: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/linter/tailwind-line-wrapping-gate-14552"
);

/// Each pinned config, linted with every rule: the rule stays quiet without
/// `linter.tailwind` and measures against the formatter's `printWidth` unless
/// its own option says otherwise.
#[test]
fn the_pinned_configs_gate_the_rule_and_follow_the_formatter_width() {
    let read = |name: &str| {
        std::fs::read_to_string(std::path::Path::new(FIXTURE).join(name)).expect("fixture")
    };
    let pinned: serde_json::Value = serde_json::from_str(&read("cases.json")).expect("cases");
    let rule = pinned["rule"].as_str().expect("rule");
    let file = pinned["file"].as_str().expect("file");
    for case in pinned["cases"].as_array().expect("cases") {
        let name = case["name"].as_str().expect("name");
        let document: ConfigDocument =
            serde_json::from_value(case["config"].clone()).expect("config");
        let plan = document.linter_plan_with_config_rule_options();
        assert_eq!(plan.plan.base.preset.as_deref(), Some("all"), "{name}");
        let source = read(case["source"].as_str().expect("source"));
        let result = Linter::with_all()
            .with_config_rule_options(&plan.rule_options)
            .lint_sfc(&source, file);
        let messages = result
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.rule_name == rule)
            .map(|diagnostic| diagnostic.message.as_str())
            .collect::<Vec<_>>();
        let expected = case["messages"]
            .as_array()
            .expect("messages")
            .iter()
            .map(|message| message.as_str().expect("message"))
            .collect::<Vec<_>>();
        assert_eq!(messages, expected, "{name}");
    }
}
