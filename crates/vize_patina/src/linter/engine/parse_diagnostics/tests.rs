use super::*;
use crate::Severity;
use vize_l0::Allocator;

#[derive(Debug, PartialEq, Eq)]
struct Observed {
    message: String,
    severity: Severity,
    start: u32,
    end: u32,
}

/// The preserved parser with the HTML tree construction a browser applies to
/// an in-DOM template.
fn legacy(source: &str) -> Vec<Observed> {
    preserved(source, true)
}

/// The preserved parser on a Vue template, which it builds as written.
fn legacy_component(source: &str) -> Vec<Observed> {
    preserved(source, false)
}

fn preserved(source: &str, html_tree_construction: bool) -> Vec<Observed> {
    let allocator = Allocator::new();
    let options = vize_armature::ParserOptions {
        html_tree_construction,
        ..vize_armature::ParserOptions::default()
    };
    let (_, errors) = vize_armature::Parser::with_options(&allocator, source, options).parse();
    errors
        .iter()
        .filter(|error| !error.is_compatibility_notice())
        .map(|error| {
            let source_len = source.len() as u32;
            let (raw_start, raw_end) = error
                .loc
                .as_ref()
                .map(|loc| (loc.span.start, loc.span.end))
                .unwrap_or((0, 0));
            let (start, end) = if source_len == 0 {
                (0, 0)
            } else {
                let start = raw_start.min(source_len.saturating_sub(1));
                let end = raw_end
                    .max(raw_start.saturating_add(1))
                    .max(start.saturating_add(1))
                    .min(source_len);
                (start, end)
            };
            // The Vue 3 dialect fails the build on every parser error,
            // including the duplicate attribute the preserved parser recovers.
            Observed {
                message: error.message.to_string(),
                severity: Severity::Error,
                start,
                end,
            }
        })
        .collect()
}

/// Vue builds a Vue template as written, so only an in-DOM template is
/// fostered.
const FOSTER: &str = "Foster parenting moved this element before the nearest open table.";

fn vue_error(message: &str, start: u32, end: u32) -> Observed {
    Observed {
        message: message.into(),
        severity: Severity::Error,
        start,
        end,
    }
}

fn l1(source: &str) -> Vec<Observed> {
    observe(source, false)
}

fn l1_in_dom(source: &str) -> Vec<Observed> {
    observe(source, true)
}

fn observe(source: &str, in_dom: bool) -> Vec<Observed> {
    let allocator = Allocator::new();
    let parsed = if in_dom {
        crate::markup::LintInput::lower_in_dom(&allocator, source)
    } else {
        crate::markup::LintInput::lower(&allocator, source)
    };
    let linter = Linter::new().with_enabled_rules(Some(vec![TEMPLATE_PARSE_RULE.into()]));
    let mut result = linter.l1_template_parse_lint_result("diagnostics.vue", source, &parsed);
    linter.append_compatibility_template_parse_diagnostics(&mut result, source, &parsed);
    result
        .diagnostics
        .into_iter()
        .map(|diagnostic| Observed {
            message: diagnostic.message.to_string(),
            severity: diagnostic.severity,
            start: diagnostic.start,
            end: diagnostic.end,
        })
        .collect()
}

const CASES: [&str; 66] = [
    "",
    "<",
    "<div",
    "<!-- unfinished",
    "<div answer=>",
    "<div :[answer>",
    "{{ answer",
    "<div first\"second>",
    "<div answer=one\"two>",
    "<div =answer>",
    "<div first=one second=two>",
    "<div first=one SECOND=two first=three>",
    "<!-- --!>",
    "<!wat>",
    "</div>",
    "<div>",
    "<div><span></div>",
    "<div v-on.></div>",
    "<div v-></div>",
    "<div />",
    "<div first= second=>",
    "<div><span answer=></div>",
    "<div><span></div></span>",
    "<p><div></div></p>",
    "<ul><li>one<li>two</ul>",
    "<dl><dt>term<dd>value</dl>",
    "<select><option>one<option>two</select>",
    "<table><tbody><tr><td>cell</table>",
    "<b><i>text</b></i>",
    "<a><a>nested</a></a>",
    "<button><button>nested</button></button>",
    "<form><form>nested</form></form>",
    "<svg><g></svg>",
    "<div v-on. v-></div>",
    "<div :answer=one :answer=two></div>",
    "<div v->{{ answer",
    "<div first=one first=two>{{ answer",
    "<form><form><",
    "<div : @ # .></div>",
    "<div v-.foo></div>",
    "<div v-:arg></div>",
    "<div v-on..stop></div>",
    "<div v-on...></div>",
    "<div first=one FIRST=two></div>",
    "<div v-pre><span v->{{ raw }}</span></div>",
    "<div v-pre><span v-on.></span></div>",
    "<div v-pre v-if.></div>",
    "<div v-pre><span :TITLE=a :TITLE=b></span></div>",
    "</div",
    "<div></span",
    "<div></div",
    "<div></div answer>",
    "<div></div/>",
    "</>",
    "<?wat>",
    "<![CDATA[value]]>",
    "<!-->",
    "<!-- <!-- nested -->",
    "<div\0answer></div>",
    "<table><div>fostered</div></table>",
    "<table><center>fostered</center></table>",
    "<table>fostered<tr><td>cell</td></tr></table>",
    "<table><thead><th>Name</th><th>Grade</th></thead></table>",
    "<math><annotation-xml><table><html></html></table></annotation-xml></math>",
    "<table><tbody><template v-for=x><div></div></template></tbody></table>",
    "<table><tbody><template><div></div></template></tbody></table>",
];

#[test]
fn l1_in_dom_diagnostics_match_the_preserved_parser() {
    let mismatches = CASES
        .into_iter()
        .filter_map(|source| {
            let actual = l1_in_dom(source);
            let expected = legacy(source);
            (actual != expected)
                .then(|| format!("{source:?}\n  L1: {actual:?}\n  preserved: {expected:?}"))
        })
        .collect::<std::vec::Vec<_>>();
    assert!(mismatches.is_empty(), "{}", mismatches.join("\n"));
}

#[test]
fn a_vue_template_reports_what_vue_reports() {
    // Vue builds a template as written: no implied end tag, ignored nested
    // form, adoption agency or foster parenting. These are Vue 3.5's
    // `baseParse` errors, except that a `<p>`, `<li>` or other optional end
    // tag left open stays with `vue/html-end-tags`, as Vue 2 and in-DOM do.
    // Every other case reports what the in-DOM parse reports.
    let missing = "Element is missing end tag.";
    let as_written = |source: &str| match source {
        "<p><div></div></p>" | "<form><form>nested</form></form>" => Some(Vec::new()),
        "<b><i>text</b></i>" => Some(vec![
            vue_error(missing, 3, 6),
            vue_error("Invalid end tag.", 14, 18),
        ]),
        "<form><form><" => Some(vec![
            vue_error(
                "Unexpected end of input after `<`; treating it as text so parsing can continue.",
                12,
                13,
            ),
            vue_error(missing, 6, 12),
            vue_error(missing, 0, 6),
        ]),
        _ => None,
    };
    for source in CASES {
        let mut in_dom = l1_in_dom(source);
        in_dom.retain(|observed| observed.message != FOSTER);
        let expected = as_written(source).unwrap_or(in_dom);
        assert_eq!(l1(source), expected, "{source:?}");
    }
}

#[test]
fn a_duplicate_attribute_is_an_error_in_every_vue_dialect() {
    let source = "<div first=one FIRST=two></div>";
    let allocator = Allocator::new();
    let parsed = crate::markup::LintInput::lower(&allocator, source);
    for version in [None, Some(vize_l0::config::VueVersion::V2)] {
        let linter = Linter::new().with_vue_version(version);
        let result = linter.l1_template_parse_lint_result("diagnostics.vue", source, &parsed);
        let severities: Vec<_> = result
            .diagnostics
            .iter()
            .map(|diagnostic| diagnostic.severity)
            .collect();
        assert_eq!(severities, [Severity::Error], "{version:?}");
    }
}

#[test]
fn a_vue_template_matches_the_preserved_component_parse() {
    // The compiler's parser builds a Vue template as written too, so lint and
    // compile report the same parse diagnostics.
    for source in CASES {
        assert_eq!(l1(source), legacy_component(source), "{source:?}");
    }
}

#[test]
fn a_vue_template_is_never_fostered() {
    // Vue compiles `<draggable tag="tbody">` as a component inside the table
    // (vue-draggable-next, vuestic-ui). A browser parsing it as HTML would
    // move the custom element before the table, so an in-DOM template keeps
    // the notice.
    let source =
        "<table class=\"table\"><draggable tag=\"tbody\"><tr><td>1</td></tr></draggable></table>";
    assert_eq!(l1(source), Vec::<Observed>::new());
    let start = source.find("<draggable").unwrap() as u32;
    assert_eq!(
        l1_in_dom(source),
        vec![Observed {
            message: FOSTER.into(),
            severity: Severity::Error,
            start,
            end: start + "<draggable tag=\"tbody\">".len() as u32,
        }]
    );
}

#[test]
fn reports_tag_open_errors_the_preserved_parser_recovers_silently() {
    let invalid_first = |start| Observed {
        message: "Invalid first character of tag name.".into(),
        severity: Severity::Error,
        start,
        end: start + 1,
    };
    let mut expected = legacy("<1>");
    expected.push(invalid_first(0));
    assert_eq!(l1("<1>"), expected);

    let source = "<p>a < b</p><p>a <= b</p><!- note --><p>x</p><textarea>a < b</textarea><p>{{ a < b }}</p><p v-pre>a <- b</p>";
    let actual = l1(source);
    let opened = |text: &str| {
        let start = source.find(text).unwrap() as u32;
        Observed {
            message: "Incorrectly opened comment.".into(),
            severity: Severity::Error,
            start,
            end: start + text.len() as u32,
        }
    };
    assert_eq!(
        actual,
        vec![
            invalid_first(5),
            invalid_first(17),
            opened("<!- note -->"),
            invalid_first(source.find("a <- b").unwrap() as u32 + 2),
        ]
    );
}

#[test]
fn reports_control_characters_in_the_input_stream() {
    // HTML tokenizers report every control code point except ASCII
    // whitespace and U+0000, in text, attribute values and comments alike.
    let source = "<p title=\"a\u{1b}\">\u{b}a\u{7f}b<!--\u{85}-->\t\u{c}\r\n</p>";
    let control = |text: &str| {
        let start = source.find(text).unwrap() as u32;
        Observed {
            message: "Control character in input stream.".into(),
            severity: Severity::Error,
            start,
            end: start + text.len() as u32,
        }
    };
    assert_eq!(
        l1(source),
        vec![
            control("\u{1b}"),
            control("\u{b}"),
            control("\u{7f}"),
            control("\u{85}"),
        ]
    );
}

#[test]
fn reports_invalid_numeric_character_references() {
    let source = "<p>&#; &#x; &#1234567; &#0; &#3; &#xD800; &#xFFFE; &#65 &#9; &#x41;</p><p title=\"&#0;\">x</p>";
    let actual = l1(source);
    assert_eq!(
        actual
            .iter()
            .map(|diagnostic| (
                diagnostic.message.as_str(),
                &source[diagnostic.start as usize..diagnostic.end as usize]
            ))
            .collect::<Vec<_>>(),
        vec![
            ("Numeric character reference has no digits.", "&#"),
            ("Numeric character reference has no digits.", "&#x"),
            (
                "Character reference outside the Unicode range.",
                "&#1234567;"
            ),
            ("Null character reference.", "&#0;"),
            ("Control character reference.", "&#3;"),
            ("Surrogate character reference.", "&#xD800;"),
            ("Noncharacter character reference.", "&#xFFFE;"),
            ("Missing semicolon after character reference.", "&#65"),
            ("Null character reference.", "&#0;"),
        ]
    );
}

#[test]
fn accepts_empty_interpolations_and_line_comments_vue_compiles() {
    let accepted = "<p>{{ }}</p><p>{{}}</p><p :id=\"\n  id // the id\n\">x</p><p v-if=\"ok // loaded\n\">y</p><p>{{ a // c\n + 1 }}</p>";
    assert_eq!(l1(accepted), Vec::<Observed>::new());

    let rejected = "<p :id=\"id // same line\">x</p><p>{{ id // c\n}}</p><p>{{ /* c */ }}</p>";
    assert_eq!(l1(rejected).len(), 3, "{:?}", l1(rejected));
}

#[test]
fn accepts_reserved_word_identifiers_vue_rewrites_to_context_reads() {
    let accepted =
        r#"<svg :class="class" /><p>{{ class }}</p><p v-if="if" @click="class" :[class]="x" />"#;
    assert_eq!(l1(accepted), Vec::<Observed>::new());

    // Vue only rewrites the exact directive value; padding reaches its parser.
    let rejected = r#"<svg :class=" class " /><p :id="class + 1" />"#;
    assert_eq!(l1(rejected).len(), 2, "{:?}", l1(rejected));

    // Vue keeps U+0085, which Rust's `trim` strips before the span is taken.
    for rejected in [
        "<p>{{ \u{85}class }}</p>",
        "<p>{{ \u{85} }}</p>",
        "<p v-for=\"item in \u{85}class\" />",
        "<p :[\u{85}class]=\"x\" />",
    ] {
        let actual = l1(rejected);
        assert!(
            actual
                .iter()
                .any(|diagnostic| diagnostic.message == "Error parsing JavaScript expression."),
            "{rejected:?}: {actual:?}"
        );
    }
    assert_eq!(
        l1("<p>{{\n\tclass  }}</p><p v-for=\"item in  class \" />"),
        Vec::<Observed>::new()
    );

    // Vue skips an interpolation that JavaScript's `trim` leaves empty.
    for accepted in ["<p>{{ \u{a0} }}</p>", "<p>{{\u{b}}}</p>"] {
        let actual = l1(accepted);
        assert!(
            !actual
                .iter()
                .any(|diagnostic| diagnostic.message == "Error parsing JavaScript expression."),
            "{accepted:?}: {actual:?}"
        );
    }
}

#[test]
fn reports_retained_expression_and_character_reference_errors() {
    let source = r#"<p :title="a +">x</p><p>{{ a b }}</p><p>Tom &amp Jerry &unknown;</p>"#;
    let actual = l1(source);
    assert_eq!(actual.len(), 4, "{actual:?}");
    assert_eq!(
        actual
            .iter()
            .map(|diagnostic| diagnostic.message.as_str())
            .collect::<Vec<_>>(),
        vec![
            "Missing semicolon after character reference.",
            "Unknown named character reference.",
            "Error parsing JavaScript expression.",
            "Error parsing JavaScript expression.",
        ]
    );
    assert!(
        actual
            .iter()
            .all(|diagnostic| diagnostic.severity == Severity::Error)
    );
}

#[test]
fn ignores_character_reference_lookalikes_in_expressions_and_comments() {
    let source = r#"<div :title="'&unknown;'">{{ '&amp' }}</div><!-- &unknown; -->"#;

    assert_eq!(l1(source), Vec::<Observed>::new());
}

#[test]
fn reports_invalid_style_v_bind_expression() {
    let source = r#"<template><div /></template>
<style>.box { color: v-bind(theme +); }</style>"#;
    let result = Linter::default()
        .with_enabled_rules(Some(vec![TEMPLATE_PARSE_RULE.into()]))
        .lint_sfc(source, "StyleBind.vue");
    let parser = result
        .diagnostics
        .iter()
        .filter(|diagnostic| diagnostic.rule_name == TEMPLATE_PARSE_RULE)
        .collect::<Vec<_>>();
    assert_eq!(parser.len(), 1, "{:?}", result.diagnostics);
    assert_eq!(parser[0].message, "Error parsing JavaScript expression.");
    assert_eq!(
        source.get(parser[0].start as usize..parser[0].end as usize),
        Some("theme +")
    );
}

#[test]
fn quoted_style_v_bind_arguments_are_not_parser_errors() {
    let source = r#"<template><div /></template>
<style>
.a { color: v-bind("theme.color"); --quoted: v-bind('text !important v-bind(fake)'); }
</style>"#;
    let result = Linter::default()
        .with_enabled_rules(Some(vec![TEMPLATE_PARSE_RULE.into()]))
        .lint_sfc(source, "QuotedStyleBind.vue");
    assert!(
        result
            .diagnostics
            .iter()
            .all(|diagnostic| diagnostic.rule_name != TEMPLATE_PARSE_RULE),
        "{:?}",
        result.diagnostics
    );
}

#[test]
fn configured_incremental_rules_keep_parser_diagnostics_in_the_baseline() {
    let source = r#"<template><p :title="a +">{{ a b }}</p></template>"#;
    let configured = Linter::with_preset(crate::LintPreset::Incremental)
        .with_additional_rules(vec!["html/no-duplicate-class".into()])
        .lint_sfc(source, "Configured.vue");
    assert_eq!(
        configured
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.rule_name == TEMPLATE_PARSE_RULE)
            .count(),
        2
    );

    let selected_only = Linter::new()
        .with_enabled_rules(Some(vec!["html/no-duplicate-class".into()]))
        .lint_sfc(source, "Selected.vue");
    assert!(
        selected_only
            .diagnostics
            .iter()
            .all(|diagnostic| diagnostic.rule_name != TEMPLATE_PARSE_RULE)
    );
}
