//! Template attribute-syntax rules read HTML attribute text. A JSX attribute
//! is JavaScript, so those rules and their fixes stay off `.jsx` and `.tsx`.

use vize_compiler_jsx::JsxLang;
use vize_linter::rules::{HyphenationStyle, vue::AttributeHyphenation};
use vize_linter::{LintPreset, LintResult, Linter, RuleRegistry};

const TSX: &str = include_str!(
    "../../../tests/_fixtures/differential/linter/jsx-attribute-syntax/Counter.tsx.txt"
);
const SFC: &str = include_str!(
    "../../../tests/_fixtures/differential/linter/jsx-attribute-syntax/Counter.vue.txt"
);
const RULES: [&str; 4] = [
    "vue/attribute-hyphenation",
    "vue/html-quotes",
    "vue/html-self-closing",
    "vue/require-v-for-key",
];

fn linter() -> Linter {
    Linter::with_preset(LintPreset::Incremental)
        .with_enabled_rules(Some(RULES.iter().map(|rule| (*rule).into()).collect()))
}

/// Each finding as `(rule, reported text, replacement texts of its fix)`.
fn findings<'a>(source: &'a str, result: &'a LintResult) -> Vec<(&'a str, &'a str, Vec<&'a str>)> {
    result
        .diagnostics
        .iter()
        .map(|diagnostic| {
            let text = &source[diagnostic.start as usize..diagnostic.end as usize];
            let edits = diagnostic
                .fix
                .iter()
                .flat_map(|fix| fix.edits.iter().map(|edit| edit.new_text.as_str()))
                .collect();
            (diagnostic.rule_name, text, edits)
        })
        .collect()
}

#[test]
fn jsx_attributes_are_not_rewritten_as_template_attributes() {
    for (lang, filename) in [(JsxLang::Tsx, "Counter.tsx"), (JsxLang::Jsx, "Counter.jsx")] {
        let result = linter().lint_jsx(TSX, filename, lang);
        assert_eq!(
            findings(TSX, &result),
            Vec::<(&str, &str, Vec<&str>)>::new(),
            "{filename}"
        );
    }
}

#[test]
fn jsx_strings_and_paired_empty_tags_keep_their_reports() {
    let source = "export const Card = () => (\n  <a class='card' href=\"/\">\n    <BaseIcon></BaseIcon>\n  </a>\n);\n";
    let result = linter().lint_jsx(source, "Card.jsx", JsxLang::Jsx);
    assert_eq!(
        findings(source, &result),
        vec![
            ("vue/html-quotes", "'card'", vec!["\"", "\""]),
            (
                "vue/html-self-closing",
                "<BaseIcon></BaseIcon>",
                Vec::<&str>::new()
            ),
        ]
    );
}

#[test]
fn tsrx_listeners_and_props_keep_their_camel_case() {
    let source = "import BaseButton from './BaseButton'\n\nexport function Card({ onClose, count }: { onClose: () => void; count: number }) @{\n\t<BaseButton stepLabel={count} onClick={onClose} />\n}\n";
    let result = linter().lint_tsrx(source, "Card.tsrx");
    assert_eq!(
        findings(source, &result),
        Vec::<(&str, &str, Vec<&str>)>::new()
    );
}

#[test]
fn the_camel_case_style_still_applies_to_jsx_props() {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(AttributeHyphenation::new(HyphenationStyle::Never)));
    let source = "export const Card = () => <BaseButton step-label=\"1\" onClick={close} />;\n";
    let result = Linter::with_registry(registry).lint_jsx(source, "Card.jsx", JsxLang::Jsx);
    assert_eq!(
        findings(source, &result),
        vec![(
            "vue/attribute-hyphenation",
            "step-label=\"1\"",
            vec!["stepLabel"]
        )]
    );
}

#[test]
fn jsx_lists_still_report_a_missing_key() {
    let source = TSX.replace("<li key={n} class", "<li class");
    let result = linter().lint_jsx(&source, "Counter.tsx", JsxLang::Tsx);
    assert_eq!(
        findings(&source, &result),
        vec![(
            "vue/require-v-for-key",
            "{[1, 2, 3].map((n) => (\n            <li class={{ on: n === count.value }}>{n}</li>\n          ))}",
            Vec::<&str>::new()
        )]
    );
}

#[test]
fn the_same_attributes_in_a_template_keep_their_reports_and_fixes() {
    let result = linter().lint_sfc(SFC, "Counter.vue");
    assert_eq!(
        findings(SFC, &result),
        vec![
            ("vue/html-quotes", "props.label", vec!["\"props.label\""]),
            ("vue/html-quotes", "'count'", vec!["\"", "\""]),
            (
                "vue/html-self-closing",
                "<input type=\"number\" :value='count' readonly />",
                vec![""]
            ),
            (
                "vue/attribute-hyphenation",
                ":stepLabel=\"`+${props.step ?? 1}`\"",
                vec!["step-label"]
            ),
        ]
    );
}
