use crate::linter::Linter;
use crate::preset::LintPreset;

fn compare(linter: &Linter, source: &str, filename: &str) -> usize {
    let actual = linter.lint_standalone_html(source, filename);
    let expected = linter.lint_standalone_html_relief_for_test(source, filename);
    assert_eq!(
        format!("{actual:?}"),
        format!("{expected:?}"),
        "{filename}: {source}"
    );
    actual.diagnostics.len()
}

#[test]
fn standalone_markup_batch_preserves_complete_plain_and_petite_packets() {
    let mut reports = 0;
    for linter in LintPreset::ALL
        .into_iter()
        .map(Linter::with_preset)
        .chain(core::iter::once(Linter::with_all()))
    {
        for body in [
            "<img><iframe></iframe><marquee>Notice</marquee>",
            "<main><h1></h1><h3>日本語😀</h3><button @click=\"save\">Save</button></main>",
            "<label><input></label><label>Missing control</label><select><option>Choose</option></select>",
            "<div id=\"same\"></div><span id=\"same\" aria-labelledby=\"absent\"></span>",
            "<a target=\"_blank\" href=\"https://example.test\">Link</a><input autofocus tabindex=\"3\">",
            "<svg><title>Icon</title><a href=\"#icon\"><text>Open</text></a></svg>",
            "<div v-pre><img :alt=\"unknown\"><label>Verbatim</label></div><img>",
            "<div v-if=\"flag\"><img></div><!-- gap --><div v-else><iframe></iframe></div>",
            "<ul><li v-for=\"item in items\">{{ item }}</li></ul><textarea>{{ text }}</textarea>",
            "<div v-scope=\"{ count: 0 }\"><button @click=\"count++\" v-effect=\"count\">{{ count }}</button></div>",
            "<div v-scope=\"{ value: }\" v-effect.once=\"\"></div>",
            "<!-- vize-disable-next-line a11y/img-alt -->\r\n<img>\r\n<img>",
            "<!-- vize-disable a11y/img-alt --><img><!-- vize-enable a11y/img-alt --><img>",
            "<script>const value = 1; console.log(value);</script><style>.a { color: red }</style><img>",
            "<div><span><img></div>",
            "<input aria-hidden=\"true\"><input aria-hidden=\"false\"><div role=\"button\"></div>",
            "<div class=\"a a\" style=\"color:red;color:blue\"><br><br><i class=\"icon\"></i></div>",
        ] {
            for petite in [false, true] {
                let runtime = if petite {
                    "<script src=\"https://unpkg.com/petite-vue\" init></script>"
                } else {
                    ""
                };
                let source =
                    format!("<!DOCTYPE html>\r\n<html><body>{body}{runtime}</body></html>");
                reports += compare(&linter, &source, "original.html");
            }
        }
    }
    assert!(
        reports > 0,
        "the comparison must exercise emitted diagnostics"
    );
}

#[test]
fn standalone_markup_batch_preserves_selected_rules_and_unused_suppressions() {
    let linter = Linter::with_all()
        .with_enabled_rules(Some(vec![
            "a11y/img-alt".into(),
            "a11y/label-has-for".into(),
            "vue/no-inline-style".into(),
        ]))
        .with_report_unused_disable_directives(true);
    compare(
        &linter,
        concat!(
            "<!-- vize-disable-next-line a11y/img-alt -->\r\n",
            "<img>\r\n<label style=\"color:red\">Name</label>\r\n",
            "<!-- vize-disable-next-line a11y/img-alt -->\r\n",
            "<div>日本語😀</div>\r\n<img>"
        ),
        "selected.html",
    );
}

#[test]
fn standalone_complete_named_expansions_preserve_packets() {
    let linter = Linter::with_all().with_enabled_rules(Some(vec![
        "html/no-duplicate-class".into(),
        "a11y/aria-role".into(),
        "vue/no-bare-strings-in-template".into(),
    ]));
    let mut reports = 0;
    for body in [
        "<div class=\"&fjlig; fj\" title=\"&fjlig;\">&fjlig;</div>",
        "<div class=\"&NotEqualTilde; ≂̸\" aria-label=\"&NotEqualTilde;\">&NotEqualTilde;</div>",
        "<div v-pre class=\"&fjlig; fj\"><span title=\"&NotEqualTilde;\">&fjlig; &NotEqualTilde;</span></div>",
        "<table><div class=\"&fjlig; fj\">&NotEqualTilde;</div><tr><td class=\"&NotEqualTilde; ≂̸\">&fjlig;</td></tr></table>",
    ] {
        for runtime in [
            "",
            "<script src=\"https://unpkg.com/petite-vue\" init></script>",
        ] {
            let source = format!("<!DOCTYPE html><html><body>{body}{runtime}</body></html>");
            reports += compare(&linter, &source, "complete-entities.html");
        }
    }
    assert!(
        reports > 0,
        "the fixture must report decoded-value findings"
    );
}

#[test]
#[ignore = "NUL-delimited original standalone-HTML corpus"]
fn standalone_html_external_corpus_preserves_complete_packets() {
    let manifest = std::env::var_os("VIZE_STANDALONE_HTML_MANIFEST").unwrap();
    let paths = std::fs::read_to_string(manifest).unwrap();
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let default = Linter::new();
    let all = Linter::with_all();
    let mut files = 0;
    let mut reports = 0;
    for path in paths.split_terminator('\0') {
        let source = davinci_test_support::corpus::read_corpus_source(&root.join(path));
        for linter in [&default, &all] {
            reports += compare(linter, &source, path);
        }
        files += 1;
    }
    assert!(files > 0 && reports > 0);
    eprintln!("standalone HTML: {files} files, two configurations, {reports} diagnostics");
}
