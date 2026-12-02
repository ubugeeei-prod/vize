//! Exact six public DOM requests, with full retained public output bytes.
use crate::harness::{CaseRunner, CellSpec, Output, Packet, Request};
use serde_json::{Value, json};
use std::cell::RefCell;
use vize_l0::Allocator;
use vize_l1_to_l2::LegacyCaps;
use vize_l4::targets::dom::artifact::{
    DomEmit, DomEmitMode, DomEmitOptions, emit_dom_source_observed_with_options,
    emit_dom_source_with_options,
};

pub fn cells() -> Vec<CellSpec> {
    let cells: Vec<CellSpec> =
        serde_json::from_str(include_str!("direct/cells.json")).expect("frozen D12 descriptors");
    assert_eq!(cells.len(), 12);
    assert!(cells.iter().all(|cell| cell.packet == Packet::D));
    cells
}

pub fn emit_wire(emit: &DomEmit) -> Value {
    let DomEmit {
        preamble,
        code,
        sections,
        helpers,
    } = emit;
    let vize_l4::targets::dom::artifact::DomEmitSections {
        imports_len,
        assets_start,
        assets_end,
        return_expr_start,
        return_expr_end,
    } = *sections;
    assert!(imports_len <= preamble.len());
    assert!(assets_start <= assets_end && assets_end <= code.len());
    assert!(return_expr_start <= return_expr_end && return_expr_end <= code.len());
    json!({"preamble":preamble.as_str(),"code":code.as_str(),
        "sections":{"imports_len":imports_len,"assets_start":assets_start,
            "assets_end":assets_end,"return_expr_start":return_expr_start,
            "return_expr_end":return_expr_end},
        "helpers":helpers.imports().map(|(export,alias)|json!([export,alias])).collect::<Vec<_>>()})
}

struct DirectOutput<'a> {
    emit: DomEmit,
    last: &'a RefCell<Option<Value>>,
}
impl Output for DirectOutput<'_> {
    fn wire(&self) -> Value {
        let wire = emit_wire(&self.emit);
        self.last.replace(Some(wire.clone()));
        wire
    }
}
struct DirectRequest {
    source: String,
    hoist: bool,
    last: RefCell<Option<Value>>,
}
fn options_wire(options: &DomEmitOptions<'_>) -> Value {
    let DomEmitOptions {
        mode,
        runtime_module_name,
        runtime_global_name,
        prefix_identifiers,
        hoist_static,
        inline,
        component_name,
        cache_handlers,
        hoisted_scope_id,
        scope_id,
        is_ts,
        comments,
        experimental_in_tag_comments,
        custom_element_patterns,
        custom_element_predicate,
        bindings,
    } = options;
    assert!(
        custom_element_predicate.is_none()
            && bindings.is_none()
            && custom_element_patterns.is_empty()
    );
    json!({"mode":match mode {DomEmitMode::Module=>"Module",DomEmitMode::Function=>"Function"},
        "runtime_module_name":runtime_module_name,"runtime_global_name":runtime_global_name,
        "prefix_identifiers":prefix_identifiers,"hoist_static":hoist_static,"inline":inline,
        "component_name":component_name,"cache_handlers":cache_handlers,"hoisted_scope_id":hoisted_scope_id,
        "scope_id":scope_id,"is_ts":is_ts,"comments":comments,"experimental_in_tag_comments":experimental_in_tag_comments,
        "custom_element_patterns":[],"custom_element_predicate":null,"bindings":null,"caps":"Vue3"})
}
impl DirectRequest {
    fn options(&self) -> DomEmitOptions<'static> {
        DomEmitOptions {
            mode: DomEmitMode::Module,
            prefix_identifiers: true,
            hoist_static: self.hoist,
            ..DomEmitOptions::DEFAULT
        }
    }
}
impl Request for DirectRequest {
    type Output<'a> = DirectOutput<'a>;
    fn request(&mut self) -> Self::Output<'_> {
        let arena = Allocator::new();
        // The arena is local exactly as in the retained original D request;
        // DomEmit is owned, so arena release precedes public request return.
        let emit =
            emit_dom_source_with_options(&arena, &self.source, LegacyCaps::VUE3, &self.options())
                .expect("required public D request must not refuse");
        DirectOutput {
            emit,
            last: &self.last,
        }
    }
    fn work_witness(&self) -> Value {
        let arena = Allocator::new();
        let observed = emit_dom_source_observed_with_options(
            &arena,
            &self.source,
            LegacyCaps::VUE3,
            &self.options(),
        )
        .expect("separate genuine observed D replay");
        let replay = emit_wire(&observed.emit);
        assert_eq!(
            Some(&replay),
            self.last.borrow().as_ref(),
            "observed/public D parity"
        );
        let transform = observed.budget.transform;
        json!({"stable":{"kind":"separate-observed-public-D-replay",
            "returned_output":replay,"budget":{"transform":{"walks":transform.walks,
            "passes":transform.passes,"analyses":transform.analyses,"pipelines":transform.pipelines,
            "failures":transform.failures},"emit_walks":observed.budget.emit_walks,
            "emit_visits":observed.budget.emit_visits}},"identity_receipt":{"kind":"none"}})
    }
}
pub fn execute(spec: &CellSpec, runner: &mut impl CaseRunner) -> Result<(), String> {
    let frozen = cells()
        .into_iter()
        .find(|cell| cell.id == spec.id)
        .ok_or_else(|| "unlisted D cell".to_owned())?;
    if frozen != *spec {
        return Err("D descriptor differs from frozen source".to_owned());
    }
    let source = spec
        .input
        .get("source")
        .and_then(Value::as_str)
        .ok_or_else(|| "missing D source".to_owned())?
        .to_owned();
    let hoist = spec
        .options
        .get("hoist_static")
        .and_then(Value::as_bool)
        .ok_or_else(|| "missing D hoist option".to_owned())?;
    let mut request = DirectRequest {
        source,
        hoist,
        last: RefCell::new(None),
    };
    assert_eq!(
        options_wire(&request.options()),
        spec.options,
        "every actual D option matches catalog"
    );
    runner.run(spec, &mut request)
}
