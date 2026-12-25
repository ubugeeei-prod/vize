use super::{
    SfcScriptOutputMode, compile_sfc_for_adapter_with_experimental_options,
    compile_sfc_for_adapter_with_stage_capture,
    compile_sfc_for_adapter_with_stage_capture_and_clock,
};
use crate::types::{SfcCompileExperimentalOptions, SfcCompileOptions, SfcParseOptions};
use vize_atelier_core::{CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher};
use vize_shared_lib::dump::capture::{CaptureOutcome, TimingScope};

static CLOCK: core::sync::atomic::AtomicU64 = core::sync::atomic::AtomicU64::new(0);

fn test_clock() -> u64 {
    CLOCK.fetch_add(10, core::sync::atomic::Ordering::Relaxed)
}

fn compile_both(
    source: &str,
    syntax: TemplateSyntaxMode,
) -> (
    crate::types::SfcCompileResult,
    vize_shared_lib::dump::capture::StageCapture,
) {
    compile_both_with_options(source, syntax, SfcCompileOptions::default())
}

fn compile_both_with_options(
    source: &str,
    syntax: TemplateSyntaxMode,
    options: SfcCompileOptions,
) -> (
    crate::types::SfcCompileResult,
    vize_shared_lib::dump::capture::StageCapture,
) {
    let descriptor = crate::parse::parse_sfc(source, SfcParseOptions::default()).unwrap();
    let normal = compile_sfc_for_adapter_with_experimental_options(
        &descriptor,
        options.clone(),
        syntax,
        CustomElementMatcher::default(),
        CodegenOptions::default(),
        SfcScriptOutputMode::SeparateTemplate,
        SfcCompileExperimentalOptions::default(),
    )
    .unwrap();
    let (observed, capture) = compile_sfc_for_adapter_with_stage_capture(
        &descriptor,
        options,
        syntax,
        CustomElementMatcher::default(),
        CodegenOptions::default(),
        SfcScriptOutputMode::SeparateTemplate,
        SfcCompileExperimentalOptions::default(),
    )
    .unwrap();
    assert_eq!(
        serde_json::to_value(&observed).unwrap(),
        serde_json::to_value(&normal).unwrap(),
        "capturing stages must not change the compiled SFC",
    );
    (observed, capture)
}

#[test]
fn accepted_ssr_sfc_carries_its_own_backend_pages() {
    let mut options = SfcCompileOptions::default();
    options.template.ssr = true;
    let (_, capture) = compile_both_with_options(
        "<template><div>hello</div></template>",
        TemplateSyntaxMode::Standard,
        options,
    );
    assert_eq!(capture.target, "ssr");
    assert_eq!(capture.outcome, CaptureOutcome::Accepted);
    assert!(
        capture
            .options
            .iter()
            .any(|option| option.name == "ssr" && option.value == "true")
    );
    assert!(!capture.pages.is_empty());
}

#[test]
fn accepted_vapor_sfc_carries_its_own_backend_pages() {
    let mut options = SfcCompileOptions::default();
    options.vapor = true;
    let (_, capture) = compile_both_with_options(
        "<template><div>hello</div></template>",
        TemplateSyntaxMode::Standard,
        options,
    );
    assert_eq!(capture.target, "vapor");
    assert_eq!(capture.outcome, CaptureOutcome::Accepted);
    assert!(
        capture
            .options
            .iter()
            .any(|option| option.name == "vapor" && option.value == "true")
    );
    assert!(!capture.pages.is_empty());
}

#[test]
fn accepted_dom_sfc_carries_only_the_stages_that_produced_its_module() {
    let (_, capture) = compile_both(
        "<template><div>{{ message }}</div></template>",
        TemplateSyntaxMode::Standard,
    );
    assert_eq!(capture.target, "dom");
    assert_eq!(capture.outcome, CaptureOutcome::Accepted);
    assert!(!capture.pages.is_empty());
}

#[test]
fn host_clock_times_product_steps_and_the_selected_fused_walk() {
    CLOCK.store(0, core::sync::atomic::Ordering::Relaxed);
    let descriptor = crate::parse::parse_sfc(
        "<template><div>{{ message }}</div></template>",
        SfcParseOptions::default(),
    )
    .unwrap();
    let (_, capture) = compile_sfc_for_adapter_with_stage_capture_and_clock(
        &descriptor,
        SfcCompileOptions::default(),
        TemplateSyntaxMode::Standard,
        CustomElementMatcher::default(),
        CodegenOptions::default(),
        SfcScriptOutputMode::SeparateTemplate,
        SfcCompileExperimentalOptions::default(),
        test_clock,
    )
    .unwrap();
    assert!(capture.timings_observed);
    assert_eq!(
        capture
            .timings
            .iter()
            .map(|timing| (timing.scope, timing.step, timing.nanos))
            .collect::<Vec<_>>(),
        [
            (TimingScope::Step, "parse", 10),
            (TimingScope::Step, "lower", 10),
            (TimingScope::Step, "hoist-static", 10),
            (TimingScope::Step, "template-complexity", 10),
            (TimingScope::Walk, "hoist-static", 30),
        ]
    );
}

#[test]
fn script_and_template_keep_the_observed_module_identical() {
    let (result, capture) = compile_both(
        "<script>export default { name: 'WithTemplate' }</script><template><div>hello</div></template>",
        TemplateSyntaxMode::Standard,
    );
    assert!(result.errors.is_empty());
    assert_eq!(capture.target, "dom");
    assert_eq!(capture.outcome, CaptureOutcome::Accepted);
    assert!(!capture.pages.is_empty());
}

#[test]
fn script_setup_template_error_discards_provisional_pages() {
    let (result, capture) = compile_both(
        "<script setup>const foo = () => {}</script><template><div>{{ foo( }}</div></template>",
        TemplateSyntaxMode::Standard,
    );
    assert_eq!(result.errors.len(), 1);
    assert_eq!(result.errors[0].code.as_deref(), Some("TEMPLATE_ERROR"));
    assert_eq!(capture.target, "dom");
    assert!(matches!(capture.outcome, CaptureOutcome::Unavailable(_)));
    assert!(capture.pages.is_empty());
}

#[test]
fn native_quirks_template_selection_carries_product_pages() {
    let (_, capture) = compile_both(
        "<template><div>{{ message }}</div></template>",
        TemplateSyntaxMode::Quirks,
    );
    assert_eq!(capture.target, "dom");
    assert_eq!(capture.outcome, CaptureOutcome::Accepted);
    assert!(!capture.pages.is_empty());
}

#[test]
fn script_only_sfc_has_no_template_stages() {
    let (_, capture) = compile_both(
        "<script>export default { name: 'OnlyScript' }</script>",
        TemplateSyntaxMode::Standard,
    );
    assert_eq!(capture.target, "dom");
    assert!(matches!(capture.outcome, CaptureOutcome::Unavailable(_)));
    assert!(capture.pages.is_empty());
}
