//! Actual ordinary policies and bounded unchanged Rule-only references.
use super::{
    cases::Case,
    sink::{Sink, Summary},
    traffic,
};
use serde_json::{Value, json};
use std::hint::black_box;
use vize_patina::{
    LintContext, LintResult, Linter,
    rule::{Rule, RuleMeta, RuleRegistry},
    rules::vue::NoMultiSpaces,
};
use vize_relief::{ElementNode, InterpolationNode};

struct OriginalSpaces(NoMultiSpaces);
impl Rule for OriginalSpaces {
    fn meta(&self) -> &'static RuleMeta {
        self.0.meta()
    }
    fn run_on_sfc<'a>(&self, context: &mut LintContext<'a>) {
        self.0.run_on_sfc(context);
    }
    fn enter_element<'a>(&self, context: &mut LintContext<'a>, node: &ElementNode<'a>) {
        self.0.enter_element(context, node);
    }
    fn check_interpolation<'a>(&self, context: &mut LintContext<'a>, node: &InterpolationNode<'a>) {
        self.0.check_interpolation(context, node);
    }
    // No as_markup_rule: this reference retains the actual old Rule body.
}
fn make_linter(case: Case, original: bool) -> Linter {
    if case.default_registry {
        return Linter::default();
    }
    let mut registry = RuleRegistry::new();
    for _ in 0..if case.duplicates { 2 } else { 1 } {
        if original {
            registry.register(Box::new(OriginalSpaces(NoMultiSpaces::default())));
        } else {
            registry.register(Box::new(NoMultiSpaces::default()));
        }
    }
    Linter::with_registry(registry)
}
fn one(case: Case, source: &str, linter: &Linter) -> LintResult {
    if case.sfc {
        linter.lint_sfc(black_box(source), "OrdinaryObserver.vue")
    } else {
        linter.lint_template(black_box(source), "OrdinaryObserver.vue")
    }
}
fn summary(result: &LintResult) -> Summary {
    let sink = Sink::default();
    for diagnostic in &result.diagnostics {
        sink.emit(201, diagnostic.start, diagnostic.end, &diagnostic.rule_name);
        sink.emit(202, diagnostic.start, diagnostic.end, &diagnostic.message);
    }
    sink.summary.get()
}
pub fn capture(case: Case, source: &str) -> (String, String, Summary, Value, Option<String>) {
    let linter = make_linter(case, false);
    let cold = one(case, source, &linter);
    let observed = summary(&cold);
    let repeat = one(case, source, &linter);
    let spaces = cold
        .diagnostics
        .iter()
        .filter(|row| row.rule_name == "vue/no-multi-spaces")
        .count();
    let keys = cold
        .diagnostics
        .iter()
        .filter(|row| row.rule_name == "vue/no-template-key")
        .count();
    let alt = cold
        .diagnostics
        .iter()
        .filter(|row| row.rule_name == "a11y/alt-text")
        .count();
    let independent = if case.default_registry {
        None
    } else {
        Some(format!("{:?}", one(case, source, &make_linter(case, true))))
    };
    let cold_packet = format!("{cold:?}");
    (
        cold_packet,
        format!("{repeat:?}"),
        observed,
        json!({"diagnostics":cold.diagnostics.len(),"multi_spaces":spaces,"template_keys":keys,"alt_text":alt,"repeat_summary":summary(&repeat)}),
        independent,
    )
}
pub fn count(case: Case, source: &str) -> Value {
    let linter = make_linter(case, false);
    let (cold_result, cold_metrics) = traffic::window(|| one(case, source, &linter));
    black_box(&cold_result);
    let cold = summary(&cold_result);
    drop(cold_result);
    let (warm, warm_metrics) = traffic::window(|| {
        let mut total = Summary::default();
        for _ in 0..15 {
            let result = one(case, source, &linter);
            black_box(&result);
            total.add(summary(&result));
            drop(result);
        }
        total
    });
    json!({"cold":{"summary":cold,"metrics":cold_metrics},"warm":{"calls":15,"summary":warm,"metrics":warm_metrics}})
}
