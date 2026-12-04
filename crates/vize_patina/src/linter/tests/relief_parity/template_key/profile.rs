//! Branch-only whole-input observations with pinned normal/counting adapters.
//! The published production source remains the exact immutable candidate.

#![expect(clippy::unwrap_used, reason = "immutable observer inputs fail closed")]

use crate::context::LintContext;
use crate::rule::{Rule, RuleHooks, RuleMeta, RuleRegistry};
use crate::rules::vue::NoTemplateKey;
use crate::{LintResult, Linter};
use std::{fs, hint::black_box, path::PathBuf, time::Instant};
use vize_relief::ElementNode;

mod traffic;

const NAME: &str = "vue/no-template-key";
const ROWS: [usize; 3] = [1, 128, 2048];
const ITERATIONS: [usize; 3] = [64, 4, 1];
const BLOCK: &str = r#"<template key="first"/><template :key="value"/><template :key="a" key="b" v-bind:key="c"/><template v-for="item in items" :key="item.id"/><div v-for="item in items"><template key="nested"/></div><template v-pre v-for="item in items" key="literal" :key="ignored"/><div title="日本語😀"><template key="雪"/></div>
"#;

/// The baseline has the original hook set, rather than a wrapper whose default
/// ALL hooks would manufacture additional work that the original did not do.
struct LegacyOnly(NoTemplateKey);
impl Rule for LegacyOnly {
    fn meta(&self) -> &'static RuleMeta {
        self.0.meta()
    }
    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ELEMENT
    }
    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        Rule::enter_element(&self.0, ctx, element);
    }
}

fn linter(native: bool, defaults: bool) -> Linter {
    if defaults {
        let mut checker = Linter::new();
        if !native {
            checker
                .registry
                .replace(Box::new(LegacyOnly(NoTemplateKey)));
        }
        return checker;
    }
    let mut registry = RuleRegistry::new();
    if native {
        registry.register(Box::new(NoTemplateKey));
    } else {
        registry.register(Box::new(LegacyOnly(NoTemplateKey)));
    }
    Linter::with_registry(registry)
}

fn source(rows: usize, sfc: bool) -> String {
    let template = format!("<main>\r\n{}</main>", BLOCK.repeat(rows));
    if sfc {
        format!("<script setup>const note='日本語😀'</script>\r\n<template>{template}</template>")
    } else {
        template
    }
}

fn run(linter: &Linter, source: &str, sfc: bool) -> LintResult {
    if sfc {
        linter.lint_sfc(source, "/profile/Exact.vue")
    } else {
        linter.lint_template(source, "/profile/Exact.vue")
    }
}

fn positive(result: &LintResult, rows: usize) {
    assert_eq!(
        result
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.rule_name == NAME)
            .count(),
        rows * 8
    );
}

fn emit(value: serde_json::Value) {
    eprintln!("observation {}", value);
}

#[test]
#[ignore = "exact-source whole-input paired single-rule latency and allocations"]
fn paired_positive_inputs() {
    traffic::install();
    let evidence = PathBuf::from(std::env::var_os("TEMPLATE_KEY_EVIDENCE").unwrap());
    for defaults in [false, true] {
        let scope = if defaults { "default" } else { "single" };
        let native = linter(true, defaults);
        let legacy = linter(false, defaults);
        for sfc in [false, true] {
            let lane = if sfc { "sfc" } else { "template" };
            for (index, rows) in ROWS.into_iter().enumerate() {
                let source = source(rows, sfc);
                let label = format!("{scope}-{lane}-{rows}");
                fs::write(evidence.join(format!("{label}.vue")), &source).unwrap();
                let original = run(&legacy, &source, sfc);
                let selected = run(&native, &source, sfc);
                positive(&original, rows);
                positive(&selected, rows);
                let original_packet = format!("{original:?}");
                let selected_packet = format!("{selected:?}");
                assert_eq!(
                    original_packet, selected_packet,
                    "{label}: complete packet mismatch"
                );
                fs::write(
                    evidence.join(format!("{label}.original.packet")),
                    original_packet,
                )
                .unwrap();
                fs::write(
                    evidence.join(format!("{label}.selected.packet")),
                    selected_packet,
                )
                .unwrap();
                drop((original, selected));
                // The validation calls also explicitly warm both registry plans.
                for (arm, checker) in [("original", &legacy), ("selected", &native)] {
                    let Some((result, bytes, allocation)) =
                        traffic::measure(|| run(black_box(checker), black_box(&source), sfc))
                    else {
                        continue;
                    };
                    positive(&result, rows);
                    assert!(
                        allocation.calls > 0 && bytes > 0 && allocation.peak_bytes_over_start > 0
                    );
                    emit(
                        serde_json::json!({"kind":"allocation","label":label,"arm":arm,"rows":rows,"source_bytes":source.len(),"calls":allocation.calls,"requested_bytes":bytes,"peak_bytes_over_start":allocation.peak_bytes_over_start}),
                    );
                    drop(result);
                }
                let timed = |checker: &Linter| {
                    let started = Instant::now();
                    for _ in 0..ITERATIONS[index] {
                        drop(black_box(run(black_box(checker), black_box(&source), sfc)));
                    }
                    started.elapsed().as_nanos()
                };
                for pair in 0..31 {
                    let (original, selected) = if pair % 2 == 0 {
                        (timed(&legacy), timed(&native))
                    } else {
                        let selected = timed(&native);
                        (timed(&legacy), selected)
                    };
                    assert!(original > 0 && selected > 0);
                    emit(
                        serde_json::json!({"kind":"sample","label":label,"pair":pair,"first":if pair%2==0 {"original"} else {"selected"},"iterations":ITERATIONS[index],"original_ns":original,"selected_ns":selected}),
                    );
                }
            }
        }
    }
}

#[test]
#[ignore = "one arm in one independent process for kernel peak-RSS observation"]
fn individual_positive_memory() {
    let arm = std::env::var("TEMPLATE_KEY_ARM").unwrap();
    assert!(arm == "original" || arm == "selected");
    let lane = std::env::var("TEMPLATE_KEY_LANE").unwrap();
    assert!(lane == "template" || lane == "sfc");
    let path = PathBuf::from(std::env::var_os("TEMPLATE_KEY_INPUT").unwrap());
    let source = fs::read_to_string(path).unwrap();
    let scope = std::env::var("TEMPLATE_KEY_SCOPE").unwrap();
    assert!(scope == "single" || scope == "default");
    let checker = linter(arm == "selected", scope == "default");
    // No other arm, packet serialization or output growth enters this process.
    for _ in 0..16 {
        let result = run(black_box(&checker), black_box(&source), lane == "sfc");
        positive(&result, 2048);
        drop(black_box(result));
    }
    emit(
        serde_json::json!({"kind":"memory","scope":scope,"arm":arm,"lane":lane,"rows":2048,"iterations":16,"source_bytes":source.len()}),
    );
}
