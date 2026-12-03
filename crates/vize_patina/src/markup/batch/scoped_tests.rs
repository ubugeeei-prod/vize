use super::{MarkupRule, MarkupRules, MarkupTraversal, RankedMarkupRule};
use crate::context::LintContext;
use crate::diagnostic::{Fix, LintDiagnostic, TextEdit};
use crate::ir::TemplateSyntax;
use crate::linter::LintResult;
use crate::markup::{LintL2Template, MarkupContext, MarkupDocument, MarkupRuleRequirements};
use crate::output::{OutputFormat, format_results};
use crate::rule::RuleRegistry;
use std::cell::{Cell, RefCell};
use vize_l0::{Allocator, String};

struct Probe {
    index: usize,
    initial: MarkupTraversal,
    traversal: Cell<MarkupTraversal>,
    reads: RefCell<Vec<&'static str>>,
}

impl Probe {
    fn new(index: usize, traversal: MarkupTraversal) -> Self {
        Self {
            index,
            initial: traversal,
            traversal: Cell::new(traversal),
            reads: RefCell::new(Vec::new()),
        }
    }
}

impl MarkupRule for Probe {
    fn name(&self) -> &'static str {
        self.reads.borrow_mut().push("name");
        "test/scoped-batch"
    }

    fn traversal(&self) -> MarkupTraversal {
        self.reads.borrow_mut().push("traversal");
        self.traversal.replace(MarkupTraversal::Full)
    }

    fn markup_requirements(&self, traversal: MarkupTraversal) -> MarkupRuleRequirements {
        self.reads.borrow_mut().push("requirements");
        assert_eq!(traversal, self.initial);
        let mut requirements = MarkupRuleRequirements::default();
        requirements.original_element_syntax = self.index.is_multiple_of(2);
        requirements.original_listener_syntax = self.index.is_multiple_of(3);
        requirements
    }
}

#[derive(Debug, PartialEq, Eq)]
struct Plan {
    elements_and_bindings: Vec<usize>,
    attributes_and_lists: Vec<usize>,
    text_and_exits: Vec<usize>,
    interpolations: Vec<usize>,
    directives: Vec<usize>,
    conditionals: Vec<usize>,
    has_bindings: bool,
    original_elements: bool,
    original_listeners: bool,
    traversal: MarkupTraversal,
}

fn plan(batch: &MarkupRules<'_>) -> Plan {
    let ranks =
        |entries: &[&RankedMarkupRule<'_>]| entries.iter().map(|entry| entry.rank()).collect();
    Plan {
        elements_and_bindings: ranks(&batch.elements_and_bindings),
        attributes_and_lists: ranks(&batch.attributes_and_lists),
        text_and_exits: ranks(&batch.text_and_exits),
        interpolations: ranks(&batch.interpolations),
        directives: ranks(&batch.directives),
        conditionals: ranks(&batch.conditionals),
        has_bindings: batch.has_bindings,
        original_elements: batch.requires_original_element_syntax,
        original_listeners: batch.requires_original_listener_syntax,
        traversal: batch.traversal(),
    }
}

#[test]
fn scoped_population_keeps_every_traversal_rank_and_reads_metadata_once() {
    use MarkupTraversal::{
        AttributesAndLists, Batch, BatchWithConditionals, Bindings, Directives, Document, Elements,
        ElementsAndDirectives, ElementsAndInterpolations, ElementsAndText, Full,
    };
    let traversals = [
        Full,
        Elements,
        ElementsAndText,
        ElementsAndInterpolations,
        ElementsAndDirectives,
        Bindings,
        Directives,
        AttributesAndLists,
        Batch,
        BatchWithConditionals,
        Document,
    ];
    let probes: Vec<_> = traversals
        .into_iter()
        .enumerate()
        .map(|(index, traversal)| Probe::new(index, traversal))
        .collect();
    let entries: Vec<_> = probes
        .iter()
        .enumerate()
        .map(|(index, probe)| RankedMarkupRule::new(index, probe))
        .collect();
    let expected = Plan {
        elements_and_bindings: vec![0, 1, 2, 3, 4, 5, 8, 9],
        attributes_and_lists: vec![0, 7, 8, 9],
        text_and_exits: vec![0, 2, 8, 9],
        interpolations: vec![0, 3, 8, 9],
        directives: vec![0, 4, 6, 8, 9],
        conditionals: vec![0, 9],
        has_bindings: true,
        original_elements: true,
        original_listeners: true,
        traversal: BatchWithConditionals,
    };
    assert_eq!(plan(&MarkupRules::new(&entries)), expected);
    assert_eq!(MarkupRules::with_rules(&entries, plan), expected);
    for probe in &probes {
        assert_eq!(
            *probe.reads.borrow(),
            vec!["name", "traversal", "requirements"]
        );
    }
}

#[test]
fn scoped_population_preserves_custom_rule_spills_without_a_fixed_rule_limit() {
    let probe = Probe::new(0, MarkupTraversal::Full);
    let entries: Vec<_> = (0..80)
        .map(|rank| RankedMarkupRule::new(rank, &probe))
        .collect();
    let all: Vec<_> = (0..80).collect();
    let expected = Plan {
        elements_and_bindings: all.clone(),
        attributes_and_lists: all.clone(),
        text_and_exits: all.clone(),
        interpolations: all.clone(),
        directives: all.clone(),
        conditionals: all,
        has_bindings: true,
        original_elements: true,
        original_listeners: true,
        traversal: MarkupTraversal::BatchWithConditionals,
    };
    assert_eq!(plan(&MarkupRules::new(&entries)), expected);
    assert_eq!(MarkupRules::with_rules(&entries, plan), expected);
    assert_eq!(probe.reads.borrow().len(), 80 * 3);
}

struct RichPacket;

impl MarkupRule for RichPacket {
    fn name(&self) -> &'static str {
        "test/full-packet"
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Document
    }

    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, _: &MarkupDocument) {
        ctx.lint().report(
            LintDiagnostic::warn("test/full-packet", "rename element", 1, 4)
                .with_help("Use a span: 関連項目 & details")
                .with_label("related element", 1, 4)
                .with_fix(Fix::new("rename tag", TextEdit::replace(1, 4, "span"))),
        );
    }
}

fn packet(
    source: &str,
    entries: &[RankedMarkupRule<'_>],
    scoped: bool,
) -> (usize, usize, serde_json::Value) {
    let arena = Allocator::new();
    let lowered = LintL2Template::lower(&arena, source);
    let markup = lowered.markup();
    let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
    let mut lint = LintContext::new(&arena, source, "scoped.vue");
    {
        let mut context = MarkupContext::new(&mut lint, &document);
        if scoped {
            MarkupRules::with_rules(entries, |batch| {
                document.visit_with(batch, &mut context);
            });
        } else {
            let batch = MarkupRules::new(entries);
            document.visit_with(&batch, &mut context);
        }
    }
    let errors = lint.error_count();
    let warnings = lint.warning_count();
    let result = LintResult {
        filename: String::from("scoped.vue"),
        diagnostics: lint.into_diagnostics(),
        error_count: errors,
        warning_count: warnings,
    };
    let diagnostics: Vec<_> = result
        .diagnostics
        .iter()
        .map(|diagnostic| {
            let LintDiagnostic {
                rule_name,
                severity,
                message,
                start,
                end,
                help,
                labels,
                fix,
            } = diagnostic;
            let labels: Vec<_> = labels
                .iter()
                .map(|label| {
                    serde_json::json!({
                        "message": label.message.as_str(),
                        "start": label.start,
                        "end": label.end,
                    })
                })
                .collect();
            serde_json::json!({
                "rule_name": rule_name,
                "severity": severity,
                "message": message.as_str(),
                "start": start,
                "end": end,
                "help": help.as_deref(),
                "labels": labels,
                "fix": fix,
            })
        })
        .collect();
    let fields = serde_json::json!({
        "filename": result.filename.as_str(),
        "diagnostics": diagnostics,
        "error_count": errors,
        "warning_count": warnings,
    });
    let public = format_results(
        &[result],
        &[(String::from("scoped.vue"), String::from(source))],
        OutputFormat::Json,
    );
    let public: serde_json::Value = serde_json::from_str(public.as_str()).unwrap();
    (
        errors,
        warnings,
        serde_json::json!({ "full_fields": fields, "public_json": public }),
    )
}

#[test]
fn scoped_document_walk_keeps_full_result_fields_and_public_json() {
    let registry = RuleRegistry::default();
    let entries: Vec<_> = registry
        .rules()
        .iter()
        .enumerate()
        .filter_map(|(rank, rule)| {
            rule.as_markup_rule()
                .map(|rule| RankedMarkupRule::new(rank, rule))
        })
        .collect();
    assert!(!entries.is_empty());
    let mut diagnostics = 0;
    for source in [
        "<section><img/><button :title=\"name\">{{ name }}</button></section>",
        "<div v-for=\"item in items\"><span v-if=\"item.ok\">{{ item.label }}</span><span v-else>none</span></div>",
        "<div v-pre title=\"&amp;\">{{ raw }}<img/></div><!-- tail -->",
    ] {
        let original = packet(source, &entries, false);
        let scoped = packet(source, &entries, true);
        assert_eq!(scoped, original, "{source}");
        diagnostics += original.0 + original.1;
    }
    assert!(
        diagnostics > 0,
        "whole packets must include real diagnostics"
    );

    let rich = RichPacket;
    let entries = [RankedMarkupRule::new(17, &rich)];
    let original = packet("<div/>", &entries, false);
    let scoped = packet("<div/>", &entries, true);
    assert_eq!(scoped, original);
    assert_eq!((original.0, original.1), (0, 1));
    assert_eq!(
        original
            .2
            .pointer("/full_fields/diagnostics/0/fix/edits/0/new_text"),
        Some(&serde_json::json!("span"))
    );
    assert_eq!(
        original
            .2
            .pointer("/full_fields/diagnostics/0/labels/0/message"),
        Some(&serde_json::json!("related element"))
    );
    assert_eq!(
        original.2.pointer("/public_json/0/warningCount"),
        Some(&serde_json::json!(1))
    );
}

#[test]
fn scoped_empty_batch_calls_once_and_can_return_an_owned_result() {
    let entries: [RankedMarkupRule<'_>; 0] = [];
    let calls = Cell::new(0);
    let observed = &calls;
    let owned = Box::new(19usize);
    let result = MarkupRules::with_rules(&entries, move |batch| {
        observed.set(observed.get() + 1);
        assert!(batch.is_empty());
        assert_eq!(batch.traversal(), MarkupTraversal::Document);
        owned
    });
    assert_eq!(*result, 19);
    assert_eq!(calls.get(), 1);
}
