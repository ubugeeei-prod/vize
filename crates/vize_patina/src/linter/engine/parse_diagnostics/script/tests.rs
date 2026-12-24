use crate::linter::Linter;
use crate::preset::LintPreset;

fn rows(linter: &Linter, source: &str, filename: &str) -> Vec<(&'static str, u32, u32)> {
    let result = if filename.ends_with(".vue") {
        linter.lint_sfc(source, filename)
    } else {
        linter.lint_script(source, filename)
    };
    result
        .diagnostics
        .iter()
        .map(|diagnostic| (diagnostic.rule_name, diagnostic.start, diagnostic.end))
        .collect()
}

fn at(source: &str, text: &str) -> u32 {
    source.find(text).unwrap() as u32
}

const TEMPLATE: &str = "\n<template><p :key=\"count\">{{ label }}</p></template>\n";

#[test]
fn an_unread_script_is_one_error_and_hides_what_only_follows_from_it() {
    let linter = Linter::with_preset(LintPreset::Opinionated);
    for source in [
        "<script setup lang=\"ts\">\nconst count: number = ;\n</script>",
        "<script>\nexport default { data() { return { count: } } }\n</script>",
    ] {
        let source = [source, TEMPLATE].concat();
        let start = at(&source, if source.contains("setup") { ";" } else { "} }" });
        assert_eq!(
            rows(&linter, &source, "App.vue"),
            [("parser/script", start, start + 1)],
            "{source}"
        );
    }
}

#[test]
fn a_block_that_is_not_this_files_javascript_is_not_reported() {
    let linter = Linter::with_preset(LintPreset::Opinionated);
    for script in [
        "<script lang=\"coffee\">\ncount = -> 1 if\n</script>",
        "<script src=\"./count.js\">const = ;</script>",
        "<script setup lang=\"ts\">\nconst count = 1;\nconst label = \"\";\n</script>",
        "<script setup lang=\"ts\">\nfor await (const label of count) use(label);\n</script>",
        "<script>\n// @flow\nexport default { data: (): ?Object => null };\n</script>",
    ] {
        let source = [script, TEMPLATE].concat();
        let broken: Vec<_> = rows(&linter, &source, "App.vue")
            .into_iter()
            .filter(|row| row.0 == "parser/script")
            .collect();
        assert_eq!(broken, [], "{source}");
    }
}

#[test]
fn a_module_that_a_rule_reads_reports_its_syntax_error() {
    let linter = Linter::with_preset(LintPreset::Opinionated);
    let source = "import { nextTick } from \"vue\";\nexport const count: number = ;\nnextTick();\n";
    assert_eq!(
        rows(&linter, source, "count.ts"),
        [(
            "parser/script",
            at(source, ";\nnext"),
            at(source, ";\nnext") + 1
        )]
    );
}

#[test]
fn an_art_file_reports_its_script_once() {
    let linter = Linter::with_preset(LintPreset::Opinionated);
    let source = "<script setup lang=\"ts\">\nconst count: number = ;\n</script>\n\n<art title=\"Count\" component=\"./Count.vue\">\n  <variant name=\"Primary\" default><p>{{ count }}</p></variant>\n</art>\n";
    assert_eq!(
        rows(&linter, source, "Count.art.vue"),
        [("parser/script", at(source, ";"), at(source, ";") + 1)]
    );
}

#[test]
fn a_module_that_is_valid_in_its_own_language_is_not_reported() {
    let linter = Linter::with_preset(LintPreset::Opinionated);
    for (source, filename) in [
        (
            "import { nextTick } from \"vue\";\nexport const App = () => <p>{nextTick}</p>;\n",
            "App.js",
        ),
        (
            "import { nextTick } from \"vue\";\nexport declare const tick: typeof nextTick;\nexport const count: number;\n",
            "count.d.ts",
        ),
        (
            "declare module \"*.vue\" {\n  declare const component: object;\n  export default component;\n}\n",
            "shims.d.ts",
        ),
        (
            "const files = require(\"./files\");\nif (!files.length) return;\nfiles.forEach(check);\n",
            "check.js",
        ),
        (
            "/* @flow */\nexport const count = (value: ?number): number => value || 0;\n",
            "count.js",
        ),
        (
            "declare type Count = {\n  value: ?number;\n  next: ?Count;\n};\n",
            "flow-count.js",
        ),
        (
            "declare module \"*.css\" with { type: \"css\" } {\n  const sheet: object;\n  export default sheet;\n}\n",
            "css.d.ts",
        ),
        (
            "import source type from \"./count.wasm\";\nexport const count: object = type;\n",
            "wasm.ts",
        ),
        (
            "const [first] = await [load()];\nfor (const count of await [first]) use(count);\n",
            "await.js",
        ),
        (
            "class Count {\n  g\\u0065t\n  value() {}\n  \\u0073tatic\n  *each() {}\n}\n",
            "escaped.js",
        ),
        (
            "const count = 1;\nexport { count as \"\\\\u\", count as \"\\\\uD800\" };\n",
            "names.js",
        ),
    ] {
        let broken: Vec<_> = rows(&linter, source, filename)
            .into_iter()
            .filter(|row| row.0 == "parser/script")
            .collect();
        assert_eq!(broken, [], "{filename}");
    }
}

#[test]
fn a_broken_javascript_module_is_reported_at_its_own_error() {
    let linter = Linter::with_preset(LintPreset::Opinionated);
    for (source, broken) in [
        (
            "export const App = () => <p>{count}</p>;\nconst count = ;\n",
            ";\n",
        ),
        ("const [first] = await [load()];\nconst count = ;\n", ";\n"),
        ("class Count {\n  g\\u0065t value() {}\n}\n", "value"),
        (
            "const count = 1;\nexport { count as \"\\uD800\" };\n",
            "\"\\uD800",
        ),
    ] {
        let start = source.rfind(broken).unwrap() as u32;
        let found: Vec<_> = rows(&linter, source, "count.js")
            .into_iter()
            .filter(|row| row.0 == "parser/script")
            .map(|row| row.1)
            .collect();
        assert_eq!(found, [start], "{source}");
    }
}

#[test]
fn a_script_that_no_enabled_rule_reads_reports_its_syntax_error() {
    let linter = Linter::with_preset(LintPreset::Incremental);
    let module = "export const count: number = ;\n";
    assert_eq!(
        rows(&linter, module, "count.ts"),
        [("parser/script", at(module, ";"), at(module, ";") + 1)]
    );
    let source = [
        "<script setup lang=\"ts\">\nconst count: number = ;\n</script>",
        TEMPLATE,
    ]
    .concat();
    assert_eq!(
        rows(&linter, &source, "App.vue"),
        [("parser/script", at(&source, ";"), at(&source, ";") + 1)]
    );
}
