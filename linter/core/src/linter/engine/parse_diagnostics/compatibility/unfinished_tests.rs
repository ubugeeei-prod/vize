//! An expression missing a delimiter is a template parse error, in a component
//! template and in every art variant.

use super::super::TEMPLATE_PARSE_RULE;
use crate::linter::Linter;
use vize_shared_lib::cstr;

const APP: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/linter/unfinished-template-expressions/App.vue.txt"
));
const ART: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/linter/unfinished-template-expressions/Button.art.vue.txt"
));

/// The source text of every template parse error.
fn reported<'a>(source: &'a str, filename: &str) -> Vec<&'a str> {
    Linter::default()
        .with_enabled_rules(Some(vec![TEMPLATE_PARSE_RULE.into()]))
        .lint_sfc(source, filename)
        .diagnostics
        .iter()
        .map(|diagnostic| {
            assert_eq!(diagnostic.rule_name, TEMPLATE_PARSE_RULE);
            assert_eq!(diagnostic.message, "Error parsing JavaScript expression.");
            source
                .get(diagnostic.start as usize..diagnostic.end as usize)
                .unwrap_or_default()
        })
        .collect()
}

#[test]
fn a_component_template_reports_every_unfinished_expression() {
    assert_eq!(
        reported(APP, "App.vue"),
        [
            "count.toFixed(1",
            "count.toFixed(1",
            "[count",
            "count.toFixed(1",
            "`${count}",
            "count)",
        ]
    );
}

#[test]
fn an_art_variant_reports_its_unfinished_expressions() {
    assert_eq!(
        reported(ART, "Button.art.vue"),
        ["count.toFixed(1", "count +"]
    );
}

/// Text past the recursion budgets is refused for its depth, not its syntax.
#[test]
fn deeply_nested_expressions_stay_unreported() {
    let depth = 40;
    let (open, close) = ("(".repeat(depth), ")".repeat(depth));
    let source = cstr!("<template><p>{{{{ {open}1{close} }}}}</p></template>");
    assert_eq!(reported(&source, "Deep.vue"), Vec::<&str>::new());
}
