//! Tests for inline script compilation.

#[cfg(test)]
#[expect(clippy::module_inception, reason = "scopes test imports")]
mod tests {
    use super::super::compiler::compile_script_setup_inline;
    use crate::compile_script::TemplateParts;
    use vize_carton::String;

    /// Helper to compile a minimal script setup and return the output code
    fn compile_setup(script_content: &str) -> String {
        let empty_template = TemplateParts {
            imports: "",
            hoisted: "",
            render_fn: "",
            render_fn_name: "",
            preamble: "",
            render_body: "null",
            ..Default::default()
        };
        let result = compile_script_setup_inline(
            script_content,
            "TestComponent",
            false, // is_ts = false (JS output, strip TS)
            true,  // source_is_ts = true
            false, // is_vapor = false
            empty_template,
            None,
            &[], // no css_vars
            "",  // no scope_id
            None,
        )
        .expect("compilation should succeed");
        result.code
    }

    /// Helper to compile with is_ts=true (TypeScript output)
    fn compile_setup_ts(script_content: &str) -> String {
        let empty_template = TemplateParts {
            imports: "",
            hoisted: "",
            render_fn: "",
            render_fn_name: "",
            preamble: "",
            render_body: "null",
            ..Default::default()
        };
        let result = compile_script_setup_inline(
            script_content,
            "TestComponent",
            true,  // is_ts = true (TS output)
            true,  // source_is_ts = true
            false, // is_vapor = false
            empty_template,
            None,
            &[], // no css_vars
            "",  // no scope_id
            None,
        )
        .expect("compilation should succeed");
        result.code
    }

    #[test]
    fn test_declare_global_not_in_setup_body_ts() {
        let content = r#"
import { ref } from 'vue'

const handleClick = () => {
  console.log('click')
}

declare global {
  interface Window {
    EyeDropper: any
  }
}

const x = ref(0)
"#;
        let output = compile_setup_ts(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_export_type_reexport_stripped() {
        let content = r#"
import { ref } from 'vue'
import type { FilterType } from './types'

export type { FilterType }

const x = ref(0)
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_type_as_variable_at_line_start() {
        let content = r#"
import { ref } from 'vue'

const type = ref('material-symbols')
const identifier =
  type === 'material-symbols' ? 'name' : 'ligature'
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_destructure_with_multiline_function_call() {
        let content = r#"
import { ref, toRef } from 'vue'
import { useSomething } from './useSomething'

const fileInputRef = ref()

const {
  handleSelect,
  handleChange,
} = useSomething(
  fileInputRef,
  {
    onError: (e) => console.log(e),
    onSuccess: () => console.log('ok'),
  },
  toRef(() => 'test'),
)

const other = ref(1)
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_side_effect_import_without_semicolons() {
        let content = r#"
import { watch } from 'vue'
import '@/css/oldReset.scss'

const { dialogRef } = provideDialog()

watch(
  dialogRef,
  (val) => {
    console.log(val)
  },
  { immediate: true },
)
"#;
        let output = compile_setup_ts(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_use_head_import_survives_use_seo_meta_transform_window() {
        let content = r#"
import {
  useHead,
  useSeoMeta,
} from '#imports'

useSeoMeta({ title: 'Docs' })
"#;
        let output = compile_setup(content);

        assert!(
            output.contains("useHead"),
            "Nuxt transforms useSeoMeta to useHead after TS lowering, so the explicit import must survive:\n{}",
            output
        );
        assert!(output.contains("useSeoMeta"));
    }

    #[test]
    fn test_multiline_standalone_await_preserves_object_literal() {
        let content = r#"
const client = useClient()

await client.reports.create({
  accountId: 'acc',
  message: 'hello',
})
"#;
        let output = compile_setup_ts(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_multiline_await_assignment_preserves_initializer() {
        let content = r#"
const response = await fetch('/api/report', {
  method: 'POST',
  body: JSON.stringify({ ok: true }),
})
"#;
        let output = compile_setup_ts(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_export_type_with_arrow_function_member() {
        let content = r#"
import { computed } from 'vue'
import { useRoute } from 'vue-router'

export type MenuSelectorOption = {
  label: string
  onClick: () => void
}

const route = useRoute()
const heading = computed(() => route.name)
"#;
        let output = compile_setup_ts(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_define_props_with_trailing_semicolon() {
        // Semicolons at end of defineProps() should not prevent macro detection
        let content = r#"
import { ref } from 'vue'

interface Props {
    msg: string
}

const { msg } = defineProps<Props>();
const count = ref(0)
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_multiline_define_props_with_trailing_semicolon() {
        // Multi-line defineProps with trailing semicolon on closing line
        let content = r#"
import { ref } from 'vue'

const { label, disabled } = defineProps<{
    label: string
    disabled?: boolean
}>();
const x = ref(1)
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_with_defaults_trailing_semicolon() {
        // withDefaults with trailing semicolon
        let content = r#"
import { ref } from 'vue'

interface Props {
    msg: string
    count?: number
}

const { msg, count } = withDefaults(defineProps<Props>(), {
    count: 0,
});
const x = ref(1)
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }

    /// Helper to compile with no template (empty render_body)
    fn compile_setup_no_template(script_content: &str) -> String {
        let empty_template = TemplateParts {
            imports: "",
            hoisted: "",
            render_fn: "",
            render_fn_name: "",
            preamble: "",
            render_body: "",
            ..Default::default()
        };
        let result = compile_script_setup_inline(
            script_content,
            "TestComponent",
            false,
            true,
            false,
            empty_template,
            None,
            &[], // no css_vars
            "",  // no scope_id
            None,
        )
        .expect("compilation should succeed");
        result.code
    }

    #[test]
    fn test_no_template_returns_setup_bindings() {
        // When there's no template, setup bindings should be returned as an object
        let content = r#"
import { ref, computed } from 'vue'

const count = ref(0)
const doubled = computed(() => count.value * 2)
"#;
        let output = compile_setup_no_template(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_define_emits_named_type_merges_with_define_model() {
        let content = r#"
type Emits = {
  (e: 'change', id: number): void
  (e: 'submit'): void
}
const emit = defineEmits<Emits>()
const model = defineModel<string>()
"#;

        let output = compile_setup(content);

        assert!(
            output.contains(
                r#"emits: /*@__PURE__*/_mergeModels(["change", "submit"], ["update:modelValue"])"#
            ),
            "named defineEmits type should merge with model emits:\n{output}"
        );
    }

    #[test]
    fn test_no_template_returns_imported_bindings() {
        // Imported bindings should also be returned for runtime template compilation
        let content = r#"
import { onMounted } from 'vue'

onMounted(() => {
    console.log('mounted')
})
"#;
        let output = compile_setup_no_template(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_export_type_generates_props_declaration() {
        let content = r#"
export type MenuItemProps = {
    id: string
    label: string
    routeName: string
    disabled?: boolean
}
const { label, disabled, routeName } = defineProps<MenuItemProps>()
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_imported_type_destructure_generates_runtime_props_fallback() {
        let content = r#"
import { computed } from 'vue'
import type { TimetableCell } from '~~/i18n/timetable'

const { type, title, speakers } = defineProps<TimetableCell>()
const isEvent = computed(() => type === 'event')
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_define_props_destructure_value_on_next_line() {
        // Pattern: const { ... } =\n  defineProps<...>()
        // The destructure pattern is complete on line 1, but defineProps is on line 2.
        let content = r#"
import { computed } from 'vue'

interface TimetableCell {
    type: string
    title: string
    startTime: string
}

const { type, title, startTime } =
  defineProps<TimetableCell>();
const accentColor = computed(() => type === 'event' ? 'primary' : 'secondary')
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_define_props_destructure_value_on_next_line_with_semicolon() {
        // Same pattern with trailing semicolon
        let content = r#"
import { ref } from 'vue'

interface Props {
    msg: string
    count: number
}

const { msg, count } =
  defineProps<Props>();
const doubled = ref(count * 2)
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_define_props_assignment_value_on_next_line() {
        let content = r#"
import { computed } from 'vue'

interface Props {
    msg: string
    count: number
}

const props =
  defineProps<Props>();
const doubled = computed(() => props.count * 2)
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_define_slots_assignment_value_on_next_line() {
        let content = r#"
const slots =
  defineSlots<{
    default?: () => string
  }>();

const hasDefault = !!slots.default
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_multiline_conditional_type_ts() {
        // Multi-line conditional type with ? and : continuation markers
        let content = r#"
import { computed } from 'vue'

type KeyOfUnion<T> = T extends T ? keyof T : never;
type DistributiveOmit<T, K extends KeyOfUnion<T>> = T extends T
	? Omit<T, K>
	: never;

const x = computed(() => 1)
"#;
        let output = compile_setup_ts(content);
        insta::assert_snapshot!(output.as_str());
    }

    #[test]
    fn test_define_props_type_only_required_and_undefined_union() {
        // Regression for #967: type-only `defineProps` must emit
        // `required: true` for required props (no `?`) — including unions
        // with `undefined` — and `required: false` only when the `?`
        // modifier is present. Method-signature props must surface as
        // `Function`-typed props instead of being silently dropped.
        let content = r#"
defineProps<{
  a: string
  b?: number
  c: string | undefined
  onChange(e: Event): void
}>()
"#;
        let output = compile_setup(content);
        let normalized: String = output
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .into();
        assert!(
            normalized.contains("a: { type: String, required: true }"),
            "expected `a` to be required, got:\n{output}"
        );
        assert!(
            normalized.contains("b: { type: Number, required: false }"),
            "expected `b` to be optional, got:\n{output}"
        );
        assert!(
            normalized.contains("c: { type: String, required: true }"),
            "expected `c` (union with undefined, no ?) to stay required, got:\n{output}"
        );
        assert!(
            normalized.contains("onChange: { type: Function, required: true }"),
            "expected `onChange` method-signature prop to surface, got:\n{output}"
        );
    }

    #[test]
    fn test_define_props_type_only_mapped_type_literal_union() {
        let content = r#"
type Keys = 'a' | 'b'

defineProps<{ [K in Keys]: number } & { [K in Keys as `prop-${K}`]?: boolean }>()
"#;
        let output = compile_setup(content);
        let normalized: String = output
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .into();
        assert!(
            normalized.contains("a: { type: Number, required: true }"),
            "expected mapped key `a` to become a runtime prop, got:\n{output}"
        );
        assert!(
            normalized.contains("b: { type: Number, required: true }"),
            "expected mapped key `b` to become a runtime prop, got:\n{output}"
        );
        assert!(
            normalized.contains("\"prop-a\": { type: Boolean, required: false }"),
            "expected template-literal remapped key `prop-a` to be quoted and emitted, got:\n{output}"
        );
        assert!(
            normalized.contains("\"prop-b\": { type: Boolean, required: false }"),
            "expected template-literal remapped key `prop-b` to be quoted and emitted, got:\n{output}"
        );
    }

    #[test]
    fn test_define_props_type_only_builtin_utility_types() {
        // Regression for #1176: built-in TS utility types over a referenced
        // interface/alias must resolve to a runtime props declaration instead
        // of silently emitting nothing.
        let cases: &[(&str, &[&str])] = &[
            (
                "interface Props { a: string; b: number }\ndefineProps<Partial<Props>>()",
                &[
                    "a: { type: String, required: false }",
                    "b: { type: Number, required: false }",
                ],
            ),
            (
                "interface Props { a?: string; b?: number }\ndefineProps<Required<Props>>()",
                &[
                    "a: { type: String, required: true }",
                    "b: { type: Number, required: true }",
                ],
            ),
            (
                "interface Props { a: string; b: number }\ndefineProps<Readonly<Props>>()",
                &[
                    "a: { type: String, required: true }",
                    "b: { type: Number, required: true }",
                ],
            ),
            (
                "interface Props { a: string; b: number }\ndefineProps<Pick<Props, 'a'>>()",
                &["a: { type: String, required: true }"],
            ),
            (
                "interface Props { a: string; b: number }\ndefineProps<Omit<Props, 'a'>>()",
                &["b: { type: Number, required: true }"],
            ),
            (
                "defineProps<Record<'a' | 'b', string>>()",
                &[
                    "a: { type: String, required: true }",
                    "b: { type: String, required: true }",
                ],
            ),
        ];

        for (content, expected) in cases {
            let output = compile_setup(content);
            let normalized: String = output
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                .into();
            assert!(
                normalized.contains("props:"),
                "expected a props declaration for `{content}`, got:\n{output}"
            );
            for needle in *expected {
                assert!(
                    normalized.contains(needle),
                    "expected `{needle}` for `{content}`, got:\n{output}"
                );
            }
        }

        // `Pick`/`Omit` must drop the filtered-out keys entirely.
        let pick = compile_setup(
            "interface Props { a: string; b: number }\ndefineProps<Pick<Props, 'a'>>()",
        );
        assert!(
            !pick.contains("b:"),
            "expected `b` to be dropped by Pick, got:\n{pick}"
        );
    }

    #[test]
    fn test_define_props_type_only_conditional_indexed_and_template_key_types() {
        let content = r#"
defineProps<{
  value: 'x' extends string ? string : number
  indexed: Record<string, number>['a']
  "templateKey"?: boolean
}>()
"#;
        let output = compile_setup(content);
        let normalized: String = output
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .into();
        assert!(
            normalized.contains("value: { type: [String, Number], required: true }"),
            "expected conditional prop type to stay attached to `value`, got:\n{output}"
        );
        assert!(
            normalized.contains("indexed: { type: null, required: true }"),
            "expected indexed-access prop to be preserved instead of split away, got:\n{output}"
        );
        assert!(
            normalized.contains("templateKey: { type: Boolean, required: false }"),
            "expected template-literal key prop to be preserved, got:\n{output}"
        );
    }

    #[test]
    fn test_non_props_destructure_value_on_next_line() {
        // Ensure regular (non-defineProps) destructures with value on next line
        // still work correctly
        let content = r#"
import { ref, toRefs } from 'vue'

const state = ref({ x: 1, y: 2 })
const { x, y } =
  toRefs(state.value)
const sum = ref(x.value + y.value)
"#;
        let output = compile_setup(content);
        insta::assert_snapshot!(output.as_str());
    }
    #[test]
    fn capture_props_inline() -> Result<(), Box<dyn std::error::Error>> {
        let content = r#"
import { ref } from 'vue'

interface Props {
    msg: string
    count?: number
}

const { msg, count } = withDefaults(defineProps<Props>(), {
    count: 0,
});
const x = ref(1)
"#;
        let first = compile_setup(content);
        let repeat = compile_setup(content);
        assert_eq!(first, repeat);
        let output = std::path::PathBuf::from(std::env::var("PROPS_CAPTURE_DIR")?);
        std::fs::create_dir_all(&output)?;
        std::fs::write(output.join("inline.input.txt"), content)?;
        std::fs::write(output.join("inline.first.txt"), first.as_bytes())?;
        std::fs::write(output.join("inline.repeat.txt"), repeat.as_bytes())?;
        let original = include_str!(
            "snapshots/vize_atelier_sfc__compile_script__inline__tests__tests__with_defaults_trailing_semicolon.snap"
        );
        let (header, _) = original.split_once("\n---\n").unwrap();
        std::fs::write(output.join("inline.original.snap"), original)?;
        std::fs::write(
            output.join("inline.candidate.snap"),
            format!("{header}\n---\n{first}\n"),
        )?;
        Ok(())
    }
}
