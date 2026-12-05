//! Constructor counts and complete packets for shared per-input rule batches.

use super::observe_constructions;
use crate::Severity;
use crate::context::LintContext;
use crate::ir::{ByteRange, TemplateSyntax};
use crate::linter::{LintResult, Linter};
use crate::markup::{
    L2Markup, MarkupContext, MarkupDocument, MarkupElement, MarkupRule, MarkupRuleRequirements,
    MarkupRules, MarkupTraversal,
};
use crate::rule::{Rule, RuleCategory, RuleHooks, RuleMeta, RuleRegistry};
use std::sync::{Arc, Mutex};
use vize_atelier_jsx::JsxLang;
use vize_l0::Allocator;
use vize_relief::ElementNode;

type Trace = Arc<Mutex<Vec<(&'static str, &'static str)>>>;

static IR_META: RuleMeta = RuleMeta {
    name: "test/shared-ir",
    description: "shared IR batch witness",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Warning,
};
static LOWERED_META: RuleMeta = RuleMeta {
    name: "test/shared-lowered",
    description: "shared lowered batch witness",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Warning,
};

struct Probe {
    lowered: bool,
    trace: Trace,
}

impl Probe {
    fn metadata(&self) -> &'static RuleMeta {
        if self.lowered {
            &LOWERED_META
        } else {
            &IR_META
        }
    }

    fn record(&self, phase: &'static str) {
        self.trace
            .lock()
            .unwrap()
            .push((self.metadata().name, phase));
    }
}

impl MarkupRule for Probe {
    fn name(&self) -> &'static str {
        self.record("name");
        self.metadata().name
    }

    fn traversal(&self) -> MarkupTraversal {
        self.record("traversal");
        MarkupTraversal::Elements
    }

    fn markup_requirements(&self, _: MarkupTraversal) -> MarkupRuleRequirements {
        self.record("requirements");
        MarkupRuleRequirements::default()
    }

    fn enter_document(&self, _: &mut MarkupContext<'_, '_>, _: &MarkupDocument) {
        self.record("document");
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        self.record("element");
        report_element(ctx.lint(), element.tag());
    }
}

impl Rule for Probe {
    fn meta(&self) -> &'static RuleMeta {
        self.metadata()
    }

    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ELEMENT
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn jsx_needs_lowering(&self) -> bool {
        self.lowered
    }
}

/// The independent pre-migration visitor supplies the complete JSX packet.
struct LegacyProbe(Probe);

impl Rule for LegacyProbe {
    fn meta(&self) -> &'static RuleMeta {
        self.0.metadata()
    }

    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        report_element(ctx, element.tag);
    }
}

fn report_element(ctx: &mut LintContext<'_>, tag: &str) {
    // The positive fixtures have distinct root tags. Keep real authored
    // coordinates so skipping or reordering a region changes the full packet.
    let start = u32::try_from(ctx.source.find(&format!("<{tag}")).unwrap()).unwrap();
    let end = start + u32::try_from(tag.len() + 1).unwrap();
    ctx.warn_at(format!("element {tag}"), ByteRange::new(start, end));
}

fn linter(native: bool, lowered: bool, trace: &Trace) -> Linter {
    let mut registry = RuleRegistry::new();
    for lowered in [false, true].into_iter().take(if lowered { 2 } else { 1 }) {
        let probe = Probe {
            lowered,
            trace: Arc::clone(trace),
        };
        if native {
            registry.register(Box::new(probe));
        } else {
            registry.register(Box::new(LegacyProbe(probe)));
        }
    }
    Linter::with_registry(registry)
}

fn expected_trace(groups: usize, roots: usize) -> Vec<(&'static str, &'static str)> {
    let names = [IR_META.name, LOWERED_META.name];
    let mut expected = Vec::new();
    for name in names.iter().take(groups) {
        expected.extend([
            (*name, "name"),
            (*name, "traversal"),
            (*name, "requirements"),
        ]);
    }
    for _ in 0..roots {
        for name in names.iter().take(groups) {
            expected.extend([(*name, "document"), (*name, "element")]);
        }
    }
    expected
}

#[test]
fn jsx_reuses_each_nonempty_group_and_keeps_every_root_packet_and_metadata_read() {
    let source = "/* 雪😀 */\r\nconst A = () => <img src=\"a\"/>;\r\nconst B = () => <input/>;\r\nconst C = () => <hr/>;";
    for lowered in [false, true] {
        let trace = Trace::default();
        let actual = linter(true, lowered, &trace);
        let original = linter(false, lowered, &Trace::default());
        for lang in [JsxLang::Jsx, JsxLang::Tsx] {
            // Reuse the same linter: declarations must be read again per input.
            for _ in 0..2 {
                let (result, constructions) =
                    observe_constructions(|| actual.lint_jsx(source, "Roots.tsx", lang));
                let groups = if lowered { 2 } else { 1 };
                assert_eq!(constructions.len(), groups, "{constructions:?}");
                println!(
                    "shared-jsx {lang:?} groups={groups} constructor_buckets={constructions:?} packet={result:?}"
                );
                assert_eq!(
                    format!("{result:?}"),
                    format!("{:?}", original.lint_jsx(source, "Roots.tsx", lang))
                );
                assert_eq!(
                    std::mem::take(&mut *trace.lock().unwrap()),
                    expected_trace(groups, 3)
                );
            }
        }
        let (_, constructions) =
            observe_constructions(|| actual.lint_jsx("const x = 1;", "NoRoots.tsx", JsxLang::Tsx));
        assert!(
            constructions.is_empty(),
            "zero roots must construct no batch"
        );
    }
}

/// Freeze the old per-region construction contract at 70d043ca3330. The
/// producer is shared; this independent consumer rebuilds the immutable batch
/// for each region and supplies the complete ordinary-diagnostic packet.
fn unshared_tsrx(linter: &Linter, source: &str, filename: &str) -> LintResult {
    let arena = Allocator::new();
    let module = vize_l1::markup::tsrx::parse(&arena, source);
    assert!(module.is_clean());
    let artifacts = vize_l2::lang::tsrx::lower(&arena, &module).unwrap();
    let rules = linter.markup_rules(usize::MAX, |_, _| true);
    let mut diagnostics = Vec::new();
    for region in artifacts.regions() {
        let markup = L2Markup::from_tsrx_artifact(region.artifact());
        let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
        let mut lint = LintContext::new(&arena, source, filename);
        let mut context = MarkupContext::new(&mut lint, &document);
        document.visit_with(&MarkupRules::new(&rules), &mut context);
        diagnostics.extend(lint.into_diagnostics());
    }
    diagnostics.sort_by_key(|row| (row.start, row.end, row.rule_name));
    diagnostics.dedup_by_key(|row| (row.start, row.end, row.rule_name));
    LintResult {
        filename: filename.into(),
        warning_count: diagnostics.len(),
        error_count: 0,
        diagnostics,
    }
}

#[test]
fn tsrx_reuses_one_batch_across_regions_with_identical_complete_packet_and_callbacks() {
    let source = "/* 雪😀 */\r\nexport function A() @{ <img src=\"a\"/> }\r\nexport function B() @{ <input/> }\r\nexport function C() @{ <hr/> }\r\n";
    let trace = Trace::default();
    let reference_trace = Trace::default();
    let actual = linter(true, true, &trace);
    let original = linter(true, true, &reference_trace);
    for _ in 0..2 {
        let (expected, unshared) =
            observe_constructions(|| unshared_tsrx(&original, source, "Regions.tsrx"));
        assert!(
            unshared.len() >= 3,
            "the causal fixture must contain multiple regions: {unshared:?}"
        );
        let (result, shared) = observe_constructions(|| actual.lint_tsrx(source, "Regions.tsrx"));
        assert_eq!(shared.len(), 1, "{shared:?}");
        println!("shared-tsrx unshared={unshared:?} shared={shared:?} packet={result:?}");
        assert_eq!(format!("{result:?}"), format!("{expected:?}"));
        assert_eq!(
            std::mem::take(&mut *trace.lock().unwrap()),
            std::mem::take(&mut *reference_trace.lock().unwrap())
        );
    }
}

#[test]
fn default_product_bucket_counts_are_recorded_from_actual_constructors() {
    let linter = Linter::new();
    let (_, template) = observe_constructions(|| {
        linter.lint_template("<div><button @click=\"go\">Go</button></div>", "Count.vue")
    });
    let (_, sfc) = observe_constructions(|| {
        linter.lint_sfc(
            "<template><div><button @click=\"go\">Go</button></div></template>",
            "Count.vue",
        )
    });
    let (_, jsx) = observe_constructions(|| {
        linter.lint_jsx(
            "const A = () => <div><button onClick={go}>Go</button></div>;",
            "Count.jsx",
            JsxLang::Jsx,
        )
    });
    assert!(!template.is_empty() && !sfc.is_empty() && !jsx.is_empty());
    println!(
        "actual-bucket-counts elements/attributes/text/interpolations/directives/conditionals: template={template:?} sfc={sfc:?} jsx={jsx:?}"
    );
}

#[test]
fn mixed_native_lowered_and_legacy_roots_keep_l2_and_relief_fallback_packets() {
    for refused in [false, true] {
        let source = if refused {
            "const A = () => <img v-show/>; const B = () => <input v-show/>; const C = () => <hr v-show/>;"
        } else {
            "const A = () => <img/>; const B = () => <input/>; const C = () => <hr/>;"
        };
        for lang in [JsxLang::Jsx, JsxLang::Tsx] {
            let arena = Allocator::new();
            let parser = oxc_allocator::Allocator::default();
            let lowered = vize_atelier_jsx::lower_source(&arena, &parser, source, lang);
            assert_eq!(lowered.roots.len(), 3);
            assert!(lowered.roots.iter().all(|root| root.l2.is_err() == refused));
            let trace = Trace::default();
            let mut actual = linter(true, true, &trace);
            let mut original = linter(false, true, &Trace::default());
            for checker in [&mut actual, &mut original] {
                checker.registry.register(Box::new(LegacyProbe(Probe {
                    lowered: false,
                    trace: Trace::default(),
                })));
            }
            let (result, constructions) =
                observe_constructions(|| actual.lint_jsx(source, "Mixed.tsx", lang));
            assert_eq!(constructions.len(), 2, "{constructions:?}");
            let expected = original.lint_jsx(source, "Mixed.tsx", lang);
            assert_eq!(format!("{result:?}"), format!("{expected:?}"));
            let names: Vec<_> = result
                .diagnostics
                .iter()
                .filter(|row| row.rule_name == IR_META.name || row.rule_name == LOWERED_META.name)
                .map(|row| row.rule_name)
                .collect();
            assert_eq!(
                names,
                [IR_META.name, LOWERED_META.name, IR_META.name].repeat(3)
            );
            assert_eq!(
                std::mem::take(&mut *trace.lock().unwrap()),
                expected_trace(2, 3)
            );
        }
    }
}

#[cfg(feature = "retained-tsrx")]
#[test]
fn prepared_tsrx_regions_match_the_independent_unshared_consumer_including_no_regions() {
    let trace = Trace::default();
    let reference_trace = Trace::default();
    let actual = linter(true, true, &trace);
    let original = linter(true, true, &reference_trace);
    let multiple = "export function A() @{ <img/> }\r\nexport function B() @{ <input/> }\r\nexport function C() @{ <hr/> }\r\n";
    for source in [multiple, "export const x = 1;", ""] {
        let (expected, unshared) =
            observe_constructions(|| unshared_tsrx(&original, source, "Prepared.tsrx"));
        let (result, shared) = vize_l1_to_l2::lower::tsrx::with_prepared(source, |prepared| {
            observe_constructions(|| actual.lint_prepared_tsrx(&prepared, "Prepared.tsrx"))
        });
        if source == multiple {
            assert!(
                unshared.len() >= 3,
                "positive fixture must have multiple regions"
            );
            assert_eq!(shared.len(), 1, "{shared:?}");
        } else {
            assert!(unshared.is_empty() && shared.is_empty());
        }
        assert_eq!(format!("{result:?}"), format!("{expected:?}"));
        assert_eq!(
            std::mem::take(&mut *trace.lock().unwrap()),
            std::mem::take(&mut *reference_trace.lock().unwrap())
        );
    }
}

#[test]
fn no_tsrx_regions_construct_no_batch_and_keep_the_complete_packet() {
    let trace = Trace::default();
    let actual = linter(true, true, &trace);
    let original = linter(true, true, &Trace::default());
    for source in ["export const x = 1;", ""] {
        let (expected, unshared) =
            observe_constructions(|| unshared_tsrx(&original, source, "Empty.tsrx"));
        let (result, shared) = observe_constructions(|| actual.lint_tsrx(source, "Empty.tsrx"));
        assert!(unshared.is_empty() && shared.is_empty());
        assert_eq!(format!("{result:?}"), format!("{expected:?}"));
    }
}

mod storage;
