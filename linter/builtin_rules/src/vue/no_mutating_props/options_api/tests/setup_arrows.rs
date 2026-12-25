use super::{HELP, RULE, configured, diagnostic, expected, packet};
use serde_json::{Value, json};
use vize_shared_lib::cstr;

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/linter/setup-arrow-props-mutations/",
            $name
        ))
    };
}

type Operation = (&'static str, &'static str, bool);
type Case = (&'static str, &'static str, &'static [Operation]);

const CASES: &[Case] = &[
    (
        "ArrowBlock",
        fixture!("ArrowBlock.vue.txt"),
        &[
            ("props.log.push('entry')", "props.log", true),
            ("props.open = false", "props.open", false),
        ],
    ),
    (
        "ArrowExpression",
        fixture!("ArrowExpression.vue.txt"),
        &[("props.log.push('entry')", "props.log", true)],
    ),
    (
        "ArrowLexical",
        fixture!("ArrowLexical.vue.txt"),
        &[("props.open = false", "props.open", false)],
    ),
    (
        "ArrowOrdinary",
        fixture!("ArrowOrdinary.vue.txt"),
        &[("props.open = false", "props.open", false)],
    ),
    ("ArrowConfig", fixture!("ArrowConfig.vue.txt"), &[]),
    ("ArrowForeign", fixture!("ArrowForeign.vue.txt"), &[]),
];

fn findings(source: &str, operations: &[Operation], shallow: bool, sfc: bool) -> Vec<Value> {
    operations
        .iter()
        .filter(|(_, _, deep)| !shallow || !deep)
        .map(|&(operation, target, _)| {
            if sfc {
                return diagnostic(source, operation, target, "in <script>");
            }
            let start = source.find(operation).unwrap();
            json!({"rule":RULE,"severity":"error","start":start,"end":start+operation.len(),
                "message":cstr!("Unexpected mutation of prop '{target}'").as_str(),
                "help":HELP,"labels":[],"fix":null})
        })
        .collect()
}

#[test]
fn setup_arrows_keep_exact_sfc_packets_and_shallow_policy() {
    for (name, source, operations) in CASES {
        let filename = cstr!("{name}.vue");
        for shallow in [false, true] {
            assert_eq!(
                packet(&configured(shallow).lint_sfc(source, &filename)),
                expected(&filename, findings(source, operations, shallow, true))
            );
        }
    }
}

#[test]
fn setup_arrows_keep_exact_plain_and_jsx_module_packets() {
    for (name, source, operations) in CASES {
        let script = source
            .strip_prefix("<script>")
            .unwrap()
            .strip_suffix("</script>\n")
            .unwrap();
        for shallow in [false, true] {
            let linter = configured(shallow);
            let plain = cstr!("{name}.ts");
            let jsx = cstr!("{name}.tsx");
            assert_eq!(
                packet(&linter.lint_script(script, &plain)),
                expected(&plain, findings(script, operations, shallow, false))
            );
            assert_eq!(
                packet(&linter.lint_jsx(script, &jsx, vize_compiler_jsx::JsxLang::Tsx)),
                expected(&jsx, findings(script, operations, shallow, false))
            );
        }
    }
}

#[test]
fn setup_arrow_parameter_copies_keep_shared_nested_values() {
    let source = r#"<script>export default {
  props: { open: Boolean, state: Object, other: Object },
  setup: ({ open, state, ...local }) => {
    open = false;
    state.count++;
    local.open = false;
    local.other.count++;
    Object.assign(local, { open: true });
    Object.assign(local.other, { count: 2 });
    return {};
  }
}</script>"#;
    assert_eq!(
        packet(&configured(false).lint_sfc(source, "Copies.vue")),
        expected(
            "Copies.vue",
            vec![
                diagnostic(source, "state.count++", "state.count", "in <script>"),
                diagnostic(
                    source,
                    "local.other.count++",
                    "local.other.count",
                    "in <script>"
                ),
                diagnostic(
                    source,
                    "Object.assign(local.other, { count: 2 })",
                    "local.other",
                    "in <script>"
                ),
            ]
        )
    );
    assert_eq!(
        packet(&configured(true).lint_sfc(source, "Copies.vue")),
        expected("Copies.vue", vec![])
    );
}
