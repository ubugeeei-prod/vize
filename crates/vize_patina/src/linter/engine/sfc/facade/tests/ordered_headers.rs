//! Source-order publication has an explicit and narrow factory boundary.

use crate::Linter;
use crate::context::{LintContext, TemplateCommentDirectives};
use crate::markup::{
    LintInput, MarkupContext, MarkupDocument, MarkupRule, MarkupRuleRequirements, MarkupTraversal,
};
use crate::rule::{Rule, RuleHooks, RuleMeta, RuleRegistry};
use crate::rules::vue::NoTemplateKey;
use std::sync::{Arc, Mutex};
use vize_l0::{Allocator, config::VueVersion};
use vize_relief::ElementNode;

type Counts = Arc<Mutex<Vec<usize>>>;
struct Header {
    ordered: bool,
    source_only: bool,
    counts: Counts,
}
impl MarkupRule for Header {
    fn name(&self) -> &'static str {
        "vue/no-template-key"
    }
    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Document
    }
    fn markup_requirements(&self, _: MarkupTraversal) -> MarkupRuleRequirements {
        MarkupRuleRequirements {
            source_headers_only: self.source_only,
            ordered_source_headers: self.ordered,
            ..MarkupRuleRequirements::default()
        }
    }
    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, document: &MarkupDocument) {
        self.counts
            .lock()
            .unwrap()
            .push(ctx.lint().recorded_template_callback_count().unwrap());
        MarkupRule::enter_document(&NoTemplateKey, ctx, document);
    }
}
impl Rule for Header {
    fn meta(&self) -> &'static RuleMeta {
        NoTemplateKey.meta()
    }
    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ELEMENT
    }
    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }
    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        Rule::enter_element(&NoTemplateKey, ctx, element);
    }
}
struct Original;
impl Rule for Original {
    fn meta(&self) -> &'static RuleMeta {
        NoTemplateKey.meta()
    }
    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ELEMENT
    }
    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        Rule::enter_element(&NoTemplateKey, ctx, element);
    }
}

fn linter(ordered: bool, source_only: bool, entries: usize, counts: &Counts) -> Linter {
    let mut registry = RuleRegistry::new();
    for _ in 0..entries {
        registry.register(Box::new(Header {
            ordered,
            source_only,
            counts: Arc::clone(counts),
        }));
    }
    Linter::with_registry(registry)
}
fn original(entries: usize) -> Linter {
    let mut registry = RuleRegistry::new();
    for _ in 0..entries {
        registry.register(Box::new(Original));
    }
    Linter::with_registry(registry)
}

#[test]
fn single_explicit_stream_preserves_complete_original_packets_on_both_vue_versions() {
    for source in [
        "<main><template key='雪' :key='x' .key='y'/><template :key.prop='z'/></main>",
        "<template v-for='item in items' key='ok'/><template :[key]='dynamic'/>",
        "<section v-pre><template key='a' :key='b'/><template v-for='x' key='c'/></section>",
        "<div><template v-if='ok' key='first'/><template v-else :key='second'/></div>",
        "<template key='a' key='b' v-bind:key..='c'/><template v-for.[ key='d'/>",
        "<!-- 日本語😀 --><template key='a'/>{{ value }}<template :key='b'/>",
    ] {
        for version in [None, Some(VueVersion::V2)] {
            for sfc in [false, true] {
                for (ordered, source_only, entries) in [
                    (true, true, 1),
                    (false, true, 1),
                    (true, false, 1),
                    (true, true, 2),
                ] {
                    let counts = Counts::default();
                    let candidate =
                        linter(ordered, source_only, entries, &counts).with_vue_version(version);
                    let old = original(entries).with_vue_version(version);
                    let text = if sfc {
                        vize_l0::cstr!("<template>{source}</template>")
                    } else {
                        source.into()
                    };
                    let actual = if sfc {
                        candidate.lint_sfc(&text, "Ordered.vue")
                    } else {
                        candidate.lint_template(&text, "Ordered.vue")
                    };
                    let expected = if sfc {
                        old.lint_sfc(&text, "Ordered.vue")
                    } else {
                        old.lint_template(&text, "Ordered.vue")
                    };
                    assert_eq!(
                        vize_l0::cstr!("{actual:?}"),
                        vize_l0::cstr!("{expected:?}"),
                        "{text}"
                    );
                    assert_eq!(counts.lock().unwrap().len(), entries);
                    if !ordered || !source_only || entries != 1 {
                        assert!(counts.lock().unwrap().iter().all(|count| *count > 0));
                    }
                }
            }
        }
    }
}

#[test]
fn inventory_is_omitted_only_for_an_actual_singleton_and_unchanged_source_shape() {
    let source = "<main><template key='a' :key='b'/><template key='c'/></main>";
    for (ordered, source_only, entries, empty) in [
        (true, true, 1, true),
        (false, true, 1, false),
        (true, false, 1, false),
        (true, true, 2, false),
    ] {
        let counts = Counts::default();
        let candidate = linter(ordered, source_only, entries, &counts);
        let actual = candidate.lint_template(source, "Ordered.vue");
        let expected = original(entries).lint_template(source, "Ordered.vue");
        assert_eq!(vize_l0::cstr!("{actual:?}"), vize_l0::cstr!("{expected:?}"));
        assert_eq!(counts.lock().unwrap().len(), entries);
        assert!(
            counts
                .lock()
                .unwrap()
                .iter()
                .all(|count| (*count == 0) == empty)
        );
    }
    // A one-entry selected prefix is not an actual singleton registry.
    let counts = Counts::default();
    let candidate = linter(true, true, 2, &counts);
    let arena = Allocator::new();
    let input = LintInput::lower(&arena, source);
    input.lint_template().with_compatibility_root(|root| {
        let mut header = None;
        let mut context = LintContext::new(&arena, source, "Ordered.vue");
        context.enable_callback_order();
        super::super::dispatch_template_rules(
            &candidate,
            &mut context,
            super::super::Dispatch {
                root,
                l2: &input,
                header: &mut header,
                analysis: None,
                rules: super::super::RULES,
                rule_count: 1,
            },
        );
        assert!(context.recorded_template_callback_count().unwrap() > 0);
    });
    assert_eq!(counts.lock().unwrap().len(), 1);
}

#[test]
fn directive_markers_errors_and_repairs_keep_inventory_and_full_packets() {
    for source in [
        "<!-- eslint-disable-next-line vue/no-template-key -->\n<template key='a'/><template key='b'/>",
        "{{ /* eslint-disable vue/no-template-key */ value }}<template key='a'/>",
        "<!-- @vize:ignore-start -->\n<template key='a'/>\n<!-- @vize:ignore-end --><template key='b'/>",
        "<main><template key='a' :key=><span></main></span>",
        "<div><b><p>x</b></p></div><template key='positive-tail'></template>",
    ] {
        let arena = Allocator::new();
        let input = LintInput::lower(&arena, source);
        assert!(
            TemplateCommentDirectives::new(input.surface()).requires_callback_walk()
                || !input.surface_errors().is_empty(),
            "an actual owner must establish the refusal witness"
        );
        let counts = Counts::default();
        let candidate = linter(true, true, 1, &counts);
        let expected = original(1).lint_template(source, "Ordered.vue");
        let actual = candidate.lint_template(source, "Ordered.vue");
        assert_eq!(
            vize_l0::cstr!("{actual:?}"),
            vize_l0::cstr!("{expected:?}"),
            "{source}"
        );
        assert_eq!(counts.lock().unwrap().len(), 1);
        assert!(counts.lock().unwrap()[0] > 0, "refused stream: {source}");
    }
}

#[test]
fn vue_tables_without_repairs_retain_the_single_stream_and_complete_original_packets() {
    let source =
        "<table><div><template key='a'/></div><tr><td><template key='b'/></td></tr></table>";
    let arena = Allocator::new();
    let (_, authored, errors) = vize_l1::markup::parse_with_authored_diagnostics(&arena, source);
    assert!(
        authored.is_none(),
        "Vue Template construction does not foster table children"
    );
    assert!(errors.is_empty());
    let counts = Counts::default();
    let actual = linter(true, true, 1, &counts).lint_template(source, "Ordered.vue");
    let expected = original(1).lint_template(source, "Ordered.vue");
    assert_eq!(vize_l0::cstr!("{actual:?}"), vize_l0::cstr!("{expected:?}"));
    assert_eq!(*counts.lock().unwrap(), vec![0]);
}

#[test]
fn an_actual_authored_repair_retains_inventory_and_complete_original_diagnostics() {
    let source = "<p><div><template key='a'></template></div></p>";
    let arena = Allocator::new();
    let (_, authored, _) = vize_l1::markup::parse_in_dom_with_authored_diagnostics(&arena, source);
    assert!(
        authored.is_some(),
        "the DOM owner repairs the optional p close"
    );
    let counts = Counts::default();
    let candidate = linter(true, true, 1, &counts);
    let input = LintInput::lower_in_dom(&arena, source);
    assert!(!input.source_headers_have_original_shape());
    // Exercise the private source-shape boundary with its real repaired owner.
    // Public standalone HTML retains its separate Relief admission below.
    let dispatch = |linter: &Linter| {
        input.lint_template().with_compatibility_root(|root| {
            let mut header = None;
            let mut context = LintContext::new(&arena, source, "Repaired.vue");
            context.enable_callback_order();
            super::super::dispatch_template_rules(
                linter,
                &mut context,
                super::super::Dispatch {
                    root,
                    l2: &input,
                    header: &mut header,
                    analysis: None,
                    rules: super::super::RULES,
                    rule_count: 1,
                },
            );
            context.into_diagnostics()
        })
    };
    let actual = dispatch(&candidate);
    let expected = dispatch(&original(1));
    assert!(
        expected
            .iter()
            .any(|diagnostic| diagnostic.rule_name == "vue/no-template-key")
    );
    assert_eq!(vize_l0::cstr!("{actual:?}"), vize_l0::cstr!("{expected:?}"));
    assert_eq!(counts.lock().unwrap().len(), 1);
    assert!(counts.lock().unwrap()[0] > 0);
}

#[test]
fn html_repair_and_disabled_consumers_preserve_original_packets() {
    for source in [
        "<p><div><template key='a'></template></div></p>",
        "<table><tr><td><template key='a'></template></td></tr><div><template key='b'></template></div></table>",
        "<select><div v-pre><template key='a' :key='b'></template></div><option>x</select>",
    ] {
        let counts = Counts::default();
        let candidate = linter(true, true, 1, &counts);
        let text = vize_l0::cstr!("{source}<template key='positive-tail'></template>");
        let actual = candidate.lint_standalone_html(&text, "Ordered.html");
        let expected = original(1).lint_standalone_html(&text, "Ordered.html");
        assert!(
            expected
                .diagnostics
                .iter()
                .any(|diagnostic| diagnostic.rule_name == "vue/no-template-key")
        );
        // Standalone HTML still owns its original Relief facade admission;
        // the new declaration does not widen it into this Vue source path.
        assert!(counts.lock().unwrap().is_empty());
        assert_eq!(
            vize_l0::cstr!("{actual:?}"),
            vize_l0::cstr!("{expected:?}"),
            "{source}"
        );
    }
    let counts = Counts::default();
    let disabled =
        linter(true, true, 1, &counts).with_disabled_rules(vec!["vue/no-template-key".into()]);
    let old = original(1).with_disabled_rules(vec!["vue/no-template-key".into()]);
    let source = "<template key='a'/>";
    assert_eq!(
        vize_l0::cstr!("{:?}", disabled.lint_template(source, "Ordered.vue")),
        vize_l0::cstr!("{:?}", old.lint_template(source, "Ordered.vue"))
    );
    assert!(counts.lock().unwrap().is_empty());
}
