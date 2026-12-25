use super::{
    VUE_RUNTIME_DOM_STUB_TYPES, create_project_case_without_node_modules, resolve_test_tsgo_binary,
    snapshot_project_diagnostics, write_test_vue_stub,
};

#[test]
fn authored_public_attrs_keep_the_exact_upstream_contract() {
    assert!(
        std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none()
            || std::env::var_os("VIZE_TEST_DISABLE_TSGO").is_none(),
        "required native control cannot be disabled"
    );
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let original = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/vue-language-tools/upstream/test-workspace/tsc/#5106/main.vue"
    ));
    let shared = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/vue-language-tools/upstream/test-workspace/tsc/shared.d.ts"
    ));
    for invalid in [false, true] {
        let source = if invalid {
            original.replace(
                "type AttrsExact = import('vue').Attrs & { class: string };",
                "type AttrsExact = import('vue').Attrs & { class: number };",
            )
        } else {
            original.into()
        };
        let root = super::super::real_vue::create_project_case(
            "authored-public-attrs-5106",
            &[
                ("src/compat/main.vue", &source),
                ("src/shared.d.ts", shared),
            ],
        );
        let diagnostics = snapshot_project_diagnostics(&root).expect("upstream attrs exactness");
        let actual: Vec<_> = diagnostics
            .iter()
            .map(|(file, code, _)| (file.as_str(), *code))
            .collect();
        let expected = if invalid {
            vec![
                ("src/compat/main.vue", Some(2345)),
                ("src/compat/main.vue", Some(2345)),
            ]
        } else {
            Vec::new()
        };
        assert_eq!(actual, expected, "invalid={invalid}: {diagnostics:#?}");
        std::fs::remove_dir_all(&root).unwrap();
    }
}

#[test]
fn foreign_style_correction_preserves_required_narrow_class() {
    assert!(
        std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none()
            || std::env::var_os("VIZE_TEST_DISABLE_TSGO").is_none(),
        "required native control cannot be disabled"
    );
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case_without_node_modules(
        "foreign-style-narrow-class",
        &[
            (
                "src/Valid.vue",
                r#"<script setup lang="ts">
import { useAttrs } from 'vue'
const attrs = useAttrs()
const required: { class: 'fixed' } = attrs
const style: string | undefined = attrs.style
const absent: typeof attrs = { class: 'fixed' }
</script><template><div v-bind="$attrs">{{ required }}{{ style }}{{ absent }}</div></template>"#,
            ),
            (
                "src/Invalid.vue",
                r#"<script setup lang="ts">
import { useAttrs } from 'vue'
const attrs = useAttrs()
const klass: 'other' = attrs.class
</script><template><div>{{ klass }}</div></template>"#,
            ),
            (
                "src/Readonly.vue",
                r#"<script setup lang="ts">
import { useAttrs } from 'vue'
const attrs = useAttrs()
attrs.class = 'fixed'
</script><template><div /></template>"#,
            ),
        ],
    );
    let modules = root.join("node_modules");
    write_test_vue_stub(&modules).unwrap();
    let types = VUE_RUNTIME_DOM_STUB_TYPES
        .replace("$attrs: { [key: string]: unknown };", "$attrs: { [key: string]: unknown; readonly class: 'fixed'; style?: { foreignStyle: true } };")
        .replace("export type NativeElements = Record<string, Record<string, unknown>>;", "export interface NativeElements { div: { class?: string; style?: string }; }");
    std::fs::write(
        modules.join("@vue/runtime-dom/index.d.ts"),
        format!(
            "{types}\nexport declare function useAttrs(): ComponentPublicInstance['$attrs'];\n"
        ),
    )
    .unwrap();
    let diagnostics = snapshot_project_diagnostics(&root).expect("mixed native and authored attrs");
    let actual: Vec<_> = diagnostics
        .iter()
        .map(|(file, code, _)| (file.as_str(), *code))
        .collect();
    assert_eq!(
        actual,
        vec![
            ("src/Invalid.vue", Some(2322)),
            ("src/Readonly.vue", Some(2540))
        ],
        "{diagnostics:#?}"
    );
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn default_accessor_keeps_its_actual_return_instead_of_public_instance_extras() {
    assert!(
        std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none()
            || std::env::var_os("VIZE_TEST_DISABLE_TSGO").is_none(),
        "required native control cannot be disabled"
    );
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case_without_node_modules(
        "actual-accessor-return",
        &[
            (
                "src/Valid.vue",
                r#"<script setup lang="ts">
import { useAttrs } from 'vue'
const attrs = useAttrs()
const token: 1 = attrs.token
const original: typeof attrs = { token: 1, style: 123 }
</script><template><div>{{ token }}{{ original }}</div></template>"#,
            ),
            (
                "src/Invalid.vue",
                r#"<script setup lang="ts">
import { useAttrs } from 'vue'
const attrs = useAttrs()
const owner: boolean | undefined = attrs.owner
const style: string | undefined = attrs.style
</script><template><div>{{ owner }}{{ style }}</div></template>"#,
            ),
        ],
    );
    let modules = root.join("node_modules");
    write_test_vue_stub(&modules).unwrap();
    let types = VUE_RUNTIME_DOM_STUB_TYPES
        .replace(
            "$attrs: { [key: string]: unknown };",
            "$attrs: { [key: string]: unknown; owner?: boolean; style?: { foreignStyle: true } };",
        )
        .replace(
            "export type NativeElements = Record<string, Record<string, unknown>>;",
            "export interface NativeElements { div: { class?: string; style?: string }; }",
        );
    std::fs::write(modules.join("@vue/runtime-dom/index.d.ts"), format!("{types}\nexport declare function useAttrs(): {{ [key: string]: unknown; token: 1; style?: unknown }};\n")).unwrap();
    let diagnostics = snapshot_project_diagnostics(&root).expect("actual accessor contract");
    let actual: Vec<_> = diagnostics
        .iter()
        .map(|(file, code, _)| (file.as_str(), *code))
        .collect();
    assert_eq!(
        actual,
        vec![
            ("src/Invalid.vue", Some(2322)),
            ("src/Invalid.vue", Some(2322))
        ],
        "{diagnostics:#?}"
    );
    std::fs::remove_dir_all(&root).unwrap();
}
