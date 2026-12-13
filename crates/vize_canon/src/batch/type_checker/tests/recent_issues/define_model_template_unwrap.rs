//! Misskey's `MkForm.vue` indexes a required `defineModel<Record<string, any>>`
//! from a template `v-for` key. Vue's actual ModelRef must use the same template
//! unwrap as other refs, without a Vize-specific model helper.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

#[test]
fn define_model_record_indexes_with_template_v_for_keys() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project_root = create_project_case(
        "define-model-template-record-index",
        &[
            (
                "src/Field.vue",
                r#"<script setup lang="ts">
defineProps<{ modelValue: unknown }>()
defineEmits<{ "update:modelValue": [value: unknown] }>()
</script>
<template><input /></template>
"#,
            ),
            (
                "src/App.vue",
                r#"<script setup lang="ts">
import Field from './Field.vue'

type FormEntry = {
  hidden?: (values: Record<string, any>) => boolean
  type: 'text' | 'file'
}

defineProps<{ form: Record<string, FormEntry> }>()

const values = defineModel<Record<string, any>>({ required: true })
</script>

<template>
  <template v-for="v, k in form" :key="k">
    <Field v-if="!v.hidden?.(values) && v.type === 'text'" v-model="values[k]" />
    <button v-else @click="values[k] = 'file'">set</button>
  </template>
</template>
"#,
            ),
        ],
    );

    let snapshot = snapshot_project_diagnostics(&project_root);
    let _ = std::fs::remove_dir_all(&project_root);

    assert_eq!(snapshot, Some(Vec::new()));
}

#[test]
fn computed_model_uses_the_setter_input() {
    if super::super::resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::real_vue::create_project_case(
        "computed-model-uses-the-setter-input",
        &[
            (
                "src/App.vue",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/contributor-template-contracts-14763/computed-model-uses-the-setter-input/src/App.vue.txt"
                )),
            ),
            (
                "src/Tabs.vue",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/contributor-template-contracts-14763/computed-model-uses-the-setter-input/src/Tabs.vue.txt"
                )),
            ),
        ],
    );
    let result = super::super::snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(&project);
    let diagnostics = result.expect("native diagnostics");
    assert_eq!(
        diagnostics,
        vec![(
            "src/App.vue".into(),
            Some(2322),
            "9:18:error Type 'string | number | undefined' is not assignable to type 'string'.\n  Type 'undefined' is not assignable to type 'string'.".into(),
        )]
    );
}
