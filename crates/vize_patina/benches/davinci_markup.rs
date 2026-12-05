//! Allocation regression probes for the markup facade passes: the L2 JSX
//! pass and the L2-backed template pass (P4-7a, switched in P4-7b).
//!
//! Setup (lower, contexts, registry, rule selection) stays outside the stage
//! window; the measured section is exactly the one [`MarkupRules`] walk
//! `lint_jsx` drives over the L2 projection for rules that do not need the
//! list/branch partition. The one-root fixture must perform **zero**
//! allocations in that window — the exact `allocs` budget makes any
//! reintroduced per-rule root vector (or child spill) fail closed.

#![expect(
    clippy::expect_used,
    clippy::indexing_slicing,
    reason = "the bench asserts its fixture's shape by panicking"
)]

use criterion::{Criterion, criterion_group};
use davinci_harness::stage::bench_stage_with_metrics;
use vize_l0::{Allocator, cstr};
use vize_patina::ir::TemplateSyntax;
use vize_patina::markup::{
    L2Markup, LintL2Template, MarkupContext, MarkupDocument, MarkupRules, RankedMarkupRule,
};
use vize_patina::{JsxLang, LintContext, Rule, RuleRegistry};

/// The registry's markup rules `keep` admits, at their ranks.
fn markup_rules(
    registry: &RuleRegistry,
    keep: impl Fn(&dyn Rule) -> bool,
) -> Vec<RankedMarkupRule<'_>> {
    registry
        .rules()
        .iter()
        .enumerate()
        .filter(|(_, rule)| keep(rule.as_ref()))
        .filter_map(|(rank, rule)| {
            rule.as_markup_rule()
                .map(|rule| RankedMarkupRule::new(rank, rule))
        })
        .collect()
}

/// One-root, diagnostic-free JSX module: a single outermost element with a
/// nested child mix (static attribute, event, text) so the walk exercises
/// element, binding, and text projection without firing any rule.
const ONE_ROOT: &str = r#"const Gallery = () => (
  <section className="gallery">
    <img src="/photo.jpg" alt="A photo" />
    <button type="button" onClick={() => open()}>Open</button>
  </section>
);
"#;

fn davinci_markup(criterion: &mut Criterion) {
    let registry = RuleRegistry::default();
    let probe_rules = markup_rules(&registry, |rule| !rule.jsx_needs_lowering());
    eprintln!(
        "MARKUP_BUCKETS jsx {:?} size={}",
        MarkupRules::new(&probe_rules).investigation_layout(),
        std::mem::size_of::<MarkupRules<'_>>()
    );
    let id = cstr!("patina_jsx_markup_one_root");
    bench_stage_with_metrics(criterion, &id, "synthetic:jsx-one-root-gallery", |window| {
        let allocator = Allocator::new();
        let lowered =
            vize_atelier_jsx::lower_source(&allocator, allocator.as_oxc(), ONE_ROOT, JsxLang::Jsx);
        assert!(
            lowered
                .diagnostics
                .iter()
                .all(|diagnostic| !diagnostic.is_error()),
            "fixture must lower cleanly"
        );
        let projected = lowered.roots[0]
            .l2
            .as_ref()
            .expect("the gallery root must project to L2");
        let markup = L2Markup::from_projected_root(projected);
        let rules = markup_rules(&registry, |rule| !rule.jsx_needs_lowering());
        let mut lint = LintContext::new(&allocator, ONE_ROOT, "bench.jsx");
        let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
        let visited = {
            let mut markup_ctx = MarkupContext::new(&mut lint, &document);
            window.measure(|| {
                document.visit_with(&MarkupRules::new(&rules), &mut markup_ctx);
                rules.len()
            })
        };
        assert!(visited > 0, "the direct-IR pass must drive markup rules");
        assert_eq!(
            lint.warning_count() + lint.error_count(),
            0,
            "the one-root fixture must stay diagnostic-free so the alloc \
                 budget witnesses traversal, not reporting"
        );
        visited
    });
}

/// The same one-root gallery as a Vue template, for the L2 facade.
const ONE_ROOT_TEMPLATE: &str = r#"<section class="gallery">
  <img src="/photo.jpg" alt="A photo" />
  <button type="button" @click="open()">Open</button>
</section>
"#;

/// P4-7a: every markup rule in one [`MarkupRules`] walk over the L2-backed
/// facade, as SFC templates dispatch them. Parse and the L1→L2 lowering stay
/// in setup; the measured window is the traversal only. The view is zero-copy:
/// element, binding and text projection borrow the op tree, the L1 surface and
/// the side tables, and allocate nothing; the window's whole exact `allocs`
/// budget (7) is `vue/permitted-contents` building its owned content-model
/// skeleton (P4-11a), measured by skipping that one rule, which leaves 0.
fn davinci_l2_markup(criterion: &mut Criterion) {
    let registry = RuleRegistry::default();
    let probe_rules = markup_rules(&registry, |_| true);
    eprintln!(
        "MARKUP_BUCKETS sfc {:?} size={}",
        MarkupRules::new(&probe_rules).investigation_layout(),
        std::mem::size_of::<MarkupRules<'_>>()
    );
    let id = cstr!("patina_s2_markup_one_root");
    bench_stage_with_metrics(criterion, &id, "synthetic:l2-one-root-gallery", |window| {
        let allocator = Allocator::new();
        let lowered = LintL2Template::lower(&allocator, ONE_ROOT_TEMPLATE);
        assert!(
            lowered.lowered().diagnostics.is_empty(),
            "fixture must lower cleanly"
        );
        let markup = lowered.markup();
        let rules = markup_rules(&registry, |_| true);
        let mut lint = LintContext::new(&allocator, ONE_ROOT_TEMPLATE, "bench.vue");
        let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
        let visited = {
            let mut markup_ctx = MarkupContext::new(&mut lint, &document);
            window.measure(|| {
                document.visit_with(&MarkupRules::new(&rules), &mut markup_ctx);
                rules.len()
            })
        };
        assert!(visited > 0, "the L2 pass must drive markup rules");
        assert_eq!(
            lint.warning_count() + lint.error_count(),
            0,
            "the one-root fixture must stay diagnostic-free so the alloc \
                 budget witnesses traversal, not reporting"
        );
        visited
    });
}

criterion_group!(davinci_markup_group, davinci_markup, davinci_l2_markup);
davinci_harness::main!(davinci_markup_group);
