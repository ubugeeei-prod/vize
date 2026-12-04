//! Real registered consumers declare whether the complete indexes are needed.

use crate::context::LintContext;
use crate::markup::{
    MarkupContext, MarkupDocument, MarkupNode, MarkupRule, MarkupRuleRequirements, MarkupTraversal,
};
use crate::rule::{Rule, RuleCategory, RuleHooks, RuleMeta, RuleRegistry};
use crate::rules::vue::NoTemplateKey;
use crate::{Linter, Severity};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicUsize, Ordering},
};
use vize_relief::ElementNode;

type Indexes = Option<(bool, bool, bool)>;
type Observations = Arc<Mutex<Vec<(&'static str, Indexes, Vec<String>)>>>;
const SOURCE: &str =
    "<section><p>Hello {{ who }} &amp; {{ count }}!</p><template key='bad'/></section>";
const TEXT_RULE: &str = "vue/no-textarea-mustache";

struct HeaderProbe {
    declaration: Option<bool>,
    full: bool,
    observations: Observations,
    packet_reads: Arc<AtomicUsize>,
}

impl MarkupRule for HeaderProbe {
    fn name(&self) -> &'static str {
        "vue/no-template-key"
    }
    fn traversal(&self) -> MarkupTraversal {
        if self.full {
            MarkupTraversal::Full
        } else {
            MarkupTraversal::Document
        }
    }
    fn markup_requirements(&self, traversal: MarkupTraversal) -> MarkupRuleRequirements {
        self.packet_reads.fetch_add(1, Ordering::SeqCst);
        let mut packet = NoTemplateKey.markup_requirements(traversal);
        if let Some(declaration) = self.declaration {
            packet.source_headers_only = declaration;
        }
        packet
    }
    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, document: &MarkupDocument) {
        self.observations.lock().unwrap().push((
            "header",
            document.template_index_readiness(),
            vec![],
        ));
        MarkupRule::enter_document(&NoTemplateKey, ctx, document);
    }
}

impl Rule for HeaderProbe {
    fn meta(&self) -> &'static RuleMeta {
        NoTemplateKey.meta()
    }
    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ELEMENT
    }
    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }
    fn enter_element<'a>(&self, _: &mut LintContext<'a>, _: &ElementNode<'a>) {
        panic!("the selected registered consumer must use its markup entry");
    }
}

struct TextProbe {
    observations: Observations,
}
static TEXT_META: RuleMeta = RuleMeta {
    name: TEXT_RULE,
    description: "ordinary undeclared document consumer",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Warning,
};
impl MarkupRule for TextProbe {
    fn name(&self) -> &'static str {
        TEXT_RULE
    }
    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Document
    }
    // No declaration: a Document/L1 consumer still owns its complete indexes.
    fn enter_document(&self, _: &mut MarkupContext<'_, '_>, document: &MarkupDocument) {
        let mut parts = Vec::new();
        document.walk_elements(&mut |element| {
            if element.tag() == "p" {
                element.walk_children(&mut |child| match child {
                    MarkupNode::Text(text) => parts.push(format!("text:{}", text.content())),
                    MarkupNode::Interpolation(_) => parts.push("interpolation".into()),
                    _ => panic!("the fixture's p children are one compound text run"),
                });
            }
        });
        self.observations.lock().unwrap().push((
            "text",
            document.template_index_readiness(),
            parts,
        ));
    }
}
impl Rule for TextProbe {
    fn meta(&self) -> &'static RuleMeta {
        &TEXT_META
    }
    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::NONE
    }
    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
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

fn expected(headers: usize, sfc: bool) -> String {
    let mut registry = RuleRegistry::new();
    for _ in 0..headers {
        registry.register(Box::new(Original));
    }
    let linter = Linter::with_registry(registry);
    let result = if sfc {
        linter.lint_sfc(&format!("<template>{SOURCE}</template>"), "Headers.vue")
    } else {
        linter.lint_template(SOURCE, "Headers.vue")
    };
    format!("{result:?}")
}

#[test]
fn actual_selected_requirement_packets_control_indexes_without_name_or_traversal_inference() {
    for (entries, indexes) in [
        (vec![(None, false)], (false, false, false)),
        (vec![(Some(false), false)], (true, true, true)),
        (
            vec![(None, false), (Some(false), false)],
            (true, true, true),
        ),
        (vec![(None, false), (None, false)], (false, false, false)),
        (vec![(Some(true), true)], (true, true, true)),
    ] {
        for sfc in [false, true] {
            let observations = Observations::default();
            let reads = Arc::new(AtomicUsize::new(0));
            let mut registry = RuleRegistry::new();
            for &(declaration, full) in &entries {
                registry.register(Box::new(HeaderProbe {
                    declaration,
                    full,
                    observations: Arc::clone(&observations),
                    packet_reads: Arc::clone(&reads),
                }));
            }
            let linter = Linter::with_registry(registry);
            let result = if sfc {
                linter.lint_sfc(&format!("<template>{SOURCE}</template>"), "Headers.vue")
            } else {
                linter.lint_template(SOURCE, "Headers.vue")
            };
            assert_eq!(format!("{result:?}"), expected(entries.len(), sfc));
            assert_eq!(
                *observations.lock().unwrap(),
                vec![("header", Some(indexes), vec![]); entries.len()]
            );
            assert_eq!(reads.load(Ordering::SeqCst), entries.len());
        }
    }
}

#[test]
fn ordinary_text_consumers_keep_all_indexes_and_complete_text_while_disabled_consumers_do_not_request_them()
 {
    let text_parts: Vec<String> = [
        "text:Hello ",
        "interpolation",
        "text: & ",
        "interpolation",
        "text:!",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    for (headers, disabled) in [(true, false), (false, false), (true, true)] {
        for sfc in [false, true] {
            let observations = Observations::default();
            let reads = Arc::new(AtomicUsize::new(0));
            let mut registry = RuleRegistry::new();
            if headers {
                registry.register(Box::new(HeaderProbe {
                    declaration: None,
                    full: false,
                    observations: Arc::clone(&observations),
                    packet_reads: Arc::clone(&reads),
                }));
            }
            registry.register(Box::new(TextProbe {
                observations: Arc::clone(&observations),
            }));
            let mut linter = Linter::with_registry(registry);
            if disabled {
                linter = linter.with_disabled_rules(vec![TEXT_RULE.into()]);
            }
            let result = if sfc {
                linter.lint_sfc(&format!("<template>{SOURCE}</template>"), "Headers.vue")
            } else {
                linter.lint_template(SOURCE, "Headers.vue")
            };
            assert_eq!(format!("{result:?}"), expected(usize::from(headers), sfc));
            let mut expected = Vec::new();
            if headers {
                expected.push(("header", Some((!disabled, !disabled, !disabled)), vec![]));
            }
            if !disabled {
                expected.push(("text", Some((true, true, true)), text_parts.clone()));
            }
            assert_eq!(*observations.lock().unwrap(), expected);
            assert_eq!(reads.load(Ordering::SeqCst), usize::from(headers));
        }
    }
}
