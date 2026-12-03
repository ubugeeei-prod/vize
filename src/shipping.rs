//! Ordinary shipping DOM/SFC public requests. All witnesses are untimed.
mod root_wire;

use crate::harness::{CaseRunner, CellSpec, Output, Packet, Request};
use serde_json::{Value, json};
use std::{cell::RefCell, sync::Arc};
use vize_atelier_core::{
    CodegenResult, CodegenResultWithSections, CompilerError, RootNode,
    options::{CodegenMode, CodegenOptions, CustomElementMatcher, TemplateSyntaxMode},
};
use vize_atelier_dom::{
    DomCompilerOptions,
    compile_sfc_template_with_custom_elements_and_template_syntax_and_hoisted_scope_id_with_sections_and_codegen_options,
    compile_template_with_options,
};
use vize_atelier_sfc::{
    SfcCompileOptions, SfcCompileResult, SfcDescriptor, SfcParseOptions, compile_sfc,
    compile_sfc_with_template_syntax_and_codegen_options, parse_sfc,
};
use vize_l0::{
    Allocator,
    profiler::{CounterSummary, Profiler, ProfilerScope},
};

pub fn cells() -> Vec<CellSpec> {
    let cells: Vec<CellSpec> =
        serde_json::from_str(include_str!("shipping/cells.json")).expect("frozen S20 descriptors");
    assert_eq!(cells.len(), 20);
    assert!(cells.iter().all(|cell| cell.packet == Packet::S));
    cells
}
fn dom_options(hoist: bool, mapped: bool) -> DomCompilerOptions {
    DomCompilerOptions {
        hoist_static: hoist,
        source_map: mapped,
        ..Default::default()
    }
}
fn dom_options_wire(options: &DomCompilerOptions) -> Value {
    // These ignored-by-serde fields are deliberately present in our wire.
    let DomCompilerOptions {
        mode,
        prefix_identifiers,
        hoist_static,
        cache_handlers,
        scope_id,
        ssr,
        source_map,
        comments,
        experimental_in_tag_comments,
        experimental_patterned_template,
        component_name,
        inline,
        custom_renderer,
        binding_metadata,
        is_ts,
        dialect,
        script_tables,
        directive_contracts,
    } = options;
    assert!(
        binding_metadata.is_none() && script_tables.is_none() && directive_contracts.is_empty()
    );
    assert_eq!(*dialect, vize_l0::config::VueVersion::V3);
    json!({"mode":match mode { CodegenMode::Function=>"Function",CodegenMode::Module=>"Module" },
        "prefix_identifiers":prefix_identifiers,"hoist_static":hoist_static,
        "cache_handlers":cache_handlers,"scope_id":scope_id,"ssr":ssr,"source_map":source_map,
        "comments":comments,"experimental_in_tag_comments":experimental_in_tag_comments,
        "experimental_patterned_template":experimental_patterned_template,
        "component_name":component_name,"inline":inline,"custom_renderer":custom_renderer,
        "binding_metadata":null,"is_ts":is_ts,"dialect":"V3","script_tables":null,
        "directive_contracts":[]})
}
fn parse_options() -> SfcParseOptions {
    SfcParseOptions {
        filename: "Owner.vue".into(),
        ..Default::default()
    }
}
fn sfc_options(hoist: bool) -> SfcCompileOptions {
    let mut options = SfcCompileOptions {
        parse: parse_options(),
        scope_id: Some("0123abcd".into()),
        ..Default::default()
    };
    options.template.compiler_options = Some(dom_options(hoist, false));
    options
}
fn sfc_options_wire(options: &SfcCompileOptions) -> Value {
    use vize_atelier_sfc::{
        PadOption, PropsDestructure, ScriptCompileOptions, StyleCompileOptions,
        TemplateCompileOptions,
    };
    let SfcCompileOptions {
        parse,
        script,
        template,
        style,
        vapor,
        scope_id,
    } = options;
    let SfcParseOptions {
        filename,
        source_map,
        pad,
        ignore_empty,
        template_parse_options,
    } = parse;
    assert!(template_parse_options.is_none());
    let parse = json!({"source_map":source_map,"pad":match pad {PadOption::None=>"None",PadOption::Line=>"Line",PadOption::Space=>"Space"},
        "ignore_empty":ignore_empty,"template_parse_options":null});
    let ScriptCompileOptions {
        id,
        inline_template,
        is_ts,
        reactive_props_destructure,
        props_destructure,
        define_model,
    } = script;
    let script = json!({"id":id,"inline_template":inline_template,"is_ts":is_ts,
        "reactive_props_destructure":reactive_props_destructure,"props_destructure":match props_destructure {
            PropsDestructure::False=>"False",PropsDestructure::True=>"True",PropsDestructure::Error=>"Error"},"define_model":define_model});
    let TemplateCompileOptions {
        vapor: template_vapor,
        id,
        ssr,
        ssr_css_vars,
        scoped,
        is_prod,
        is_ts,
        custom_renderer,
        dialect,
        compiler_options,
    } = template;
    assert_eq!(*dialect, vize_l0::config::VueVersion::V3);
    let compiler = compiler_options
        .as_ref()
        .expect("explicit normal DOM options");
    let template = json!({"vapor":template_vapor,"id":id,"ssr":ssr,"ssr_css_vars":ssr_css_vars,
        "scoped":scoped,"is_prod":is_prod,"is_ts":is_ts,"custom_renderer":custom_renderer,
        "dialect":"V3","compiler_options":dom_options_wire(compiler)});
    let StyleCompileOptions {
        id,
        scoped,
        trim,
        source_map,
        preprocessor_lang,
        data_attrs,
    } = style;
    let style = json!({"id":id,"scoped":scoped,"trim":trim,"source_map":source_map,
        "preprocessor_lang":preprocessor_lang,"data_attrs":data_attrs});
    json!({"entry":"parse_sfc -> compile_sfc","filename":filename,"scope_id":scope_id,
        "parse":parse,"script":script,"template":template,"style":style,"vapor":vapor,
        "hoist_static":compiler.hoist_static})
}
fn errors_wire(errors: &[CompilerError]) -> Value {
    Value::Array(
        errors
            .iter()
            .map(|error| {
                let CompilerError { code, message, loc } = error;
                json!({"code_number":*code as u16,"code":code.code(),"message":message.as_str(),
            "loc":loc.as_ref().map(|loc|json!({"start":loc.span.start,"end":loc.span.end}))})
            })
            .collect(),
    )
}
fn codegen_wire(result: &CodegenResult) -> Value {
    let CodegenResult {
        code,
        preamble,
        map,
    } = result;
    json!({"code":code.as_str(),"preamble":preamble.as_str(),"map":map.as_ref().map(|map|map.as_str())})
}
fn sections_wire(result: &CodegenResultWithSections) -> Value {
    let CodegenResultWithSections { result, sections } = result;
    json!({"result":codegen_wire(result),"sections":sections.map(|sections| {
        let vize_atelier_core::CodegenSections { imports_len, assets_start, assets_end,
            return_expr_start, return_expr_end }=sections;
        json!({"imports_len":imports_len,"assets_start":assets_start,"assets_end":assets_end,
            "return_expr_start":return_expr_start,"return_expr_end":return_expr_end})
    })})
}
fn sfc_wire(descriptor: &SfcDescriptor<'_>, result: &SfcCompileResult) -> Value {
    let SfcCompileResult {
        code,
        css,
        map,
        errors,
        warnings,
        bindings,
        macro_artifacts,
        dependencies,
    } = result;
    let macro_artifacts: Vec<_> = macro_artifacts
        .iter()
        .map(|artifact| {
            let vize_atelier_sfc::SfcMacroArtifact {
                kind,
                name,
                source,
                content,
                module_code,
                start,
                end,
            } = artifact;
            json!({"kind":kind,"name":name,"source":source,"content":content,
            "module_code":module_code,"start":start,"end":end})
        })
        .collect();
    // Explicit dependencies and module_code undo serde's display-only skips.
    json!({"descriptor":descriptor,"result":{"code":code.as_str(),"css":css,
        "map":map,"errors":errors,"warnings":warnings,"bindings":bindings,
        "macro_artifacts":macro_artifacts,"dependencies":dependencies}})
}
struct DomOutput<'a> {
    root: RootNode<'a>,
    errors: Vec<CompilerError>,
    result: CodegenResult,
    last: &'a RefCell<Option<Value>>,
}
impl Output for DomOutput<'_> {
    fn wire(&self) -> Value {
        let wire = json!({"kind":"dom","root":root_wire::root(&self.root),
            "errors":errors_wire(&self.errors),"result":codegen_wire(&self.result)});
        self.last.replace(Some(wire.clone()));
        wire
    }
}
struct SfcOutput<'a> {
    descriptor: SfcDescriptor<'a>,
    result: SfcCompileResult,
    last: &'a RefCell<Option<Value>>,
}
impl Output for SfcOutput<'_> {
    fn wire(&self) -> Value {
        let wire = json!({"kind":"sfc","output":sfc_wire(&self.descriptor,&self.result)});
        self.last.replace(Some(wire.clone()));
        wire
    }
}
struct DomRequest {
    source: String,
    hoist: bool,
    arena: Option<Allocator>,
    last: RefCell<Option<Value>>,
}
impl Request for DomRequest {
    type Output<'a> = DomOutput<'a>;
    fn request(&mut self) -> Self::Output<'_> {
        assert!(self.arena.is_none());
        self.arena = Some(Allocator::new());
        let (root, errors, result) = compile_template_with_options(
            self.arena.as_ref().expect("live arena"),
            &self.source,
            dom_options(self.hoist, false),
        );
        assert!(
            errors.is_empty() && !result.code.is_empty(),
            "required ordinary DOM request failed"
        );
        DomOutput {
            root,
            errors,
            result,
            last: &self.last,
        }
    }
    fn release_returned_resources(&mut self) {
        self.arena.take();
    }
    fn work_witness(&self) -> Value {
        let profiler = Arc::new(Profiler::new());
        let _scope = ProfilerScope::install(&profiler);
        profiler.set_enabled(true);
        profiler.clear();
        let arena = Allocator::new();
        let (root, errors, result) =
            compile_template_with_options(&arena, &self.source, dom_options(self.hoist, false));
        let profiled = json!({"kind":"dom","root":root_wire::root(&root),
            "errors":errors_wire(&errors),"result":codegen_wire(&result)});
        let counters = profiler.counter_summary();
        profiler.set_enabled(false);
        profiler.clear();
        assert_eq!(
            Some(&profiled),
            self.last.borrow().as_ref(),
            "actual profiled/unprofiled DOM equality"
        );
        assert_selected(&counters);
        let controls = dom_map_controls(&self.source, self.hoist);
        json!({"stable":{"kind":"ordinary-public-DOM-with-separate-profiler-replay",
            "profiled_output":profiled,"production_selection":counter_wire(&counters),"production_outcome":selection_wire(&counters),
            "map_controls":controls},"identity_receipt":{"kind":"none"}})
    }
}
struct SfcRequest {
    source: String,
    hoist: bool,
    last: RefCell<Option<Value>>,
}
impl Request for SfcRequest {
    type Output<'a> = SfcOutput<'a>;
    fn request(&mut self) -> Self::Output<'_> {
        let descriptor =
            parse_sfc(&self.source, parse_options()).expect("required whole SFC parse");
        let result =
            compile_sfc(&descriptor, sfc_options(self.hoist)).expect("required whole SFC compile");
        assert!(
            result.errors.is_empty() && !result.code.is_empty(),
            "required ordinary SFC request failed"
        );
        SfcOutput {
            descriptor,
            result,
            last: &self.last,
        }
    }
    fn work_witness(&self) -> Value {
        let profiler = Arc::new(Profiler::new());
        let _scope = ProfilerScope::install(&profiler);
        profiler.set_enabled(true);
        profiler.clear();
        let descriptor = parse_sfc(&self.source, parse_options()).expect("profiled SFC parse");
        let result =
            compile_sfc(&descriptor, sfc_options(self.hoist)).expect("profiled SFC compile");
        let profiled = json!({"kind":"sfc","output":sfc_wire(&descriptor,&result)});
        let counters = profiler.counter_summary();
        profiler.set_enabled(false);
        profiler.clear();
        assert_eq!(
            Some(&profiled),
            self.last.borrow().as_ref(),
            "actual profiled/unprofiled SFC equality"
        );
        assert_selected(&counters);
        // Public SFC composition requires both option layers to request maps.
        let mut mapped_options = sfc_options(self.hoist);
        mapped_options
            .template
            .compiler_options
            .as_mut()
            .expect("explicit mapped SFC DOM options")
            .source_map = true;
        let mapped = compile_sfc_with_template_syntax_and_codegen_options(
            &descriptor,
            mapped_options,
            TemplateSyntaxMode::Standard,
            CodegenOptions {
                source_map: true,
                ..Default::default()
            },
        )
        .expect("ordinary mapped SFC control");
        assert!(
            mapped.map.is_some(),
            "map-enabled public SFC control must return actual map"
        );
        json!({"stable":{"kind":"ordinary-whole-SFC-with-separate-profiler-replay",
            "profiled_output":profiled,"production_selection":counter_wire(&counters),"production_outcome":selection_wire(&counters),
            "map_control":{"entry":"compile_sfc_with_template_syntax_and_codegen_options",
                "source_map":true,"output":sfc_wire(&descriptor,&mapped)}},
            "identity_receipt":{"kind":"none"}})
    }
}
fn assert_selected(counters: &CounterSummary) {
    let files = counters
        .entries
        .iter()
        .find(|entry| entry.name == "l2.dom.files");
    assert!(
        files.is_some_and(|entry| entry.samples == 1 && entry.total == 1),
        "required public shipping request must actually select L2 exactly once"
    );
    let accepted = counters
        .entries
        .iter()
        .find(|entry| entry.name == "l2.dom.accepted");
    assert!(
        accepted.is_some_and(|entry| entry.samples == 1 && entry.total == 1),
        "authoritative final L2 selection must accept exactly once"
    );
    assert!(
        !counters
            .entries
            .iter()
            .any(|entry| entry.name.starts_with("l2.dom.legacy.") && entry.total != 0),
        "a legacy outcome cannot receive migrated shipping-path credit"
    );
}
fn selection_wire(counters: &CounterSummary) -> Value {
    let accepted = counters
        .entries
        .iter()
        .find(|entry| entry.name == "l2.dom.accepted")
        .expect("actual accepted counter");
    let files = counters
        .entries
        .iter()
        .find(|entry| entry.name == "l2.dom.files")
        .expect("actual L2 file counter");
    json!({"accepted":{"samples":accepted.samples,"total":accepted.total},
        "files":{"samples":files.samples,"total":files.total},
        "legacy_nonzero":counters.entries.iter().filter(|entry|entry.name.starts_with("l2.dom.legacy.")&&entry.total!=0)
            .map(|entry|json!({"name":entry.name,"samples":entry.samples,"total":entry.total})).collect::<Vec<_>>()})
}
fn counter_wire(counters: &CounterSummary) -> Value {
    Value::Array(
        counters
            .entries
            .iter()
            .map(|entry| {
                json!({"name":entry.name,"samples":entry.samples,
        "total":entry.total,"min":entry.min,"max":entry.max,
        "average_ieee754_hex":format!("{:016x}",entry.average.to_bits())})
            })
            .collect(),
    )
}
fn dom_map_controls(source: &str, hoist: bool) -> Value {
    let compile = |mapped| {
        let arena = Allocator::new();
        let (errors,result)=compile_sfc_template_with_custom_elements_and_template_syntax_and_hoisted_scope_id_with_sections_and_codegen_options(
            &arena,source,dom_options(hoist,mapped),TemplateSyntaxMode::Standard,None,
            CustomElementMatcher::default(),CodegenOptions::default());
        assert!(errors.is_empty() && !result.result.code.is_empty());
        if mapped {
            assert!(result.result.map.is_some());
        }
        json!({"errors":errors_wire(&errors),"output":sections_wire(&result)})
    };
    let unmapped = compile(false);
    let mapped = compile(true);
    assert_eq!(
        unmapped["output"]["result"]["code"],
        mapped["output"]["result"]["code"]
    );
    assert_eq!(
        unmapped["output"]["result"]["preamble"],
        mapped["output"]["result"]["preamble"]
    );
    assert_eq!(unmapped["output"]["sections"], mapped["output"]["sections"]);
    json!({"entry":"compile_sfc_template_with_custom_elements_and_template_syntax_and_hoisted_scope_id_with_sections_and_codegen_options",
        "unmapped":unmapped,"mapped":mapped})
}
pub fn execute(spec: &CellSpec, runner: &mut impl CaseRunner) -> Result<(), String> {
    let frozen = cells()
        .into_iter()
        .find(|cell| cell.id == spec.id)
        .ok_or_else(|| "unlisted S cell".to_owned())?;
    if frozen != *spec {
        return Err("S descriptor differs from frozen source".to_owned());
    }
    let source = spec
        .input
        .get("source")
        .and_then(Value::as_str)
        .ok_or_else(|| "missing S source".to_owned())?
        .to_owned();
    let hoist = spec
        .options
        .get("hoist_static")
        .and_then(Value::as_bool)
        .ok_or_else(|| "missing S hoist".to_owned())?;
    assert!(
        !vize_l0::profiler::active_profiler_is_enabled(),
        "ordinary no-profiler shipping window required"
    );
    if spec.id.starts_with("s.dom.") {
        let mut options = dom_options_wire(&dom_options(hoist, false));
        options["template_syntax"] = json!("Standard");
        options["entry"] = json!("compile_template_with_options");
        assert_eq!(
            options, spec.options,
            "every actual DOM option matches catalog"
        );
        let mut request = DomRequest {
            source,
            hoist,
            arena: None,
            last: RefCell::new(None),
        };
        runner.run(spec, &mut request)
    } else if spec.id.starts_with("s.sfc.") {
        assert_eq!(
            sfc_options_wire(&sfc_options(hoist)),
            spec.options,
            "every actual SFC option matches catalog"
        );
        let mut request = SfcRequest {
            source,
            hoist,
            last: RefCell::new(None),
        };
        runner.run(spec, &mut request)
    } else {
        Err("unknown S request".to_owned())
    }
}
