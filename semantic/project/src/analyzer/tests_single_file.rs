use super::{CrossFileAnalyzer, CrossFileOptions};
use crate::diagnostics::CrossFileDiagnosticKind;
use std::path::Path;
use vize_semantic::AnalyzerOptions;

mod nested_callbacks;

#[test]
fn project_ssr_capability_preserves_the_public_boundary_group_switch() {
    for (group_enabled, ssr_enabled, expected) in [
        (false, false, vec![]),
        (false, true, vec![]),
        (true, false, vec!["vize:croquis/cf/async-no-suspense"]),
        (
            true,
            true,
            vec![
                "vize:croquis/cf/async-no-suspense",
                "vize:croquis/cf/browser-api-ssr",
            ],
        ),
    ] {
        let mut analyzer = CrossFileAnalyzer::new(
            CrossFileOptions::minimal().with_server_client_boundary(group_enabled),
        );
        analyzer.set_ssr_enabled(ssr_enabled);
        let mut single = vize_semantic::Analyzer::with_options(AnalyzerOptions::full());
        single.analyze_script_setup("await Promise.resolve(); window.innerWidth;");
        let mut analysis = single.finish();
        // Supply the macro fact directly: this checks group/context policy,
        // independently of the script parser's await-fact producer.
        analysis
            .macros
            .add_top_level_await("Promise.resolve()".into(), 0, 23);
        analyzer.add_file_with_analysis(Path::new("App.vue"), "", analysis);
        let result = analyzer.analyze();
        let mut codes = result
            .diagnostics
            .iter()
            .map(|diagnostic| diagnostic.code())
            .collect::<Vec<_>>();
        codes.sort_unstable();
        assert_eq!(codes, expected);
        if !group_enabled {
            assert_eq!(vize_shared_lib::cstr!("{:?}", result.diagnostics), "[]");
            assert_eq!(vize_shared_lib::cstr!("{:?}", result.boundaries), "[]");
        }
    }
}

#[test]
fn test_reactivity_wrappers_detected() {
    let mut analyzer = CrossFileAnalyzer::new(CrossFileOptions::minimal());

    analyzer.add_file(
        Path::new("Test.ts"),
        r#"import { ref, computed, reactive, shallowRef, toRef, toRefs } from 'vue'

const count = ref(0)
const doubled = computed(() => count.value * 2)
const state = reactive({ name: 'test' })
const shallow = shallowRef({ deep: 'value' })
const props = defineProps<{ item: { name: string } }>()
const nameRef = toRef(props, 'item')"#,
    );

    let analysis = analyzer
        .get_analysis(analyzer.registry().iter().next().unwrap().id)
        .unwrap();

    // Check reactivity tracking
    assert!(vize_semantic::facts::reactivity_is_reactive(
        analysis, "count"
    ));
    assert!(vize_semantic::facts::reactivity_is_reactive(
        analysis, "doubled"
    ));
    assert!(vize_semantic::facts::reactivity_is_reactive(
        analysis, "state"
    ));
    assert!(vize_semantic::facts::reactivity_is_reactive(
        analysis, "shallow"
    ));
    assert!(vize_semantic::facts::reactivity_is_reactive(
        analysis, "nameRef"
    ));
}

#[test]
fn test_define_props_with_type() {
    let mut analyzer = CrossFileAnalyzer::new(CrossFileOptions::minimal());

    analyzer.add_file(
        Path::new("Test.ts"),
        r#"const props = defineProps<{
    msg: string
    count?: number
    user: { name: string; age: number }
}>()"#,
    );

    let analysis = analyzer
        .get_analysis(analyzer.registry().iter().next().unwrap().id)
        .unwrap();

    assert_eq!(analysis.macros.props().len(), 3);
    assert!(
        analysis
            .macros
            .props()
            .iter()
            .any(|p| p.name.as_str() == "msg" && p.required)
    );
    assert!(
        analysis
            .macros
            .props()
            .iter()
            .any(|p| p.name.as_str() == "count" && !p.required)
    );
    assert!(
        analysis
            .macros
            .props()
            .iter()
            .any(|p| p.name.as_str() == "user" && p.required)
    );
}

#[test]
fn test_define_emits() {
    let mut analyzer = CrossFileAnalyzer::new(CrossFileOptions::minimal());

    analyzer.add_file(
        Path::new("Test.ts"),
        r#"const emit = defineEmits<{
    (e: 'update', value: string): void
    (e: 'delete', id: number): void
}>()"#,
    );

    let analysis = analyzer
        .get_analysis(analyzer.registry().iter().next().unwrap().id)
        .unwrap();

    assert_eq!(analysis.macros.emits().len(), 2);
}

#[test]
fn test_invalid_exports_in_script_setup() {
    let _analyzer = CrossFileAnalyzer::new(CrossFileOptions::minimal());

    // Use Analyzer directly for script setup context
    let mut single_analyzer = vize_semantic::Analyzer::with_options(AnalyzerOptions::full());
    single_analyzer.analyze_script_setup(
        r#"export const foo = 'bar'
export function hello() {}
export default {}"#,
    );
    let analysis = single_analyzer.finish();

    // Should detect invalid exports in script setup
    assert!(analysis.invalid_exports.len() >= 2);
}

#[test]
fn test_type_exports_allowed() {
    let _analyzer = CrossFileAnalyzer::new(CrossFileOptions::minimal());

    // Use Analyzer directly for script setup context
    let mut single_analyzer = vize_semantic::Analyzer::with_options(AnalyzerOptions::full());
    single_analyzer.analyze_script_setup(
        r#"export type Props = { msg: string }
export interface Emits {
    (e: 'update', value: string): void
}"#,
    );
    let analysis = single_analyzer.finish();

    // Type exports should be allowed and tracked
    assert_eq!(analysis.type_exports.len(), 2);
    // No invalid exports for type declarations
    assert_eq!(analysis.invalid_exports.len(), 0);
}

#[test]
fn test_scope_tracking_lifecycle_hooks() {
    let _analyzer = CrossFileAnalyzer::new(CrossFileOptions::minimal());

    // Use Analyzer directly for script setup context
    let mut single_analyzer = vize_semantic::Analyzer::with_options(AnalyzerOptions::full());
    single_analyzer.analyze_script_setup(
        r#"import { onMounted, onUnmounted, ref } from 'vue'

const count = ref(0)

onMounted(() => {
    console.log('mounted')
    count.value++
})

onUnmounted(() => {
    console.log('unmounted')
})"#,
    );
    let analysis = single_analyzer.finish();

    // Should have scopes for lifecycle hooks (client-only scopes)
    let client_only_scopes: Vec<_> = analysis
        .scopes
        .iter()
        .filter(|s| s.kind == vize_semantic::ScopeKind::ClientOnly)
        .collect();

    assert_eq!(
        client_only_scopes.len(),
        2,
        "Should have 2 client-only scopes for onMounted and onUnmounted"
    );
}

#[test]
fn test_lifecycle_hook_without_cleanup_is_reported() {
    let mut analyzer = CrossFileAnalyzer::new(CrossFileOptions::minimal().with_setup_context(true));

    analyzer.add_file(
        Path::new("MountedOnly.vue"),
        r#"import { onMounted } from 'vue'

onMounted(() => {
    window.addEventListener('resize', () => {})
})"#,
    );

    let result = analyzer.analyze();
    assert!(result.diagnostics.iter().any(|diagnostic| {
        matches!(
            &diagnostic.kind,
            CrossFileDiagnosticKind::LifecycleHookWithoutCleanup {
                hook_name,
                cleanup_hook,
            } if hook_name == "onMounted" && cleanup_hook == "onUnmounted"
        )
    }));
}

#[test]
fn test_lifecycle_hook_without_cleanup_ignores_identifier_handler_that_acquires_nothing() {
    let mut analyzer = CrossFileAnalyzer::new(CrossFileOptions::minimal().with_setup_context(true));

    analyzer.add_file(
        Path::new("MountedIdentifier.vue"),
        r#"import { onMounted } from 'vue'

function start() {}
onMounted(start)"#,
    );

    let result = analyzer.analyze();
    assert!(!result.diagnostics.iter().any(|diagnostic| {
        matches!(
            &diagnostic.kind,
            CrossFileDiagnosticKind::LifecycleHookWithoutCleanup { .. }
        )
    }));
}

#[test]
fn test_lifecycle_hook_ignores_mounted_that_only_updates_state() {
    let mut analyzer = CrossFileAnalyzer::new(CrossFileOptions::minimal().with_setup_context(true));

    analyzer.add_file(
        Path::new("MountedState.vue"),
        r#"import { onMounted, ref } from 'vue'

const count = ref(0)
onMounted(() => {
    count.value++
    console.log(count.value)
})"#,
    );

    let result = analyzer.analyze();
    assert!(!result.diagnostics.iter().any(|diagnostic| {
        matches!(
            &diagnostic.kind,
            CrossFileDiagnosticKind::LifecycleHookWithoutCleanup { .. }
        )
    }));
}

#[test]
fn test_before_unmount_and_scope_dispose_count_as_mounted_cleanup() {
    let mut analyzer = CrossFileAnalyzer::new(CrossFileOptions::minimal().with_setup_context(true));

    analyzer.add_file(
        Path::new("BeforeUnmount.vue"),
        r#"import { onBeforeUnmount, onMounted } from 'vue'

onMounted(() => document.documentElement.addEventListener('mouseup', () => {}))
onBeforeUnmount(() => document.documentElement.removeEventListener('mouseup', () => {}))"#,
    );
    analyzer.add_file(
        Path::new("ScopeDispose.vue"),
        r#"import { onMounted, onScopeDispose } from 'vue'

onMounted(() => window.addEventListener('resize', () => {}))
onScopeDispose(() => window.removeEventListener('resize', () => {}))"#,
    );

    let result = analyzer.analyze();
    assert!(!result.diagnostics.iter().any(|diagnostic| {
        matches!(
            &diagnostic.kind,
            CrossFileDiagnosticKind::LifecycleHookWithoutCleanup { .. }
        )
    }));
}

#[test]
fn test_browser_api_requires_ident_boundary_and_sees_script_window() {
    let mut analyzer =
        CrossFileAnalyzer::new(CrossFileOptions::minimal().with_server_client_boundary(true));

    analyzer.add_file(
        Path::new("App.vue"),
        r#"const confirmationMessage = 'Delete?'
function confirmDeleting() {}
async function fetchItems() {}
const width = window.innerWidth
"#,
    );

    let result = analyzer.analyze();
    let apis: Vec<_> = result
        .diagnostics
        .iter()
        .filter_map(|diagnostic| match &diagnostic.kind {
            CrossFileDiagnosticKind::BrowserApiInSsr { api, .. } => Some(api.as_str()),
            _ => None,
        })
        .collect();
    assert!(apis.contains(&"window"), "{apis:?}");
    assert!(
        !apis.iter().any(|api| *api == "confirm" || *api == "fetch"),
        "{apis:?}"
    );
}

#[test]
fn test_template_browser_api_reports_only_unshadowed_free_globals() {
    let mut analyzer =
        CrossFileAnalyzer::new(CrossFileOptions::minimal().with_server_client_boundary(true));
    let script = r#"
import { ref } from "vue";

const props = defineProps<{ place: { location: string } }>();
const prompt = ref("");
"#;
    let template = r#"
  <p>{{ props.place.location }}</p>
  <input v-model="prompt" aria-label="Prompt" />
  <p>{{ location.href }}</p>
"#;
    let allocator = vize_carton::Allocator::new();
    let (root, errors) = vize_parser::parse(&allocator, template);
    assert!(
        errors.is_empty(),
        "template should parse cleanly: {errors:?}"
    );
    let mut single = vize_semantic::Analyzer::with_options(AnalyzerOptions::full());
    single.analyze_script_setup(script);
    single.analyze_template(&root);
    analyzer.add_file_with_analysis(Path::new("MyAddress.vue"), script, single.finish());

    let result = analyzer.analyze();
    let apis: Vec<_> = result
        .diagnostics
        .iter()
        .filter_map(|diagnostic| match &diagnostic.kind {
            CrossFileDiagnosticKind::BrowserApiInSsr { api, .. } => Some(api.as_str()),
            _ => None,
        })
        .collect();

    assert_eq!(apis, vec!["location"]);
}

#[test]
fn test_lifecycle_hook_with_cleanup_is_allowed() {
    let mut analyzer = CrossFileAnalyzer::new(CrossFileOptions::minimal().with_setup_context(true));

    analyzer.add_file(
        Path::new("MountedPair.vue"),
        r#"import { onMounted, onUnmounted, onActivated, onDeactivated } from 'vue'

onMounted(() => {})
onUnmounted(() => {})
onActivated(() => {})
onDeactivated(() => {})"#,
    );

    let result = analyzer.analyze();
    assert!(!result.diagnostics.iter().any(|diagnostic| {
        matches!(
            &diagnostic.kind,
            CrossFileDiagnosticKind::LifecycleHookWithoutCleanup { .. }
        )
    }));
}
