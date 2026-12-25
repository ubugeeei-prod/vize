//! Original listener policy remains exact through every supported markup owner.

use super::linter;
use crate::linter::{LintResult, Linter};
use crate::rules::vue::configured::NoRestrictedVOn;
use vize_compiler_jsx::JsxLang;
use vize_linter_rule::context::{LintContext, TemplateDocumentKind};
use vize_linter_rule::ir::TemplateSyntax;
use vize_linter_rule::markup::{MarkupContext, MarkupDocument};
use vize_linter_rule::rule::Rule;
use vize_shared_lib::{Allocator, config::ConfigLintRuleOptions};

mod custody;
mod ordering;
mod original;
mod public_hook;

const RULE: &str = "vue/no-restricted-v-on";
const OPTIONS: &str = r#"{"vue/no-restricted-v-on":[
    {"argument":"input","modifiers":["passive","capture"],"element":"Comp","message":"Use an explicit input boundary."},
    {"argument":"click","modifiers":["stop"],"message":"No stop."},
    {"argument":"click","modifiers":["capture"],"message":""},
    "click","Click","ClickCapture","legacy-click",
    {"argument":"focus","element":"MyInput"},
    {"argument":"keyup","modifiers":["", "enter"]},
    ""
]}"#;

fn policies(options: &str) -> (Box<dyn Rule>, Box<dyn Rule>) {
    let parsed: ConfigLintRuleOptions = serde_json::from_str(options).unwrap();
    let options = parsed.configured_vue();
    let policy = options.no_restricted_v_on.as_ref().unwrap();
    (
        Box::new(NoRestrictedVOn::from_options(policy)),
        Box::new(original::NoRestrictedVOn::from_options(policy)),
    )
}

fn pair() -> (Linter, Linter) {
    let (actual, original) = policies(OPTIONS);
    (linter(actual), linter(original))
}

fn finish(ctx: LintContext<'_>, filename: &str) -> LintResult {
    LintResult {
        filename: filename.into(),
        error_count: ctx.error_count(),
        warning_count: ctx.warning_count(),
        diagnostics: ctx.into_diagnostics(),
    }
}

const TEMPLATES: &[&str] = &[
    r#"<div @click.stop="a" @click="b" v-on:click.prevent.stop="c"><MyInput @focus="d" @click.stop="e"/><input @focus="f" @[name].stop="g"/></div>"#,
    r#"<Comp @input.capture.passive="x"/><Comp @input.capture="x"/><comp @input.capture.passive="x"/>"#,
    r#"<div @Click="one" @click..stop="two" v-on:click...="three" @keyup..enter="four"/>"#,
    r#"<div @click=><span @click='日本語😀'/><span @click/><span v-on="handlers"/></div>"#,
    r#"<div v-pre @click="a"><span @click="b"/><span v-pre @click="c"/></div>"#,
    r#"<template v-if="ok" @click="a"><div @click="b"/></template><template v-else @click="c"><span @click="d"/></template>"#,
    r#"<div v-for="x in xs" @click="a"><template v-for="y in ys" @click="b"><span @click="c"/></template></div>"#,
    r#"<svg><Comp @click="a"/><foreignObject><MyInput @focus="b"/></foreignObject></svg><math><mtext><span @click="c"/></mtext></math>"#,
    "<!-- eslint-disable-next-line vue/no-restricted-v-on -->\r\n<div @click=\"a\"><span @click=\"b\"/></div>",
    "<!-- vize-disable vue/no-restricted-v-on -->\n<div @click='a'/>\n<!-- vize-enable vue/no-restricted-v-on -->\n<div @click='b'/>",
];

const JSX: &[&str] = &[
    r#"const A = () => <button onClick={h} onClickCapture={h} onClickPassive={h}/>;"#,
    r#"const A = () => <Comp onInputPassiveCapture={h} onInputCapture={h} onClickCapture={h}/>;"#,
    r#"const A = () => <><MyInput onFocusCapture={h}/><Foo.Bar onClickCapture={h}/><other:button onClickCapture={h}/></>;"#,
    r#"const A = () => <div>{ok ? <button onClickCapture={h}/> : <span onClickCapture={h}/>}</div>;"#,
    r#"const A = () => <div>{items.map(x => <button key={x} onClickCapture={h}/>)}</div>;"#,
    r#"const A = () => <Comp render={<button onClickCapture={h}/>}><span onClickCapture={h}/></Comp>;"#,
    r#"const A = () => <Comp v-slots={{ head: () => <button onClickCapture={h}/> }}/>;"#,
    r#"const A = () => <div>{ok ? <><button onClickCapture={h}/><span/></> : <span/>}</div>;"#,
    r#"const A = () => <button onClickCapture onClick={"text"}/>;"#,
    "const A = () => <div>\n{/* eslint-disable-next-line vue/no-restricted-v-on */}\n<button onClickCapture={h}/>\n<button onClickCapture={h}/>\n</div>;",
];

#[test]
fn complete_original_template_sfc_jsx_and_recovery_packets_remain_identical() {
    for options in [OPTIONS, r#"{"vue/no-restricted-v-on":[]}"#] {
        let (actual, original) = policies(options);
        let (actual, original) = (linter(actual), linter(original));
        for source in TEMPLATES {
            assert_eq!(
                format!("{:?}", actual.lint_template(source, "Listeners.vue")),
                format!("{:?}", original.lint_template(source, "Listeners.vue")),
                "{source}",
            );
            let sfc = format!(
                "<script setup>const note='雪😀'</script>\r\n<template>{source}</template>"
            );
            assert_eq!(
                format!("{:?}", actual.lint_sfc(&sfc, "Listeners.vue")),
                format!("{:?}", original.lint_sfc(&sfc, "Listeners.vue")),
                "{sfc}",
            );
        }
        for lang in [JsxLang::Jsx, JsxLang::Tsx] {
            for source in JSX {
                assert_eq!(
                    format!("{:?}", actual.lint_jsx(source, "Listeners.tsx", lang)),
                    format!("{:?}", original.lint_jsx(source, "Listeners.tsx", lang)),
                    "{source}",
                );
            }
        }
        for (source, lang, filename) in super::jsx_corpus() {
            assert_eq!(
                format!("{:?}", actual.lint_jsx(&source, filename, lang)),
                format!("{:?}", original.lint_jsx(&source, filename, lang)),
                "{filename}: {source}",
            );
        }
    }
}

#[test]
fn full_hook_dispatch_and_document_traversal_keep_the_same_frozen_listener_packets() {
    let (actual, original) = pair();
    let full = linter(Box::new(super::all_hooks::AllHooks(policies(OPTIONS).0)));
    for source in TEMPLATES {
        for configured in [&actual, &full] {
            assert_eq!(
                format!("{:?}", configured.lint_template(source, "Hooks.vue")),
                format!("{:?}", original.lint_template(source, "Hooks.vue"))
            );
            let sfc = format!("<template>{source}</template>");
            assert_eq!(
                format!("{:?}", configured.lint_sfc(&sfc, "Hooks.vue")),
                format!("{:?}", original.lint_sfc(&sfc, "Hooks.vue"))
            );
        }
    }
    for lang in [JsxLang::Jsx, JsxLang::Tsx] {
        for source in JSX {
            for configured in [&actual, &full] {
                assert_eq!(
                    format!("{:?}", configured.lint_jsx(source, "Hooks.tsx", lang)),
                    format!("{:?}", original.lint_jsx(source, "Hooks.tsx", lang))
                );
            }
        }
    }
}

#[test]
fn normal_in_dom_listener_headers_keep_ignored_starts_frozen_scopes_and_repaired_ranges() {
    let (actual, original) = policies(OPTIONS);
    let original = linter(original);
    for source in [
        r#"<!DOCTYPE html><html><body><div @click="a"><span @click="b"/></div></body></html>"#,
        r#"<form><div @click="a"><form @click="b"><span @click="c"/></form></div></form>"#,
        r#"<table><tr @click="a"><td><span @click="b"/></td></tr></table>"#,
        r#"<p @click="a">text<div @click="b"><span @click="c"/></div>after</p>"#,
        r#"<div v-pre><span v-pre @click="a"/></div><div @click=>"#,
        r#"<MyInput @focus="a"/><myinput @focus="b"/><Comp @input.capture.passive="c"/><comp @input.capture.passive="d"/>"#,
        r#"<svg><Comp @input.capture.passive="a"/><foreignObject><MyInput @focus="b"/></foreignObject></svg><math><mtext><MyInput @focus="c"/></mtext></math>"#,
    ] {
        let arena = Allocator::new();
        let lowered = vize_linter_rule::markup::LintInput::lower_for(
            &arena,
            source,
            TemplateDocumentKind::StandaloneHtml,
        );
        let markup = lowered.markup();
        let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
        let mut ctx = LintContext::new(&arena, source, "Listeners.html");
        document.visit_with(
            actual.as_markup_rule().unwrap(),
            &mut MarkupContext::new(&mut ctx, &document),
        );
        assert_eq!(
            format!("{:?}", finish(ctx, "Listeners.html")),
            format!(
                "{:?}",
                original.lint_standalone_html(source, "Listeners.html")
            ),
            "{source}",
        );
    }
}

#[test]
fn tsrx_keeps_actual_bind_semantics_and_all_original_parse_refusals() {
    let (actual, original) = pair();
    for source in [
        "export function Page() @{\n<button onClick={handle} onClickCapture={handle}/>\n}\n",
        "export function Page() @{\n<button onClick=\"text\"/>\n}\n",
        "export function Page() @{\n<div/><span/>\n}\n",
        "export function Page() @{\n<button @click=\"handle\"/>\n}\n",
    ] {
        let expected = original.lint_tsrx(source, "Listeners.tsrx");
        assert_eq!(
            format!("{:?}", actual.lint_tsrx(source, "Listeners.tsrx")),
            format!("{expected:?}"),
            "{source}",
        );
        #[cfg(feature = "retained-tsrx")]
        {
            vize_ir_l1_to_l2::lower::tsrx::with_prepared(source, |prepared| {
                for configured in [&actual, &original] {
                    assert_eq!(
                        format!(
                            "{:?}",
                            configured.lint_prepared_tsrx(&prepared, "Listeners.tsrx")
                        ),
                        format!("{expected:?}"),
                        "{source}",
                    );
                }
            });
        }
    }
}
