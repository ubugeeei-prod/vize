//! Retained local `v-for` evidence and the independent original element hook.

use super::linter;
use crate::rules::vue::{NoTemplateKey, ValidVIf};
use crate::{HelpLevel, Linter, Locale, Severity};
use vize_ast::{ElementNode, ExpressionNode, PropNode};
use vize_compiler_jsx::JsxLang;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::markup::MarkupRule;
use vize_linter_rule::rule::{Rule, RuleHooks, RuleMeta};
use vize_shared_lib::config::VueVersion;

const NAME: &str = "vue/no-template-key";

fn family() -> Vec<Box<dyn Rule>> {
    vec![Box::new(NoTemplateKey)]
}

/// The original Relief implementation, kept verbatim as the oracle.
struct Original;

impl Rule for Original {
    fn meta(&self) -> &'static RuleMeta {
        NoTemplateKey.meta()
    }
    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ELEMENT
    }
    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        if element.tag != "template" {
            return;
        }
        let has_v_for = element.props.iter().any(|prop| match prop {
            PropNode::Directive(dir) => dir.name == "for",
            _ => false,
        });
        for prop in element.props.iter() {
            match prop {
                PropNode::Attribute(attr) => {
                    if attr.name == "key" && !has_v_for {
                        ctx.error_with_help(
                            ctx.t("vue/no-template-key.message"),
                            &attr.loc,
                            ctx.t("vue/no-template-key.help"),
                        );
                    }
                }
                PropNode::Directive(dir) => {
                    if dir.name == "bind"
                        && let Some(ExpressionNode::Simple(arg)) = &dir.arg
                        && arg.is_static
                        && arg.content == "key"
                        && !has_v_for
                    {
                        ctx.error_with_help(
                            ctx.t("vue/no-template-key.message"),
                            &dir.loc,
                            ctx.t("vue/no-template-key.help"),
                        );
                    }
                }
            }
        }
    }
}

const TEMPLATES: &[&str] = &[
    r#"<template key="a"/>"#,
    r#"<template :key="a"/><template v-bind:key="b"/><template :key/>"#,
    r#"<template :key="a" key="b" v-bind:key="c" :[key]="d" KEY="e"/>"#,
    r#"<template :KEY="a" v-bind:[key]="b" v-key="c" key-name="d"/>"#,
    r#"<template .key="a" :key.prop="b" v-bind:key.camel="c" :[key].prop="d"/>"#,
    r#"<Template key="a"/><other:template key="b"/><div key="c"/>"#,
    r#"<template v-for="item in items" :key="item.id"><span/></template>"#,
    r#"<template key="a" v-for="item in items"/><template v-for="item in items" key="b"/>"#,
    r#"<template v-if="ok" :key="a"/><template v-else-if="other" key="b"/><template v-else :key="c"/>"#,
    r#"<template v-for="item in items"><template key="child"/></template>"#,
    r#"<div v-for="item in items"><template :key="item.id"/></div>"#,
    r#"<template v-for="outer in items"><template v-for="inner in outer" :key="inner.id"/></template>"#,
    r#"<template #default key="a"/><Comp><template #named :key="b"/></Comp>"#,
    r#"<template v-for key="a"/><template v-for="" key="b"/><template v-for="bad" key="c"/>"#,
    r#"<template v-for:arg.mod="item in items" :key="item"/><template v-for.="item in items" key="a"/>"#,
    r#"<template v-pre v-for="item in items" key="a" :key="b"/>"#,
    r#"<template v-for="item in items" key="a" v-pre :key="b"/>"#,
    r#"<div v-pre><template v-for="item in items" key="a" :key="b"/></div>"#,
    r#"<template v-pre><template key="a"/></template><template :key="outside"/>"#,
    r#"<template key=unquoted/><template key=""/><template :key="&quot;x&quot;"/>"#,
    r#"<svg><template key="svg"/></svg><math><template :key="math"/></math>"#,
    r#"<table><template key="a"><tr><td>x</td></tr></template></table>"#,
    r#"<p><template key="a"><div/></template></p><template key="b"/>"#,
    r#"<template key="a"><span></template></span><template :key="b">"#,
    "<!-- eslint-disable-next-line vue/no-template-key -->\r\n<template key=\"a\"/>\r\n<template :key=\"b\"/>",
    "<div title='日本語😀'>\r\n<template\r\n :key = 'é'\r\n key = '雪'\r\n/></div>",
];

const JSX: &[&str] = &[
    r#"const A = () => <template key="a"/>;"#,
    r#"const A = () => <template key={value} Key={other} v-bind:key={last}/>;"#,
    r#"const A = () => <><template key/><Template key={a}/><other:template key="b"/></>;"#,
    r#"const A = () => <template v-for={items} key={value}/>;"#,
    r#"const A = () => <template v-for:item={items} key={value}/>;"#,
    r#"const A = () => items.map(item => <template key={item.id}><template key="child"/></template>);"#,
    r#"const A = () => ok ? <template key={a}/> : <template key={b}/>;"#,
    r#"const A = () => <Comp render={<template key="argument"/>}><template key="child"/></Comp>;"#,
];

#[test]
fn local_list_carriers_and_all_projected_roots_match_the_original_hook() {
    super::assert_parity(family, TEMPLATES, JSX);
}

#[test]
fn complete_packets_keep_dialects_repairs_and_malformed_input() {
    for version in [
        None,
        Some(VueVersion::V1),
        Some(VueVersion::V2),
        Some(VueVersion::V3),
    ] {
        let actual = linter(Box::new(NoTemplateKey)).with_vue_version(version);
        let original = linter(Box::new(Original)).with_vue_version(version);
        for source in TEMPLATES {
            assert_eq!(
                format!("{:?}", actual.lint_template(source, "/元/Key.vue")),
                format!("{:?}", original.lint_template(source, "/元/Key.vue")),
                "{version:?}: {source}"
            );
            let sfc = format!(
                "<script setup>const note='日本語😀'</script>\r\n<template>{source}</template>"
            );
            assert_eq!(
                format!("{:?}", actual.lint_sfc(&sfc, "/元/Key.vue")),
                format!("{:?}", original.lint_sfc(&sfc, "/元/Key.vue")),
                "{version:?}: {sfc}"
            );
            assert_eq!(
                format!("{:?}", actual.lint_standalone_html(source, "/元/Key.html")),
                format!(
                    "{:?}",
                    original.lint_standalone_html(source, "/元/Key.html")
                ),
                "{version:?}: {source}"
            );
        }
    }
}

#[test]
fn configured_packets_and_suppressions_match_without_changing_the_oracle() {
    let source = "<!-- eslint-disable-next-line vue/no-template-key -->\r\n<template key='雪'/>\r\n<template :key='value'/>";
    for locale in [Locale::En, Locale::Ja, Locale::Zh] {
        for help in [HelpLevel::Full, HelpLevel::Short, HelpLevel::None] {
            for severity in [Severity::Warning, Severity::Error] {
                for no_inline in [false, true] {
                    let configure = |linter: Linter| {
                        linter
                            .with_locale(locale)
                            .with_help_level(help)
                            .with_rule_severity_overrides(vec![(NAME.into(), severity)])
                            .with_no_inline_config(no_inline)
                    };
                    let actual = configure(linter(Box::new(NoTemplateKey)));
                    let original = configure(linter(Box::new(Original)));
                    assert_eq!(
                        format!("{:?}", actual.lint_template(source, "/元/Key.vue")),
                        format!("{:?}", original.lint_template(source, "/元/Key.vue")),
                        "{locale:?}/{help:?}/{severity:?}/{no_inline}"
                    );
                }
            }
        }
    }
}

#[test]
fn mixed_legacy_callbacks_and_duplicate_instances_keep_the_complete_stream() {
    for reversed in [false, true] {
        let configured = |native| {
            let mut registry = crate::registry::RuleRegistry::new();
            let key = || -> Box<dyn Rule> {
                if native {
                    Box::new(NoTemplateKey)
                } else {
                    Box::new(Original)
                }
            };
            if reversed {
                registry.register(Box::new(ValidVIf));
            }
            registry.register(key());
            if !reversed {
                registry.register(Box::new(ValidVIf));
            }
            registry.register(key());
            Linter::with_registry(registry)
        };
        let actual = configured(true);
        let original = configured(false);
        let source = r#"<template key="first" v-if/><div><template v-if :key="second"/></div>"#;
        for source in [source.into(), format!("<template>{source}</template>")] {
            assert_eq!(
                format!("{:?}", actual.lint_sfc(&source, "Order.vue")),
                format!("{:?}", original.lint_sfc(&source, "Order.vue")),
                "reversed={reversed}: {source}"
            );
            assert_eq!(
                format!("{:?}", actual.lint_template(&source, "Order.vue")),
                format!("{:?}", original.lint_template(&source, "Order.vue")),
                "reversed={reversed}: {source}"
            );
        }
    }
}

#[test]
fn grouped_key_reports_keep_default_and_mixed_fix_packets() {
    let source = "<main>\r\n<!-- eslint-disable-next-line vue/no-template-key -->\r\n<template  key='雪' :key='two' v-bind:key='three' v-if/>\r\n<template key='four' :key='five'/><div v-pre><template key='literal' :key='plain'/></div><template v-for='x in xs' key='valid'/></main>";
    for defaults in [false, true] {
        for reversed in [false, true] {
            let checker = |native| {
                let key = || -> Box<dyn Rule> {
                    if native {
                        Box::new(NoTemplateKey)
                    } else {
                        Box::new(Original)
                    }
                };
                if defaults {
                    let mut checker = Linter::new();
                    if !native {
                        checker.registry.replace(key());
                    }
                    return checker;
                }
                let mut registry = crate::registry::RuleRegistry::new();
                if reversed {
                    registry.register(Box::new(crate::rules::vue::NoMultiSpaces::default()));
                }
                registry.register(key());
                registry.register(Box::new(ValidVIf));
                if !reversed {
                    registry.register(Box::new(crate::rules::vue::NoMultiSpaces::default()));
                }
                registry.register(key());
                Linter::with_registry(registry)
            };
            let actual = checker(true);
            let original = checker(false);
            for sfc in [false, true] {
                let input = if sfc {
                    format!("<template>{source}</template>")
                } else {
                    source.into()
                };
                let run = |checker: &Linter| {
                    if sfc {
                        checker.lint_sfc(&input, "Grouped.vue")
                    } else {
                        checker.lint_template(&input, "Grouped.vue")
                    }
                };
                let expected = run(&original);
                assert!(expected.diagnostics.iter().any(|entry| entry.fix.is_some()));
                assert!(
                    expected
                        .diagnostics
                        .iter()
                        .filter(|entry| entry.rule_name == NAME)
                        .count()
                        > 1
                );
                assert_eq!(
                    format!("{:?}", run(&actual)),
                    format!("{expected:?}"),
                    "defaults={defaults}/reversed={reversed}/sfc={sfc}"
                );
            }
        }
    }
}

/// Any accidental fallback to this actual registered instance's old callback
/// fails, even if its final diagnostics would happen to equal the native ones.
struct NativeOnly(NoTemplateKey);

impl Rule for NativeOnly {
    fn meta(&self) -> &'static RuleMeta {
        self.0.meta()
    }
    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ELEMENT
    }
    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(&self.0)
    }
    fn enter_element<'a>(&self, _: &mut LintContext<'a>, _: &ElementNode<'a>) {
        panic!("the admitted native consumer must not call the Relief hook");
    }
}

#[test]
fn the_actual_sfc_and_jsx_consumers_run_the_native_entry() {
    let actual = linter(Box::new(NativeOnly(NoTemplateKey)));
    let template = r#"<template :key="x"/><div v-for="item in items"><template key="child"/></div><template v-for="item in items" key="valid"/>"#;
    assert_eq!(actual.lint_template(template, "Key.vue").error_count, 2);
    let sfc = format!("<template>{template}</template>");
    assert_eq!(actual.lint_sfc(&sfc, "Key.vue").error_count, 2);
    for lang in [JsxLang::Jsx, JsxLang::Tsx] {
        let result = actual.lint_jsx(
            r#"const A = () => <template key={value}/>;"#,
            "Key.tsx",
            lang,
        );
        assert_eq!(result.error_count, 1);
    }
}

#[test]
fn repaired_unicode_and_malformed_packets_match_the_original_hook() {
    let fixtures = [
        "<div title='日本語😀'><template  key='雪' :key='é' v-if/><template key='a' :key='b'/></div>",
        "<templateé key='no'/><étemplate key='no'/><template  key='yes' :key='same'/>",
        "<table><form><template  key='first' :key='second'/></form><form><template key='last'/></form></table>",
        "<p><template  key='a'><div></p><template :key='b'><span></template></span>",
        "<div v-pre><template v-for:arg='x in xs' key='literal' :key='plain'/></div><template v-for.='x in xs' key='valid'/>",
        "<template  :key:extra='x' v-bind:key..='y' .key.='z' :[key].prop='dynamic'/>",
        "<!-- eslint-disable-next-line vue/no-template-key -->\r\n<template key='雪' :key='é'/>\r\n<template  key='last' :key='same'/>",
        "<template key='雪' :key='unterminated",
    ];
    for defaults in [false, true] {
        for reversed in [false, true] {
            let checker = |native| {
                let key = || -> Box<dyn Rule> {
                    if native {
                        Box::new(NoTemplateKey)
                    } else {
                        Box::new(Original)
                    }
                };
                if defaults {
                    let mut checker = Linter::new();
                    if !native {
                        checker.registry.replace(key());
                    }
                    return checker;
                }
                let mut registry = crate::registry::RuleRegistry::new();
                if reversed {
                    registry.register(Box::new(ValidVIf));
                }
                registry.register(key());
                registry.register(Box::new(crate::rules::vue::NoMultiSpaces::default()));
                if !reversed {
                    registry.register(Box::new(ValidVIf));
                }
                registry.register(key());
                Linter::with_registry(registry)
            };
            let actual = checker(true);
            let original = checker(false);
            for source in fixtures {
                let sfc = format!("<template>{source}</template>");
                let actual_packets = [
                    actual.lint_template(source, "/雪/Typed.vue"),
                    actual.lint_sfc(&sfc, "/雪/Typed.vue"),
                    actual.lint_standalone_html(source, "/雪/Typed.html"),
                ];
                let expected_packets = [
                    original.lint_template(source, "/雪/Typed.vue"),
                    original.lint_sfc(&sfc, "/雪/Typed.vue"),
                    original.lint_standalone_html(source, "/雪/Typed.html"),
                ];
                assert_eq!(
                    format!("{actual_packets:?}"),
                    format!("{expected_packets:?}"),
                    "defaults={defaults}/reversed={reversed}: {source}"
                );
            }
        }
    }
}

#[test]
fn the_registered_markup_entry_matches_the_original_hook() {
    let actual = linter(Box::new(NativeOnly(NoTemplateKey)));
    let original = linter(Box::new(Original));
    let source = "<div title='日本語😀'><template key='雪' :key='é' v-bind:key='three'/><template v-if='ok' key='four'/></div>";
    let expected = original.lint_template(source, "Native.vue");
    assert_eq!(expected.error_count, 4);
    assert_eq!(
        format!("{:?}", actual.lint_template(source, "Native.vue")),
        format!("{expected:?}")
    );
    let source = format!("<template>{source}</template>");
    assert_eq!(
        format!("{:?}", actual.lint_sfc(&source, "Native.vue")),
        format!("{:?}", original.lint_sfc(&source, "Native.vue"))
    );
    let source = "/* 雪😀 */ const A = () => <template key='a'/>; const B = () => <template key='b' Key='case-sensitive'/>;";
    for lang in [JsxLang::Jsx, JsxLang::Tsx] {
        let expected = original.lint_jsx(source, "Native.tsx", lang);
        assert_eq!(expected.error_count, 2);
        assert_eq!(
            format!("{:?}", actual.lint_jsx(source, "Native.tsx", lang)),
            format!("{expected:?}")
        );
    }
}
