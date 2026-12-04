use std::{cell::Cell, hint::black_box};

use criterion::{Criterion, criterion_group};
use davinci_harness::stage::bench_stage_with_metrics as bench;
use vize_l0::Allocator;
use vize_patina::LintContext;
use vize_patina::ir::TemplateSyntax;
use vize_patina::markup::{
    LintL2Template, MarkupContext, MarkupDirective, MarkupDocument, MarkupElement, MarkupRule,
    MarkupRules, MarkupTraversal, RankedMarkupRule,
};

const _: () = assert!(!cfg!(test));
const NAMES: [&str; 6] = ["p/a", "p/b", "p/c", "p/d", "p/e", "p/skip"];
const COUNTS: [usize; 5] = [0, 1, 9, 17, 33];
const RANKS: [usize; 3] = [usize::MAX, 7, 0];
const MULTIPLIER: u64 = 0x100000001b3;
fn step(mut state: [u64; 4], weight: u64, start: u32, invalid: u64) -> [u64; 4] {
    let value = weight.wrapping_add(u64::from(start));
    state[0] += 1;
    state[1] = state[1].wrapping_add(value);
    state[2] = state[2].wrapping_mul(MULTIPLIER).wrapping_add(value);
    state[3] += invalid;
    state
}
struct Probe<'a>(&'static str, u64, &'a Cell<[u64; 5]>, &'a Cell<[u64; 4]>);
impl Probe<'_> {
    fn metadata<T>(&self, index: usize, value: T) -> T {
        let mut reads = self.2.get();
        reads[index] += 1;
        self.2.set(reads);
        value
    }
}
impl MarkupRule for Probe<'_> {
    fn name(&self) -> &'static str {
        self.metadata(0, self.0)
    }
    fn traversal(&self) -> MarkupTraversal {
        let traversal = if self.0 == "p/skip" {
            MarkupTraversal::Elements
        } else {
            MarkupTraversal::Directives
        };
        self.metadata(1, traversal)
    }
    fn requires_original_element_syntax(&self) -> bool {
        self.metadata(2, false)
    }
    fn retains_original_jsx_template_phase(&self) -> bool {
        self.metadata(3, false)
    }
    fn requires_original_listener_syntax(&self) -> bool {
        self.metadata(4, false)
    }
    #[inline(never)]
    fn enter_directive<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        _element: &MarkupElement<'a>,
        directive: &MarkupDirective<'a>,
    ) {
        let invalid = u64::from(
            self.0 == "p/skip"
                || directive.name() != "on"
                || directive.arg_name() != Some("click")
                || ctx.lint().current_rule != self.0,
        );
        self.3.set(step(
            self.3.get(),
            black_box(self.1),
            black_box(directive.range().start),
            invalid,
        ));
    }
}
#[inline(never)]
fn dispatch<'a>(
    batch: &MarkupRules<'_>,
    sites: &[(MarkupElement<'a>, MarkupDirective<'a>)],
    ctx: &mut MarkupContext<'_, 'a>,
) {
    for (element, directive) in black_box(sites) {
        black_box(batch).enter_directive(ctx, element, directive);
    }
}
fn callback_cost(criterion: &mut Criterion) {
    assert!(davinci_harness::alloc::is_installed());
    for directives in black_box([1, 64]) {
        let source = format!(
            "<section>{}</section>",
            "<button @click=\"handler\"></button>".repeat(directives)
        );
        let arena = Allocator::new();
        let lowered = LintL2Template::lower(&arena, &source);
        assert!(lowered.surface_errors().is_empty());
        assert!(lowered.lowered().diagnostics.is_empty());
        let markup = lowered.markup();
        let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
        let mut sites = Vec::new();
        document.walk_elements(&mut |element| {
            element.walk_directives(&mut |directive| sites.push((element, directive)));
        });
        let starts: Vec<_> = source
            .match_indices("@click=\"handler\"")
            .map(|(i, _)| i as u32)
            .collect();
        assert_eq!(sites.len(), directives);
        for ((_, directive), &start) in sites.iter().zip(&starts) {
            assert_eq!(directive.range().start, start);
        }
        for count in black_box(COUNTS) {
            let metadata = Cell::new([0; 5]);
            let work = Cell::new([0; 4]);
            let weights = black_box([3, 5, 11, 19, 29, 97]);
            let pool: Vec<_> = NAMES
                .iter()
                .zip(weights)
                .map(|(&name, weight)| Probe(name, weight, &metadata, &work))
                .collect();
            let select = |i: usize| (i * 3 + 1) % 5;
            let total = if count == 0 { 0 } else { 2 * count + 1 };
            let ranked: Vec<_> = (0..total)
                .map(|position| {
                    let selected = if position % 2 == 0 {
                        5
                    } else {
                        select(position / 2)
                    };
                    RankedMarkupRule::new(RANKS[position % 3], black_box(&pool[selected]))
                })
                .collect();
            let batch = MarkupRules::new(black_box(&ranked));
            let entries = total as u64;
            let cached = [entries, entries, entries, 0, entries];
            assert_eq!(metadata.get(), cached);
            let mut expected = [0; 4];
            for &start in &starts {
                for i in 0..count {
                    expected = step(expected, weights[select(i)], start, 0);
                }
            }
            let id = format!("patina_callback_d{directives}_n{count}");
            let mut executions = 0_u64;
            bench(criterion, &id, "synthetic:directive-dispatch", |window| {
                executions = executions
                    .checked_add(1)
                    .expect("observer execution count must fit u64");
                let mut lint = LintContext::new(&arena, &source, "observer.vue");
                let mut ctx = MarkupContext::new(&mut lint, &document);
                work.set([0; 4]);
                window.measure(|| dispatch(black_box(&batch), black_box(&sites), &mut ctx));
                assert_eq!(black_box(work.get()), expected);
                assert_eq!(metadata.get(), cached);
                assert_eq!(ctx.lint().error_count() + ctx.lint().warning_count(), 0);
                black_box(work.get())
            });
            assert!(
                executions > 0,
                "each case must execute; filters are unsupported"
            );
            let actual = work.get();
            println!(
                "CONTROL {{\"d\":{directives},\"n\":{count},\"total\":{},\"work\":[\"{}\",\"{}\",\"{}\",\"{}\"],\"metadata\":{:?},\"executions\":\"{executions}\"}}",
                ranked.len(),
                actual[0],
                actual[1],
                actual[2],
                actual[3],
                metadata.get()
            );
        }
    }
}
criterion_group!(callback_group, callback_cost);
davinci_harness::main!(callback_group);
