//! Actual selected-source query construction and Patina public readers.
use super::{adapter, observer::Work, wire};
use crate::harness::{Output, Request};
use serde_json::{Value, json};
use std::cell::RefCell;
use vize_atelier_sfc::{SfcParseOptions, parse_sfc};
use vize_l0::{
    Allocator,
    config::{VueDialect, VueVersion},
    pass::{NoObserver, PassObserver},
};
use vize_l1::{
    container::{Vue, vue::DescriptorOptions},
    markup::SurfaceParseOptions,
};
use vize_patina::{LintContext, LintDiagnostic, rules::facts::MaxTemplateComplexity};

pub fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}
pub fn query<'a>(
    arena: &'a Allocator,
    source: &'a str,
    observer: &mut impl PassObserver,
) -> adapter::Query<'a> {
    let descriptor = Vue.observe_descriptor(arena, source, options());
    let selected = descriptor
        .admitted_template()
        .expect("selected-source descriptor refuses fixture")
        .expect("fixture has actual template");
    adapter::query(arena, selected, observer).expect("actual original query failed")
}
pub fn query_wire(value: &adapter::Query<'_>) -> Value {
    let block = adapter::block(value);
    let source = block.root_source();
    let text = block.source();
    let mut rendered = String::new();
    vize_l1::markup::render(adapter::tree(value), &mut |piece| rendered.push_str(piece));
    assert_eq!(rendered, text, "original L1 source was not retained");
    assert!(
        std::ptr::eq(block.root_source(), value.l2ir().artifact.source),
        "actual query lost original source owner"
    );
    json!({"source":source,"block_source":text,"opening":wire::span(adapter::opening(value)),"content":wire::span(block.span()),"rendered_l1":rendered,"syntax_errors":adapter::syntax(value).iter().map(|error|json!({"code":error.code as u16,"offset":error.offset,"span":wire::span(error.span(u32::try_from(text.len()).expect("bounded source"))),"message":error.message(text).as_str(),"documented_recovery":error.has_documented_recovery()})).collect::<Vec<_>>(),"node_count":value.l2ir().op_count,"op_visits":value.analysis().op_visits,"complexity":wire::complexity(&value.analysis().complexity),"diagnostics":wire::diagnostics(&value.l2ir().diagnostics),"provenance":wire::provenance(&value.l2ir().artifact.provenance),"static_rows":adapter::rows_wire(value.analysis()),"original_root_source_identity":true})
}
fn warning(
    query: &adapter::Query<'_>,
    arena: &Allocator,
    source: &str,
    phase: &str,
) -> Vec<LintDiagnostic> {
    match phase {
        "original-query" => Vec::new(),
        "original+warning" => MaxTemplateComplexity::original_diagnostic(query)
            .into_iter()
            .collect(),
        "published-original+warning" => {
            let stock =
                parse_sfc(source, SfcParseOptions::default()).expect("original stock descriptor");
            let mut context = LintContext::new(arena, source, "Original.vue");
            context.set_sfc_descriptor(&stock);
            if let Some(warning) = MaxTemplateComplexity::original_diagnostic(query) {
                context.report(warning);
            }
            context.into_diagnostics()
        }
        _ => panic!("unlisted original phase"),
    }
}
pub struct OriginalRequest {
    pub source: String,
    pub phase: String,
    arena: Option<Allocator>,
    actual: RefCell<Option<Value>>,
}
impl OriginalRequest {
    pub fn new(source: String, phase: &str) -> Self {
        Self {
            source,
            phase: phase.to_owned(),
            arena: None,
            actual: RefCell::new(None),
        }
    }
}
pub struct OriginalOutput<'a> {
    pub query: adapter::Query<'a>,
    warnings: Vec<LintDiagnostic>,
    phase: &'a str,
    actual: &'a RefCell<Option<Value>>,
}
impl Output for OriginalOutput<'_> {
    fn wire(&self) -> Value {
        let result = json!({"query":query_wire(&self.query),"phase":self.phase,"warnings":wire::lints(&self.warnings)});
        *self.actual.borrow_mut() = Some(result.clone());
        result
    }
}
impl Request for OriginalRequest {
    type Output<'a> = OriginalOutput<'a>;
    fn request(&mut self) -> Self::Output<'_> {
        self.arena = Some(Allocator::default());
        let arena = self.arena.as_ref().expect("fresh actual arena");
        let query = query(arena, &self.source, &mut NoObserver);
        let warnings = warning(&query, arena, &self.source, &self.phase);
        OriginalOutput {
            query,
            warnings,
            phase: &self.phase,
            actual: &self.actual,
        }
    }
    fn release_returned_resources(&mut self) {
        self.arena = None;
    }
    fn work_witness(&self) -> Value {
        let arena = Allocator::default();
        let mut work = Work::default();
        let query = query(&arena, &self.source, &mut work);
        assert_eq!(
            work.groups, 1,
            "original request must execute real grouped analysis"
        );
        let warnings = warning(&query, &arena, &self.source, &self.phase);
        let replay = json!({"query":query_wire(&query),"phase":self.phase,"warnings":wire::lints(&warnings)});
        assert_eq!(
            self.actual.borrow().as_ref(),
            Some(&replay),
            "genuine observed replay differs from actual returned original response"
        );
        let descriptor = Vue.observe_descriptor(&arena, &self.source, options());
        let ordinary_lint_control = {
            let mut registry = vize_patina::RuleRegistry::new();
            registry.register(Box::new(MaxTemplateComplexity));
            let linter = vize_patina::Linter::with_registry(registry);
            let result = linter.lint_sfc(&self.source, "Original.vue");
            let warnings: Vec<_> = result
                .diagnostics
                .into_iter()
                .filter(|diagnostic| diagnostic.rule_name == "vue/max-template-complexity")
                .collect();
            let shared: Vec<_> = MaxTemplateComplexity::original_diagnostic(&query)
                .into_iter()
                .collect();
            assert_eq!(
                wire::lints(&warnings),
                wire::lints(&shared),
                "actual registered rule differs from shared warning"
            );
            json!({"authority":"actual registered Linter unchanged control; no migrated-query credit","warnings":wire::lints(&warnings)})
        };
        json!({"stable":{"observer":work.wire(),"actual_response_matches_observed_replay":true,"whole_descriptor_rejected":descriptor.admitted().is_err(),"original_template_selected":descriptor.admitted_template().expect("selected original").is_some(),"old_compact_oracle":adapter::verify_old_compact(&query),"ordinary_lint_control":ordinary_lint_control,"source_preparation_only":true},"identity_receipt":{"kind":"none"}})
    }
}
