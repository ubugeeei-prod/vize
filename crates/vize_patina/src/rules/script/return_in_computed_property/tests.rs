mod factory_provenance;
mod ownership;

use super::ReturnInComputedProperty;
use crate::rules::script::{ScriptLintResult, ScriptLinter};

fn lint(source: &str) -> ScriptLintResult {
    let mut linter = ScriptLinter::new();
    linter.add_rule(Box::new(ReturnInComputedProperty));
    linter.lint(source, 0)
}

// --- Composition API ---

#[test]
fn test_valid_composition_returns() {
    // Concise arrow, block arrow with return, function expression with return.
    assert_eq!(
        lint("const d = computed(() => count.value * 2)").error_count,
        0
    );
    assert_eq!(
        lint("const d = computed(() => { return count.value })").error_count,
        0
    );
    assert_eq!(
        lint("const d = computed(function () { return count.value })").error_count,
        0
    );
}

#[test]
fn test_invalid_block_arrow_without_return() {
    let result = lint("const d = computed(() => { const v = count.value })");
    assert_eq!(result.error_count, 1);
    insta::assert_debug_snapshot!(result.diagnostics);
}

#[test]
fn test_invalid_function_expression_without_return() {
    assert_eq!(
        lint("const d = computed(function () { const v = count.value })").error_count,
        1
    );
}

#[test]
fn test_writable_getter() {
    // Only the getter is checked; the setter never needs to return.
    let invalid =
        "const v = computed({ get() { const n = count.value }, set(x) { count.value = x } })";
    assert_eq!(lint(invalid).error_count, 1);
    let valid = "const v = computed({ get() { return count.value }, set(x) { count.value = x } })";
    assert_eq!(lint(valid).error_count, 0);
}

#[test]
fn test_invalid_return_only_in_nested_function() {
    // The only `return` belongs to a nested function, not the getter.
    assert_eq!(
        lint("const d = computed(() => { const h = () => { return count.value } })").error_count,
        1
    );
}

#[test]
fn test_valid_return_in_branch() {
    assert_eq!(
        lint("const s = computed(() => { if (c.value) { return 'p' } return 'n' })").error_count,
        0
    );
}

#[test]
fn test_invalid_bare_return_without_value() {
    // `return;` does not produce a value.
    assert_eq!(
        lint("const d = computed(() => { if (!c.value) { return } })").error_count,
        1
    );
}

#[test]
fn test_ignores_non_computed_call() {
    assert_eq!(
        lint("const r = useFoo(() => { const x = 1 })").error_count,
        0
    );
}

#[test]
fn test_multiple_invalid_computed_reported() {
    assert_eq!(
        lint("const a = computed(() => { let x = 1 })\nconst b = computed(() => { let y = 2 })")
            .error_count,
        2
    );
}

// --- Options API ---

#[test]
fn test_valid_options_getters() {
    // Method getter with return and concise-arrow getter.
    assert_eq!(
        lint("export default { computed: { total() { return this.a } } }").error_count,
        0
    );
    assert_eq!(
        lint("export default { computed: { total: () => this.a } }").error_count,
        0
    );
}

#[test]
fn test_invalid_options_getter_without_return() {
    let result = lint("export default { computed: { total() { const s = this.a } } }");
    assert_eq!(result.error_count, 1);
    insta::assert_debug_snapshot!(result.diagnostics);
}

#[test]
fn test_invalid_options_accessor_getter_without_return() {
    let source = "export default { computed: { value: { get() { const n = this.count }, set(v) { this.count = v } } } }";
    assert_eq!(lint(source).error_count, 1);
}

#[test]
fn test_define_component_options_getter() {
    let source = "import { defineComponent } from 'vue'\nexport default defineComponent({ computed: { total() { const s = this.a } } })";
    assert_eq!(lint(source).error_count, 1);
}

#[test]
fn test_identifier_export_options_getter() {
    let source = "const c = { computed: { total() { const s = this.a } } }\nexport default c";
    assert_eq!(lint(source).error_count, 1);
}

#[test]
fn test_valid_no_getter_to_check() {
    // No `computed` option, and a spread (`...mapGetters`) is ignored.
    assert_eq!(
        lint("export default { data() { return { count: 0 } } }").error_count,
        0
    );
    assert_eq!(
        lint("export default { computed: { ...mapGetters(['count']) } }").error_count,
        0
    );
}

#[test]
fn test_multiple_options_getters_mixed() {
    let source =
        "export default { computed: { good() { return this.a }, bad() { const x = this.b } } }";
    assert_eq!(lint(source).error_count, 1);
}

#[test]
fn ignores_ordinary_objects_with_a_computed_key() {
    for source in [
        include_str!(
            "../../../../../../tests/_fixtures/differential/linter/computed-component-context/OrdinaryConfig.ts.txt"
        ),
        "const config = { nested: { computed: { load() { sendTelemetry() } } } }",
        "export default { methods: { load() { return { computed: { run() { sendTelemetry() } } } } } }",
        "const config = { computed: { load: { get() { sendTelemetry() } } } }",
    ] {
        assert_eq!(lint(source).diagnostics.len(), 0, "{source}");
    }
}

#[test]
fn reports_only_the_component_getter_in_a_mixed_module() {
    let source = include_str!(
        "../../../../../../tests/_fixtures/differential/linter/computed-component-context/Mixed.ts.txt"
    );
    let diagnostics: Vec<_> = lint(source)
        .diagnostics
        .into_iter()
        .map(|diagnostic| (diagnostic.rule_name, diagnostic.start, diagnostic.end))
        .collect();
    assert_eq!(
        diagnostics,
        vec![("script/return-in-computed-property", 111, 129)]
    );
}

#[test]
fn still_checks_named_and_registered_component_getters() {
    for source in [
        "const Card = defineComponent({ computed: { count() { readCount() } } })",
        "const options = { computed: { count() { readCount() } } }; const Card = defineComponent(options)",
        "app.component('card', { computed: { count() { readCount() } } })",
    ] {
        assert_eq!(lint(source).diagnostics.len(), 1, "{source}");
    }
}

#[test]
fn ignores_ordinary_computed_objects_in_script_setup() {
    let source = include_str!(
        "../../../../../../tests/_fixtures/differential/linter/computed-component-context/SetupConfig.vue.txt"
    );
    let result = crate::Linter::with_preset(crate::LintPreset::Incremental)
        .with_enabled_rules(Some(vec!["script/return-in-computed-property".into()]))
        .lint_sfc(source, "SetupConfig.vue");
    assert_eq!(
        (
            result.error_count,
            result.warning_count,
            result.diagnostics.len()
        ),
        (0, 0, 0)
    );
}

#[test]
fn still_checks_inline_and_identifier_bound_local_components() {
    for source in [
        "export default { components: { Child: { computed: { count() { readCount() } } } } }",
        "const Child = { computed: { count() { readCount() } } }; export default { components: { Child } }",
        "const Child = { computed: { count() { readCount() } }, components: { Child } }; export default { components: { Child } }",
    ] {
        assert_eq!(lint(source).diagnostics.len(), 1, "{source}");
    }
}

#[test]
fn still_checks_inherited_and_legacy_component_getters() {
    for source in [
        "const mixin = { computed: { count() { readCount() } } }; export default { mixins: [mixin] }",
        "const base = { computed: { count() { readCount() } } }; export default { extends: base }",
        "const base = { computed: { count() { readCount() } } }; export default { ...base }",
        "Vue.extend({ computed: { count() { readCount() } } })",
        "Vue.mixin({ computed: { count() { readCount() } } })",
        "new Vue({ computed: { count() { readCount() } } })",
        "defineNuxtComponent({ computed: { count() { readCount() } } })",
        "// @vue/component\nconst options = { computed: { count() { readCount() } } }",
    ] {
        assert_eq!(lint(source).diagnostics.len(), 1, "{source}");
    }
}

#[test]
fn marker_belongs_to_the_component_and_not_its_nested_data() {
    let source = include_str!(
        "../../../../../../tests/_fixtures/differential/linter/computed-component-context/MarkedComponent.ts.txt"
    );
    assert_eq!(lint(source).diagnostics.len(), 0);
}

#[test]
fn separate_markers_keep_each_component_getter() {
    let source = "// @vue/component\nconst A = {computed:{load(){foo()}}};\n// @vue/component\nconst B = {computed:{load(){foo()}}};";
    assert_eq!(lint(source).diagnostics.len(), 2);
}
