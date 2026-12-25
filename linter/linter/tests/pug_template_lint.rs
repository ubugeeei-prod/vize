#![expect(
    clippy::disallowed_types,
    clippy::disallowed_macros,
    reason = "fixture files and signatures are std strings"
)]
#![expect(clippy::string_slice, reason = "tests assert by panicking")]
//! Davinci P4-12c — `<template lang="pug">` lints through its derived Vue
//! template. Differential: a pug SFC reports exactly the diagnostics
//! (rule, severity, message) of the same SFC with its template replaced by
//! the pinned pug's HTML rendering, and every range lands on the authored
//! pug bytes that wrote the construct.

use std::path::PathBuf;

use vize_linter::{LintResult, Linter};

/// These tests compare `jade` with its `pug` twin; the jade profile's own
/// findings (`vue/prefer-pug-lang`) are pinned in `jade_profile_lint`.
fn linter() -> Linter {
    Linter::new().with_disabled_rules(vec!["vue/prefer-pug-lang".into()])
}

fn signature(result: &LintResult) -> Vec<(String, String, String)> {
    let mut rows: Vec<_> = result
        .diagnostics
        .iter()
        .map(|diagnostic| {
            (
                diagnostic.rule_name.to_owned(),
                format!("{:?}", diagnostic.severity),
                diagnostic.message.as_str().to_owned(),
            )
        })
        .collect();
    rows.sort();
    rows
}

fn spans<'s>(result: &LintResult, source: &'s str) -> Vec<(&'static str, &'s str)> {
    result
        .diagnostics
        .iter()
        .map(|d| (d.rule_name, &source[d.start as usize..d.end as usize]))
        .collect()
}

const SCRIPT: &str = "\n<script setup>\nvar items = [1]\ndebugger\n</script>\n";

#[test]
fn pug_diagnostics_match_the_html_twin_and_land_on_pug() {
    let pug = [
        "<template lang=\"pug\">\nul\n  li(v-for=\"item in items\") {{ item }}\n</template>",
        SCRIPT,
    ]
    .concat();
    let html = [
        "<template><ul><li v-for=\"item in items\">{{ item }}</li></ul></template>",
        SCRIPT,
    ]
    .concat();
    let linter = linter();
    let (from_pug, from_html) = (
        linter.lint_sfc(&pug, "A.vue"),
        linter.lint_sfc(&html, "A.vue"),
    );
    assert!(
        !from_html.diagnostics.is_empty(),
        "the twin has findings to compare"
    );
    assert_eq!(signature(&from_pug), signature(&from_html));
    // The finding lands on the element head: the opening tag in HTML, the
    // tag name that opens the element in pug.
    assert_eq!(
        spans(&from_html, &html),
        [("vue/require-v-for-key", "<li v-for=\"item in items\">")]
    );
    assert_eq!(spans(&from_pug, &pug), [("vue/require-v-for-key", "li")]);
}

#[test]
fn jade_alias_reports_the_same_authored_diagnostics_as_pug() {
    let pug = [
        "<template lang=\"pug\">\nul\n  li(v-for=\"item in items\") {{ item }}\n</template>",
        SCRIPT,
    ]
    .concat();
    let jade = pug.replacen("lang=\"pug\"", "lang=\"JADE\"", 1);
    let linter = linter();
    let (from_pug, from_jade) = (
        linter.lint_sfc(&pug, "Pug.vue"),
        linter.lint_sfc(&jade, "Jade.vue"),
    );
    assert_eq!(signature(&from_jade), signature(&from_pug));
    assert_eq!(spans(&from_jade, &jade), [("vue/require-v-for-key", "li")]);
}

#[test]
fn dho_real_project_matches_the_pinned_eslint_plugin_vue_twin() {
    let pug = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/pug-jade-surface-audit-8908/dho-current-balance.pug.vue.txt"
    ));
    let html = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/pug-jade-surface-audit-8908/dho-current-balance.html.vue.txt"
    ));
    let evidence: serde_json::Value = serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/pug-jade-surface-audit-8908/dho-current-balance-lint-parity.json"
    )))
    .unwrap();
    let mut expected = Vec::new();
    for row in evidence["signatures"].as_array().unwrap() {
        let severity = match row["severity"].as_str().unwrap() {
            "error" => "Error",
            "warning" => "Warning",
            other => panic!("unsupported baseline severity: {other}"),
        };
        let upstream_message = row["upstreamMessage"].as_str().unwrap();
        let patina_message = row["patinaMessage"].as_str().unwrap();
        assert_eq!(patina_message, format!("{upstream_message} Element: <div>"));
        for _ in 0..row["count"].as_u64().unwrap() {
            expected.push((
                row["ruleId"].as_str().unwrap().to_owned(),
                severity.to_owned(),
                patina_message.to_owned(),
            ));
        }
    }
    expected.sort();
    let linter = linter().with_enabled_rules(Some(vec!["vue/require-v-for-key".into()]));
    for (filename, source) in [
        ("DhoPug.vue", pug.to_owned()),
        (
            "DhoJade.vue",
            pug.replacen("lang=\"pug\"", "lang=\"JADE\"", 1),
        ),
        ("DhoHtml.vue", html.to_owned()),
    ] {
        assert_eq!(signature(&linter.lint_sfc(&source, filename)), expected);
    }
}

#[test]
fn attribute_order_judges_the_authored_order_not_pugs_class_hoisting() {
    // pug renders `.card(v-if="ok")` as `<div class="card" v-if="ok">`;
    // the author wrote the class shorthand first by pug convention, and the
    // lint view keeps `v-if` where it was authored relative to `class`.
    let linter = linter();
    let rule = "vue/attribute-order";
    let count = |source: &str| {
        let result = linter.lint_sfc(source, "A.vue");
        result
            .diagnostics
            .iter()
            .filter(|d| d.rule_name == rule)
            .count()
    };
    let hoisted = "<template lang=\"pug\">\ndiv(v-if=\"ok\" class=\"card\")\n</template>\n";
    assert_eq!(count(hoisted), 0, "authored v-if before class is in order");
    let authored = "<template lang=\"pug\">\ndiv(class=\"card\" v-if=\"ok\")\n</template>\n";
    let twin = "<template><div class=\"card\" v-if=\"ok\"></div></template>\n";
    assert_eq!(
        count(authored),
        count(twin),
        "authored order lints like its HTML"
    );
    assert_eq!(count(twin), 1);
}

#[test]
fn every_matrix_fixture_lints_like_its_pug_rendered_html() {
    let root =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/_fixtures/davinci-pug/matrix");
    let mut paths: Vec<_> = std::fs::read_dir(&root)
        .expect("fixtures")
        .map(|entry| entry.expect("entry").path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "pug"))
        .collect();
    paths.sort();
    assert_eq!(paths.len(), 33);
    let linter = linter();
    let mut findings = 0;
    for path in &paths {
        let pug = std::fs::read_to_string(path).expect("pug");
        let html = std::fs::read_to_string(path.with_extension("html")).expect("html");
        let pug_sfc = ["<template lang=\"pug\">", &pug, "</template>", SCRIPT].concat();
        let html_sfc = ["<template>", &html, "</template>", SCRIPT].concat();
        let (from_pug, from_html) = (
            linter.lint_sfc(&pug_sfc, "Fixture.vue"),
            linter.lint_sfc(&html_sfc, "Fixture.vue"),
        );
        // Every rule but attribute order, which judges the authored order
        // (pug hoists `class`; see the test above), matches the twin.
        let order_blind = |result: &LintResult| {
            let mut rows = signature(result);
            rows.retain(|(rule, _, _)| rule != "vue/attribute-order");
            rows
        };
        assert_eq!(
            order_blind(&from_pug),
            order_blind(&from_html),
            "{}",
            path.display()
        );
        for diagnostic in &from_pug.diagnostics {
            assert!(diagnostic.end as usize <= pug_sfc.len() && diagnostic.start <= diagnostic.end);
        }
        findings += from_pug.diagnostics.len();
    }
    assert!(findings > 0, "the matrix exercises lint findings");
}

#[test]
fn refused_pug_and_jade_report_the_shared_lowering_errors_at_authored_bytes() {
    let root =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/_fixtures/davinci-pug/refused");
    let mut paths: Vec<_> = std::fs::read_dir(root)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "pug"))
        .collect();
    paths.sort();
    assert!(!paths.is_empty());
    for path in paths {
        let body = std::fs::read_to_string(&path).unwrap();
        let lowered = vize_ir_l1_to_l2::lower::pug::derive_template_source(&body);
        assert!(lowered.has_errors(), "{}", path.display());
        for lang in ["pug", "jade", "PuG", "JADE"] {
            let prefix = format!("<!-- 日本 🧭 -->\r\n<template lang=\"{lang}\">");
            let source = format!("{prefix}{body}</template>\r\n");
            let result = linter().lint_sfc(&source, "Refused.vue");
            let actual: Vec<_> = result
                .diagnostics
                .iter()
                .filter(|diagnostic| diagnostic.rule_name == "parser/template")
                .map(|diagnostic| {
                    (
                        diagnostic.message.as_str(),
                        diagnostic.start,
                        diagnostic.end,
                        diagnostic.severity,
                    )
                })
                .collect();
            let expected: Vec<_> = lowered
                .diagnostics
                .iter()
                .filter(|diagnostic| {
                    diagnostic.severity() == vize_shared_lib::diag::Severity::Error
                })
                .map(|diagnostic| {
                    (
                        diagnostic.message.as_str(),
                        prefix.len() as u32 + diagnostic.span.start,
                        prefix.len() as u32 + diagnostic.span.end,
                        vize_linter::Severity::Error,
                    )
                })
                .collect();
            assert_eq!(actual, expected, "{} ({lang})", path.display());
            assert!(result.has_errors(), "{} ({lang})", path.display());
            assert_eq!(
                result.error_count,
                result
                    .diagnostics
                    .iter()
                    .filter(|diagnostic| diagnostic.severity == vize_linter::Severity::Error)
                    .count()
            );
            for diagnostic in &result.diagnostics {
                assert!(
                    source
                        .get(diagnostic.start as usize..diagnostic.end as usize)
                        .is_some()
                );
                assert!(diagnostic.fix.is_none());
            }
        }
    }
}

#[test]
fn a_refused_template_keeps_complete_independent_script_and_style_diagnostics() {
    let complete =
        |result: &LintResult| -> Vec<serde_json::Value> {
            result.diagnostics.iter()
            .filter(|diagnostic| diagnostic.rule_name != "parser/template")
            .map(|diagnostic| {
                let labels: Vec<_> = diagnostic.labels.iter().map(|label| serde_json::json!({
                    "message": label.message, "start": label.start, "end": label.end,
                })).collect();
                serde_json::json!({
                    "rule_name": diagnostic.rule_name, "severity": diagnostic.severity,
                    "message": diagnostic.message, "start": diagnostic.start, "end": diagnostic.end,
                    "help": diagnostic.help, "labels": labels, "fix": diagnostic.fix,
                })
            }).collect()
        };
    let linter =
        Linter::with_preset(vize_linter::LintPreset::Incremental).with_enabled_rules(Some(vec![
            "script/prefer-ref-over-reactive".into(),
            "css/no-important".into(),
        ]));
    let refused = "include other.pug";
    let accepted = format!("div{}", " ".repeat(refused.len() - 3));
    for lang in ["pug", "jade"] {
        let source = format!(
            "<!-- 🧭 -->\r\n<template lang=\"{lang}\">\r\n{refused}\r\n</template>\r\n\
             <script setup>\r\nimport {{ reactive }} from 'vue';\r\nconst state = reactive({{ count: 0 }});\r\n</script>\r\n\
             <style>.item {{ color: red !important; }}</style>"
        );
        let control = source.replacen(refused, &accepted, 1);
        let clean_template = linter.lint_sfc(&control, "Independent.vue");
        let refused_template = linter.lint_sfc(&source, "Independent.vue");
        assert_eq!(clean_template.diagnostics.len(), 2);
        assert_eq!(complete(&refused_template), complete(&clean_template));
        assert_eq!(refused_template.error_count, clean_template.error_count + 1);
        assert_eq!(refused_template.warning_count, clean_template.warning_count);
        assert_eq!(refused_template.diagnostics.len(), 3);
    }
}

#[test]
fn pinned_original_pug_and_jade_attribute_blocks_lint_like_their_html_twin() {
    // #10428 pinned these as refusals; `&attributes` with a build-time
    // object now derives `<div id="x"></div>`, as pug renders it.
    for source in [
        include_str!(
            "../../../tests/_fixtures/differential/linter/pug-refusal-10428/App.pug.vue.txt"
        ),
        include_str!(
            "../../../tests/_fixtures/differential/linter/pug-refusal-10428/App.jade.vue.txt"
        ),
    ] {
        let twin = "<!-- 日本 🧭 -->\n<template><div id=\"x\"></div></template>\n";
        let result = linter().lint_sfc(source, "Original.vue");
        let expected = linter().lint_sfc(twin, "Original.vue");
        assert_eq!(result.filename.as_str(), "Original.vue");
        assert_eq!((result.error_count, result.warning_count), (0, 0));
        assert_eq!(signature(&result), signature(&expected));
    }
}

#[test]
fn an_unsupported_template_lang_keeps_script_style_and_style_parse_checks() {
    let linter =
        Linter::with_preset(vize_linter::LintPreset::Incremental).with_enabled_rules(Some(vec![
            "script/prefer-ref-over-reactive".into(),
            "css/no-important".into(),
            "parser/template".into(),
        ]));
    let script_and_style = "<script setup>\nimport { reactive } from 'vue';\nconst state = reactive({ count: 0 });\n</script>\n\
         <style>.item { color: red !important; }\n.x { color: v-bind(foo +); }</style>";
    let summary = |result: &vize_linter::LintResult| -> Vec<(&str, u32, u32)> {
        let mut found: Vec<_> = result
            .diagnostics
            .iter()
            .map(|diagnostic| (diagnostic.rule_name, diagnostic.start, diagnostic.end))
            .collect();
        found.sort_by_key(|&(_, start, end)| (start, end));
        found
    };
    // Same byte length, so every offset after the template lines up.
    let html = format!("<template lang=\"html\"><div/></template>\n{script_and_style}");
    let haml = format!("<template lang=\"haml\">%div  </template>\n{script_and_style}");
    assert_eq!(html.len(), haml.len());
    let from_html = linter.lint_sfc(&html, "Unsupported.vue");
    let from_haml = linter.lint_sfc(&haml, "Unsupported.vue");
    assert_eq!(
        from_html.diagnostics.len(),
        3,
        "{:?}",
        from_html.diagnostics
    );
    assert_eq!(summary(&from_haml), summary(&from_html));
}
