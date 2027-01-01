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
            "9:18:error Type 'string | number | undefined' is not assignable to type 'string'.\nType 'undefined' is not assignable to type 'string'.".into(),
        )]
    );
}

#[test]
fn guarded_ref_models_keep_their_write_type_and_temporaries_do_not_capture_targets() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = create_project_case(
        "guarded-ref-model-write-and-temporary-collisions",
        &[
            (
                "src/Nullable.vue",
                r#"<script setup lang="ts">
defineProps<{ modelValue: string | undefined }>()
defineEmits<{ 'update:modelValue': [value: string | undefined] }>()
</script>
<template><input /></template>
"#,
            ),
            (
                "src/Child.vue",
                r#"<script setup lang="ts">
defineProps<{ modelValue: string }>()
defineEmits<{ 'update:modelValue': [value: string] }>()
</script>
<template><input /></template>
"#,
            ),
            (
                "src/App.vue",
                r#"<script setup lang="ts">
import { ref } from 'vue'
import Nullable from './Nullable.vue'
import Child from './Child.vue'
const value = ref<string | undefined>()
let __vize_model_value = 'a'
let __Child_2_model_modelValue_value = 'b'
</script>
<template>
  <Nullable v-if="value" v-model="value">{{ value.toUpperCase() }}</Nullable>
  <Child v-model="__vize_model_value" />
  <Child v-model="__Child_2_model_modelValue_value" />
</template>
"#,
            ),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(project);
    assert_eq!(diagnostics.expect("native diagnostics"), Vec::new());
}

/// A computed getter is not a valid model writeback, even if its read type
/// exactly matches the child. The separately writable computed and plain ref
/// must continue to accept the same payload.
#[test]
fn readonly_computed_model_preserves_write_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let authored = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-computed-model/App.vue.txt"
    ));
    let child = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-computed-model/Child.vue.txt"
    ));

    let config = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-computed-model/tsconfig.json.txt"
    ));

    for vapor in [false, true] {
        let app = if vapor {
            authored.replace("<script setup ", "<script setup vapor ")
        } else {
            authored.into()
        };
        let child = if vapor {
            child.replace("<script setup ", "<script setup vapor ")
        } else {
            child.into()
        };
        let repaired = app
            .replace(
                "computed(() => state.value)",
                "computed({ get: () => state.value, set: (v: string) => state.value = v })",
            )
            .replace("{ value: 'valid' } as const", "{ value: 'valid' }");
        let project = create_project_case(
            "readonly-computed-model-writeback",
            &[
                ("tsconfig.json", config),
                ("src/App.vue", &repaired),
                ("src/Child.vue", &child),
            ],
        );
        assert_eq!(snapshot_project_diagnostics(&project), Some(Vec::new()));
        std::fs::write(project.join("src/App.vue"), app.as_str()).unwrap();
        let expected = ["11:19", "12:22", "13:27", "14:19", "18:23"]
            .into_iter()
            .map(|position| {
                (
                    vize_shared_lib::String::from("src/App.vue"),
                    Some(2540),
                    vize_shared_lib::cstr!("{position}:error Cannot assign to 'value' because it is a read-only property."),
                )
            })
            .collect();
        assert_eq!(
            snapshot_project_diagnostics(&project),
            Some(expected),
            "vapor={vapor}"
        );
        std::fs::write(project.join("src/App.vue"), repaired.as_str()).unwrap();
        assert_eq!(snapshot_project_diagnostics(&project), Some(Vec::new()));
        let _ = std::fs::remove_dir_all(project);
    }
}

#[test]
fn readonly_ref_model_preserves_read_and_write_types() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let fixture = |name| {
        std::fs::read_to_string(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../tests/_fixtures/differential/typechecker/readonly-ref-model")
                .join(name),
        )
        .unwrap()
    };
    let source = fixture("App.vue.txt");
    let child = fixture("Child.vue.txt");
    let object_child = fixture("ObjectChild.vue.txt");
    let config = fixture("tsconfig.json.txt");
    for vapor in [false, true] {
        let dialect = |source: &str| {
            if vapor {
                source.replace("<script setup ", "<script setup vapor ")
            } else {
                source.to_owned()
            }
        };
        let app = dialect(&source);
        let repaired = app
            .replace("readonly(ref('valid'))", "ref('valid')")
            .replace("freeze(ref('valid'))", "ref('valid')")
            .replace("readonly(ref({ text: 'valid' }))", "ref({ text: 'valid' })")
            .replace("{ value: 'valid' } as const", "{ value: 'valid' }")
            .replace(
                "const obj = readonly({ text: 'valid' })",
                "let obj = { text: 'valid' }",
            );
        let root = create_project_case(
            "readonly-ref-model-writeback",
            &[
                ("tsconfig.json", &config),
                ("src/App.vue", &repaired),
                ("src/Child.vue", &dialect(&child)),
                ("src/ObjectChild.vue", &dialect(&object_child)),
            ],
        );
        assert_eq!(snapshot_project_diagnostics(&root), Some(Vec::new()));
        std::fs::write(root.join("src/App.vue"), &app).unwrap();
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        let expected = [
            ("16:25", "value"),
            ("17:28", "value"),
            ("21:25", "value"),
            ("22:32", "value"),
            ("26:23", "text"),
            ("27:27", "text"),
        ].map(|(position, member)| {
            (
                vize_shared_lib::String::from("src/App.vue"),
                Some(2540),
                vize_shared_lib::cstr!(
                    "{position}:error Cannot assign to '{member}' because it is a read-only property."
                ),
            )
        });
        assert_eq!(diagnostics, expected, "vapor={vapor}");
        std::fs::write(root.join("src/App.vue"), &repaired).unwrap();
        assert_eq!(snapshot_project_diagnostics(&root), Some(Vec::new()));
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn readonly_mixed_write_retains_original_binding() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-ref-mixed-write/App.vue.txt"
    ));
    let child = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-ref-mixed-write/Child.vue.txt"
    ));
    let config = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-ref-mixed-write/tsconfig.json.txt"
    ));
    let mut expected = ["11:6", "12:25", "13:48", "15:32"]
        .map(|position| {
            (
                vize_shared_lib::String::from("src/App.vue"),
                Some(2588),
                vize_shared_lib::cstr!(
                    "{position}:error Cannot assign to 'ro' because it is a constant."
                ),
            )
        })
        .to_vec();
    expected.push((
        "src/App.vue".into(),
        Some(2588),
        "14:19:error Cannot assign to 'plain' because it is a constant.".into(),
    ));
    expected.sort();
    for vapor in [false, true] {
        let dialect = |source: &str| {
            if vapor {
                source.replace("<script setup ", "<script setup vapor ")
            } else {
                source.to_owned()
            }
        };
        let app = dialect(app);
        let project = create_project_case(
            "readonly-mixed-write",
            &[
                ("tsconfig.json", config),
                ("src/App.vue", &app),
                ("src/Child.vue", &dialect(child)),
            ],
        );
        assert_eq!(
            snapshot_project_diagnostics(&project).unwrap(),
            expected,
            "vapor={vapor}"
        );
        // The const write remains an error. Its assigned value still determines
        // which members are valid for subsequent direct reads in this handler.
        let wrong_member = app.replace("plain.b.toFixed()", "plain.a.toFixed()");
        std::fs::write(project.join("src/App.vue"), wrong_member).unwrap();
        let mut invalid = expected.clone();
        invalid.push((
            "src/App.vue".into(),
            Some(2339),
            r#"14:54:error Property 'a' does not exist on type '{ readonly kind: "b"; readonly b: number; }'."#.into(),
        ));
        invalid.sort();
        assert_eq!(
            snapshot_project_diagnostics(&project).unwrap(),
            invalid,
            "vapor={vapor}"
        );
        let missing = app.replace(
            "{ kind: 'b', b: 1 }; plain.b.toFixed()",
            "{ kind: 'b' }; plain.kind.toUpperCase()",
        );
        std::fs::write(project.join("src/App.vue"), missing).unwrap();
        let mut incomplete = expected.clone();
        incomplete.push((
            "src/App.vue".into(),
            Some(2322),
            r#"14:19:error Type '{ kind: "b"; }' is not assignable to type '{ readonly kind: "a"; readonly a: number; } | { readonly kind: "b"; readonly b: number; }'.
Property 'b' is missing in type '{ kind: "b"; }' but required in type '{ readonly kind: "b"; readonly b: number; }'."#.into(),
        ));
        incomplete.sort();
        assert_eq!(
            snapshot_project_diagnostics(&project).unwrap(),
            incomplete,
            "vapor={vapor}"
        );
        std::fs::remove_dir_all(project).unwrap();
    }
}

#[test]
fn readonly_conservative_projection_preserves_original_writes_and_callback_narrowing() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-ref-conservative-writes/App.vue.txt"
    ));
    let child = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-ref-conservative-writes/Child.vue.txt"
    ));
    let config = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-ref-conservative-writes/tsconfig.json.txt"
    ));
    let mut expected = [
        (9, 29, "__vize_write_probe"),
        (10, 19, "ro"),
        (11, 20, "ro"),
    ]
    .map(|(line, column, name)| {
        (
            vize_shared_lib::String::from("src/App.vue"),
            Some(2588),
            vize_shared_lib::cstr!(
                "{line}:{column}:error Cannot assign to '{name}' because it is a constant."
            ),
        )
    })
    .to_vec();
    expected.extend([10,11].map(|line| (
        vize_shared_lib::String::from("src/App.vue"),
        Some(2322),
        vize_shared_lib::cstr!("{line}:10:error Type 'Readonly<Ref<number, number>>' is not assignable to type 'number'."),
    )));
    expected.sort();
    for vapor in [false, true] {
        let dialect = |source: &str| {
            if vapor {
                source.replace("<script setup ", "<script setup vapor ")
            } else {
                source.to_owned()
            }
        };
        let project = create_project_case(
            "readonly-conservative-writes",
            &[
                ("tsconfig.json", config),
                ("src/App.vue", &dialect(app)),
                ("src/Child.vue", &dialect(child)),
            ],
        );
        assert_eq!(
            snapshot_project_diagnostics(&project).unwrap(),
            expected,
            "vapor={vapor}"
        );
        std::fs::remove_dir_all(project).unwrap();
    }
}

#[test]
fn readonly_mutable_wrappers_keep_lexical_flow() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-ref-mutable-flow/App.vue.txt"
    ));
    let child = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-ref-mutable-flow/Child.vue.txt"
    ));
    let config = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-ref-mutable-flow/tsconfig.json.txt"
    ));
    for vapor in [false, true] {
        let dialect = |source: &str| {
            if vapor {
                source.replace("<script setup ", "<script setup vapor ")
            } else {
                source.to_owned()
            }
        };
        let authored = dialect(app);
        let repaired = authored.replace("shallowReadonly(ref(1))", "ref(1)");
        let project = create_project_case(
            "readonly-mutable-flow",
            &[
                ("tsconfig.json", config),
                ("src/App.vue", &repaired),
                ("src/Child.vue", &dialect(child)),
            ],
        );
        assert_eq!(
            snapshot_project_diagnostics(&project),
            Some(Vec::new()),
            "vapor={vapor}"
        );
        std::fs::write(project.join("src/App.vue"), &authored).unwrap();
        assert_eq!(
            snapshot_project_diagnostics(&project).unwrap(),
            [(
                "src/App.vue".into(),
                Some(2540),
                "22:19:error Cannot assign to 'value' because it is a read-only property.".into()
            )],
            "vapor={vapor}"
        );
        std::fs::write(project.join("src/App.vue"), &repaired).unwrap();
        assert_eq!(
            snapshot_project_diagnostics(&project),
            Some(Vec::new()),
            "vapor={vapor}"
        );
        std::fs::remove_dir_all(project).unwrap();
    }
}
