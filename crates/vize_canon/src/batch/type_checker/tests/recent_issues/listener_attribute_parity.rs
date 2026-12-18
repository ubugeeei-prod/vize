//! Adding a component listener must not change how its other attributes are
//! checked (#9852).

use super::super::{create_project_case, resolve_test_tsgo_binary, snapshot_project_diagnostics};

#[test]
fn listener_keeps_class_style_and_spread_attribute_parity() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project_root = create_project_case(
        "listener-attribute-parity",
        &[
            (
                "src/MyButton.vue",
                r#"<script setup lang="ts">
defineEmits<{ click: [event: MouseEvent] }>();
</script>
<template><button @click="$emit('click', $event)"><slot /></button></template>
"#,
            ),
            (
                "src/App.vue",
                r#"<script setup lang="ts">
import { ref } from "vue";
import MyButton from "./MyButton.vue";
const active = ref(false);
const count = ref(0);
</script>
<template>
  <MyButton class="base" :class="{ active }" @click="count++">class</MyButton>
  <MyButton style="color: red" :style="{ fontWeight: 'bold' }" @click="count++">style</MyButton>
</template>
"#,
            ),
            (
                "src/Card.vue",
                r#"<script setup lang="ts">
defineProps<{ title?: string; body?: string }>();
defineEmits<{ "update:title": [value: string] }>();
</script>
<template><div>{{ title }} {{ body }}</div></template>
"#,
            ),
            (
                "src/Spread.vue",
                r#"<script setup lang="ts">
import { ref } from "vue";
import Card from "./Card.vue";
const item = ref({ id: 1, title: "t", body: "b" });
</script>
<template>
  <Card v-bind="item" />
  <Card v-bind="item" @update:title="item.title = $event" />
</template>
"#,
            ),
        ],
    );
    let snapshot = snapshot_project_diagnostics(&project_root);
    let _ = std::fs::remove_dir_all(&project_root);
    let Some(snapshot) = snapshot else {
        return;
    };

    assert!(
        snapshot.is_empty(),
        "listeners must not add diagnostics to accepted attributes: {snapshot:#?}"
    );
}

#[test]
fn bound_class_overrides_static_class_without_array_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = create_project_case(
        "component-class-precedence-14922",
        &[
            (
                "src/App.vue",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/component-class-precedence-14922/App.vue.txt"
                )),
            ),
            (
                "src/AppLogo.vue",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/component-class-precedence-14922/AppLogo.vue.txt"
                )),
            ),
            (
                "src/Generic.vue",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/component-class-precedence-14922/Generic.vue.txt"
                )),
            ),
            (
                "src/Probe.vue",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/component-class-precedence-14922/Probe.vue.txt"
                )),
            ),
        ],
    );
    let snapshot = snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(&project);
    let Some(snapshot) = snapshot else { return };
    let actual: Vec<_> = snapshot
        .iter()
        .map(|(file, code, text)| (file.as_str(), *code, text.as_str()))
        .collect();
    assert_eq!(
        actual,
        [
            (
                "src/App.vue",
                Some(2322),
                "10:26:error Type '{ active: boolean; }' is not assignable to type 'string'."
            ),
            (
                "src/App.vue",
                Some(2322),
                "13:13:error Type 'number' is not assignable to type 'string'."
            ),
            (
                "src/App.vue",
                Some(2322),
                "9:26:error Type 'number' is not assignable to type 'string'."
            ),
            (
                "src/App.vue",
                Some(2339),
                "12:33:error Property 'missing' does not exist on the component instance."
            ),
            // Only the whole-props call infers T from choice. Both forms
            // must reject a class outside the inferred literal.
            (
                "src/Probe.vue",
                Some(2322),
                "6:27:error Type '\"bad\"' is not assignable to type '\"red\"'."
            ),
            (
                "src/Probe.vue",
                Some(2322),
                "7:40:error Type '\"bad\"' is not assignable to type '\"red\"'."
            ),
            (
                "src/Probe.vue",
                Some(2322),
                "8:40:error Type 'number' is not assignable to type '\"red\"'."
            ),
        ]
    );
}
