//! An end tag that closes no open element is an error on every target, as
//! `@vue/compiler-dom` 3.5 reports it. Text that only looks like one is not,
//! and the DOM and SSR modules of those controls are pinned whole.

#![expect(
    clippy::disallowed_macros,
    reason = "the test compares whole diagnostics"
)]

use vize_compiler_sfc::{
    SfcCompileOptions, SfcCompileResult, SfcError, SfcParseOptions, TemplateCompileOptions,
    compile_sfc, parse_sfc,
};

const SOURCE: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/stray-end-tag-controls/Layout.vue.txt"
);

fn compile(source: &str, ssr: bool, vapor: bool) -> Result<SfcCompileResult, SfcError> {
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(source, parse.clone()).expect("SFC");
    compile_sfc(
        &descriptor,
        SfcCompileOptions {
            parse,
            template: TemplateCompileOptions {
                ssr,
                vapor,
                ..Default::default()
            },
            vapor,
            ..Default::default()
        },
    )
}

fn module(ssr: bool) -> SfcCompileResult {
    let result = compile(SOURCE, ssr, false).expect("compile");
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    result
}

#[test]
fn ssr_module_matches_the_pinned_differential_reference() {
    assert_eq!(
        module(true).code.as_str(),
        include_str!(
            "../../../tests/_fixtures/differential/compiler/stray-end-tag-controls/module.expected.txt"
        )
    );
}

#[test]
fn text_that_looks_like_an_end_tag_compiles_unchanged() {
    assert_eq!(
        module(false).code.as_str(),
        include_str!("fixtures/stray_end_tags/dom.expected.txt")
    );
}

/// The template diagnostics of a source, whole.
fn diagnostics(template: &str, ssr: bool, vapor: bool) -> Vec<std::string::String> {
    // With a script the compiler keeps the module and lists the errors beside it.
    let source = [
        "<template>",
        template,
        "</template>\n<script setup>\nconst a = 1\n</script>\n",
    ]
    .concat();
    let errors = match compile(&source, ssr, vapor) {
        Ok(result) => result.errors,
        Err(error) => vec![error],
    };
    errors
        .iter()
        .map(|error| error.message.as_str().to_owned())
        .collect()
}

/// One `Invalid end tag.` at `offset` of a one-line template.
fn invalid_end_tag(offset: usize, tag: &str) -> std::string::String {
    let end = offset + tag.len();
    format!(
        "CompilerError {{ code: InvalidEndTag, message: \"Invalid end tag.\", loc: \
         Some(SourceLocation {{ start: Position {{ offset: {offset}, line: 1, column: {} }}, \
         end: Position {{ offset: {end}, line: 1, column: {} }}, source: \"{tag}\" }}) }}",
        offset + 1,
        end + 1
    )
}

#[test]
fn every_target_reports_a_stray_end_tag() {
    for (template, stray) in [
        ("<div>a</span></div>", &[(6, "</span>")][..]),
        ("<div></span>a</div>", &[(5, "</span>")]),
        (
            "<div><section>a</article></section></div>",
            &[(15, "</article>")],
        ),
        ("<div><Foo>a</Bar></Foo></div>", &[(11, "</Bar>")]),
        ("<div></i><p>a</p></u></div>", &[(5, "</i>"), (17, "</u>")]),
        // The tag-like string is text, so the end tag after it closes nothing.
        ("<div>{{ '<span>' }}</span></div>", &[(19, "</span>")]),
        (
            "<div>{{ '<i>' }}</i>{{ '<b>' }}</b></div>",
            &[(16, "</i>"), (31, "</b>")],
        ),
        ("<div>a</p></div>", &[(6, "</p>")]),
        ("<div>a</div></div>", &[(12, "</div>")]),
        ("<div><span>a</span></div>", &[]),
    ] {
        let located: Vec<_> = stray
            .iter()
            .map(|(offset, tag)| invalid_end_tag(*offset, tag))
            .collect();
        let reported = |prefix: &str, errors: &[std::string::String]| {
            if errors.is_empty() {
                vec![]
            } else {
                vec![[prefix, " compilation errors: [", &errors.join(", "), "]"].concat()]
            }
        };
        for ssr in [false, true] {
            assert_eq!(
                diagnostics(template, ssr, false),
                reported("Template", &located),
                "{template} ssr={ssr}"
            );
        }
        // Vapor lists the messages without their locations.
        let messages = vec!["\"Invalid end tag.\"".to_owned(); stray.len()];
        assert_eq!(
            diagnostics(template, false, true),
            reported("Vapor template", &messages),
            "{template} vapor"
        );
    }
}
