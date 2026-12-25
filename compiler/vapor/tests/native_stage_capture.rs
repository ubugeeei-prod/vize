use vize_atelier_core::{TemplateSyntaxMode, options::CustomElementMatcher};
use vize_carton::Allocator;
use vize_compiler_vapor::{
    VaporCompilerExperimentalOptions, VaporCompilerOptions, compile_vapor_with_sfc_context,
    compile_vapor_with_sfc_context_and_capture,
};
use vize_shared_lib::dump::{Dump, Mode};
use vize_shared_lib::{
    dump::capture::{CaptureOutcome, StageCapture},
    level::Level,
};

fn compile(source: &str, options: VaporCompilerOptions) -> (vize_carton::String, StageCapture) {
    let allocator = Allocator::new();
    let mut capture = StageCapture::new("vapor");
    let (result, errors) = compile_vapor_with_sfc_context_and_capture(
        &allocator,
        source,
        options.clone(),
        TemplateSyntaxMode::Standard,
        CustomElementMatcher::default(),
        VaporCompilerExperimentalOptions::default(),
        None,
        &mut capture,
    );
    assert!(errors.is_empty(), "{errors:?}");
    assert!(
        result.error_messages.is_empty(),
        "{:?}",
        result.error_messages
    );
    let (baseline, baseline_errors) = compile_vapor_with_sfc_context(
        &allocator,
        source,
        options,
        TemplateSyntaxMode::Standard,
        CustomElementMatcher::default(),
        VaporCompilerExperimentalOptions::default(),
        None,
    );
    assert!(baseline_errors.is_empty(), "{baseline_errors:?}");
    assert_eq!(result.code, baseline.code);
    (result.code, capture)
}

#[test]
fn accepted_vapor_pages_describe_the_checked_emitter_input() {
    let (code, capture) = compile("<div>hello</div>", VaporCompilerOptions::default());
    assert!(!code.is_empty());
    assert_eq!(capture.outcome, CaptureOutcome::Accepted);
    assert_eq!(
        capture
            .options
            .iter()
            .find(|option| option.name == "template_syntax")
            .map(|option| option.value.as_str()),
        Some("Standard")
    );
    assert_eq!(
        capture
            .options
            .iter()
            .find(|option| option.name == "ssr")
            .map(|option| option.value.as_str()),
        Some("false")
    );
    assert_eq!(
        capture
            .options
            .iter()
            .find(|option| option.name == "scope_id")
            .map(|option| option.value.as_str()),
        Some("<none>")
    );
    assert_eq!(
        capture
            .pages
            .iter()
            .map(|page| page.level)
            .collect::<Vec<_>>(),
        [
            Level::L1,
            Level::L2,
            Level::L2,
            Level::L3,
            Level::L3,
            Level::L3,
            Level::L4
        ]
    );
    assert_eq!(capture.pages[0].text.as_str(), "<div>hello</div>");
    let l2 = vize_ir_l2::dump::Page::parse(&capture.pages[1].text).expect("L2 page parses");
    assert_eq!(l2.print_to_string(Mode::Full), capture.pages[1].text);
    let l3 = vize_ir_l3::dump::Page::parse(&capture.pages[3].text).expect("L3 page parses");
    assert_eq!(l3.print_to_string(Mode::Full), capture.pages[3].text);
    // Vapor returns a complete backend module. The SFC adapter may later
    // rewrite its imports and render function as it composes the SFC script.
    assert_eq!(capture.pages[6].step, "emit");
    assert_eq!(capture.pages[6].text, code);
}

#[test]
fn retained_vapor_module_has_no_native_pages() {
    let (code, capture) = compile(
        "<div>hello</div>",
        VaporCompilerOptions {
            davinci_retained_lane: true,
            ..Default::default()
        },
    );
    assert!(!code.is_empty());
    assert!(matches!(capture.outcome, CaptureOutcome::Legacy(_)));
    assert!(capture.pages.is_empty());
}

#[test]
fn v_pre_selects_retained_vapor_without_native_pages() {
    let (code, capture) = compile(
        "<div v-pre>{{ literal }}</div>",
        VaporCompilerOptions::default(),
    );
    assert!(!code.is_empty());
    assert!(matches!(capture.outcome, CaptureOutcome::Legacy(_)));
    assert!(capture.pages.is_empty());
}
