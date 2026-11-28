//! An expectation owns every check of a closure component with listeners,
//! `v-model`, a spread, a callback prop or slots; of an owner under `v-if` or
//! a destructured loop alias; and, with `checkUnknownProps`, of a native
//! owner's attribute names.

use std::path::{Path, PathBuf};

use serde_json::json;
use vize_carton::String;

use super::{
    CompactString, TSGO_ENV, check_project, cstr, install_mapper_manifest, install_vue_package,
    output_text, workspace_root,
};

const COMPONENTS: [(&str, &str); 5] = [
    (
        "Frame",
        "<template><div><slot name=\"menu\" /></div></template>\n",
    ),
    (
        "Item",
        r#"<script setup lang="ts">
defineProps<{ name: string }>()
defineEmits<{ pick: [value: string] }>()
</script>
<template><p>{{ name }}</p></template>
"#,
    ),
    (
        "Field",
        r#"<script setup lang="ts">
const model = defineModel<string>()
defineProps<{ label?: string }>()
</script>
<template><input v-model="model" :title="label" /></template>
"#,
    ),
    (
        "Fmt",
        r#"<script setup lang="ts">
defineProps<{ format: (value: string) => string; label?: string }>()
</script>
<template><p>{{ format("a") }}</p></template>
"#,
    ),
    (
        "Box",
        r#"<script setup lang="ts">
defineProps<{ label?: string }>()
defineSlots<{ default(props: { value: string }): unknown }>()
</script>
<template><div><slot value="a" /></div></template>
"#,
    ),
];

const SCRIPT: &str = r#"<script setup lang="ts">
import { ref } from "vue"
import Frame from "./Frame.vue"
import Item from "./Item.vue"
import Field from "./Field.vue"
import Fmt from "./Fmt.vue"
import Box from "./Box.vue"
const items = ref([])
const typed = ref([{ id: 1 }])
const memo = "x"
const title = "y"
const flag = Math.random() > 0.5
const attrs = { label: "z" }
const onPick = (value: string) => console.log(value)
const onUpdate = (value: string) => console.log(value)
</script>
"#;

/// `(file, template)`: each owner's error is the only one the expectation
/// covers, so Vue reports nothing for the file unless a comment says so.
const CASES: [(&str, &str); 17] = [
    (
        "SlotListener",
        r#"  <Frame><template #menu>
    <!-- @vue-expect-error --><Item v-for="item in items" :key="item.key" name="a" @pick="onPick" />
    <p :title="title" />
  </template></Frame>"#,
    ),
    (
        "SlotListenerCallback",
        r#"  <Frame><template #menu>
    <!-- @vue-expect-error --><Item name="a" @pick="(v) => onUpdate(v.nope)" />
    <Item :name="title" />
  </template></Frame>"#,
    ),
    (
        "SlotVModel",
        r#"  <Frame><template #menu>
    <!-- @vue-expect-error --><Field v-for="item in items" :key="item.key" v-model="title" />
    <p :title="title" />
  </template></Frame>"#,
    ),
    (
        "SlotSpread",
        r#"  <Frame><template #menu>
    <!-- @vue-expect-error --><Item v-for="item in items" :key="item.key" v-bind="attrs" name="a" />
    <p :title="title" />
  </template></Frame>"#,
    ),
    (
        "SlotCallback",
        r#"  <Frame><template #menu>
    <!-- @vue-expect-error --><Fmt v-for="item in items" :key="item.key" :format="(v) => v" />
    <p :title="title" />
  </template></Frame>"#,
    ),
    (
        "SlotWithSlots",
        r#"  <Frame><template #menu>
    <!-- @vue-expect-error --><Box v-for="item in items" :key="item.key"><template #default="{ value }">{{ value }}</template></Box>
    <p :title="title" />
  </template></Frame>"#,
    ),
    (
        "NativeVIf",
        r#"  <div>
    <!-- @vue-expect-error --><input v-if="flag" :value="memo" @change="(event) => onUpdate(event?.target?.value)" />
    <p :title="title" />
  </div>"#,
    ),
    (
        "NativeInVIfBlock",
        r#"  <div v-if="flag">
    <!-- @vue-expect-error --><input :value="memo" @change="(event) => onUpdate(event?.target?.value)" />
    <p :title="title" />
  </div>"#,
    ),
    (
        "SlotVIfCondition",
        r#"  <Frame><template #menu>
    <!-- @vue-expect-error --><Item v-if="flag.nope" :name="title" />
    <Item :name="title" />
  </template></Frame>"#,
    ),
    (
        "NativeDestructured",
        r#"  <ul><li v-for="{ id } in typed" :key="id">
    <!-- @vue-expect-error --><input :value="id" @change="(event) => onUpdate(event?.target?.value)" />
    <p :title="title" />
  </li></ul>"#,
    ),
    (
        "SlotDestructured",
        r#"  <Frame><template #menu>
    <!-- @vue-expect-error --><Item v-for="{ id } in typed" :key="id.nope" name="a" />
    <p :title="title" />
  </template></Frame>"#,
    ),
    // A sibling's own error stays visible.
    (
        "SlotListenerSiblingError",
        r#"  <Frame><template #menu>
    <!-- @vue-expect-error --><Item v-for="item in items" :key="item.key" name="a" @pick="onPick" />
    <Item :name="memo.nope" />
  </template></Frame>"#,
    ),
    (
        "NativeVIfSiblingError",
        r#"  <div>
    <!-- @vue-expect-error --><input v-if="flag" :value="memo" @change="(event) => onUpdate(event?.target?.value)" />
    <p :title="memo.nope" />
  </div>"#,
    ),
    // Without an error, each expectation is reported unused exactly once.
    (
        "SlotListenerUnused",
        r#"  <Frame><template #menu>
    <!-- @vue-expect-error --><Item v-for="item in typed" :key="item.id" name="a" @pick="onPick" />
    <p :title="title" />
  </template></Frame>"#,
    ),
    (
        "SlotVModelUnused",
        r#"  <Frame><template #menu>
    <!-- @vue-expect-error --><Field v-for="item in typed" :key="item.id" v-model="title" />
    <p :title="title" />
  </template></Frame>"#,
    ),
    (
        "NativeVIfUnused",
        r#"  <div>
    <!-- @vue-expect-error --><input v-if="flag" :value="memo" @change="(event) => onUpdate(String(event))" />
    <p :title="title" />
  </div>"#,
    ),
    (
        "SlotDestructuredUnused",
        r#"  <Frame><template #menu>
    <!-- @vue-expect-error --><Item v-for="{ id } in typed" :key="id" name="a" />
    <p :title="title" />
  </template></Frame>"#,
    ),
];

/// With `checkUnknownProps`, a native owner's unknown attribute name.
const NAME_CASES: [(&str, &str); 6] = [
    (
        "NameAfterSibling",
        r#"  <div>
    <p :title="title" />
    <!-- @vue-expect-error --><input :nope="memo" :value="memo" />
  </div>"#,
    ),
    (
        "NameOnlyBinding",
        r#"  <div>
    <p :title="title" />
    <!-- @vue-expect-error --><input :nope="memo" />
  </div>"#,
    ),
    (
        "NameWithBindingError",
        r#"  <div>
    <p :title="title" />
    <!-- @vue-expect-error --><input nope="a" :value="memo.nope" />
  </div>"#,
    ),
    (
        "NameInLoop",
        r#"  <ul><li v-for="row in typed" :key="row.id">
    <p :title="title" />
    <!-- @vue-expect-error --><input :nope="memo" :value="row.id" />
  </li></ul>"#,
    ),
    // The sibling's errors stay visible.
    (
        "NameSiblingErrors",
        r#"  <div>
    <p :title="title" :bogus="memo" />
    <!-- @vue-expect-error --><input :nope="memo" :value="memo" />
    <p :title="memo.nope" />
  </div>"#,
    ),
    (
        "NameUnused",
        r#"  <div>
    <p :title="title" />
    <!-- @vue-expect-error --><input :value="memo" />
  </div>"#,
    ),
];

fn write_project(project: &Path, cases: &[(&str, &str)], vue_options: serde_json::Value) {
    install_mapper_manifest(project);
    install_vue_package(project);
    std::fs::create_dir(project.join("src")).unwrap();
    for (name, source) in COMPONENTS {
        std::fs::write(project.join(cstr!("src/{name}.vue").as_str()), source).unwrap();
    }
    for (name, template) in cases {
        std::fs::write(
            project.join(cstr!("src/{name}.vue").as_str()),
            cstr!("{SCRIPT}<template>\n{template}\n</template>\n").as_str(),
        )
        .unwrap();
    }
    std::fs::write(
        project.join("tsconfig.json"),
        serde_json::to_vec_pretty(&json!({
            "compilerOptions": {
                "strict": true, "noEmit": true, "skipLibCheck": true,
                "target": "ES2022", "module": "ESNext", "moduleResolution": "bundler",
                "types": [], "lib": ["ES2022", "DOM"]
            },
            "contentMappers": [{ "package": "vize", "extensions": [".vue"] }],
            "vueCompilerOptions": vue_options,
            "include": ["src"]
        }))
        .unwrap(),
    )
    .unwrap();
}

fn diagnostics(
    tsgo: &Path,
    cases: &[(&str, &str)],
    vue_options: serde_json::Value,
) -> Vec<CompactString> {
    let root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-expect-owner-shapes-")
        .tempdir_in(root)
        .unwrap();
    write_project(project.path(), cases, vue_options);
    let output = check_project(tsgo, project.path(), "tsconfig.json");
    let mut lines = std::str::from_utf8(&output.stdout)
        .unwrap()
        .lines()
        .map(|line| CompactString::from(line.trim()))
        .collect::<Vec<_>>();
    lines.sort_unstable();
    assert_eq!(
        output.status.code(),
        Some(if lines.is_empty() { 0 } else { 2 }),
        "{}",
        output_text(&output)
    );
    lines
}

#[test]
fn expect_owns_component_guarded_and_destructured_owners() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert_eq!(
        diagnostics(&tsgo, &CASES, json!({})),
        [
            "src/NativeVIfSiblingError.vue(20,21): error TS2339: Property 'nope' does not exist on type '\"x\"'.",
            "src/NativeVIfUnused.vue(19,10): error vize4: Unused '@vue-expect-error' directive",
            "src/SlotDestructuredUnused.vue(19,10): error vize4: Unused '@vue-expect-error' directive",
            "src/SlotListenerSiblingError.vue(20,23): error TS2339: Property 'nope' does not exist on type '\"x\"'.",
            "src/SlotListenerUnused.vue(19,10): error vize4: Unused '@vue-expect-error' directive",
            "src/SlotVModelUnused.vue(19,10): error vize4: Unused '@vue-expect-error' directive",
        ]
    );
}

#[test]
fn expect_owns_native_attribute_name_checks() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    // An omitted target also checks the sibling's name; Vue 3 accepts it.
    let sibling_name = "src/NameSiblingErrors.vue(19,24): error TS2353: Object literal may only specify known properties, and '\"bogus\"' does not exist in type 'Partial<HTMLAttributes & ReservedProps>'.";
    let rest = [
        "src/NameSiblingErrors.vue(21,21): error TS2339: Property 'nope' does not exist on type '\"x\"'.",
        "src/NameUnused.vue(20,10): error vize4: Unused '@vue-expect-error' directive",
    ];
    assert_eq!(
        diagnostics(&tsgo, &NAME_CASES, json!({ "checkUnknownProps": true })),
        [sibling_name, rest[0], rest[1]]
    );
    assert_eq!(
        diagnostics(
            &tsgo,
            &NAME_CASES,
            json!({ "checkUnknownProps": true, "target": 3.5 })
        ),
        rest
    );
}

#[test]
fn giant_listener_owner_stream_keeps_bounded_checker_flow() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    let mut template = String::default();
    for index in 0..8192 {
        template.push_str(&format!("<p>{{{{ memo + {index} }}}}</p>\n"));
        if (index + 1) % 128 == 0 {
            template.push_str(
                "<!-- @vue-expect-error --><Item name=\"a\" @pick=\"(v) => onUpdate(v.nope)\" />\n",
            );
        }
    }
    let template = cstr!("<Frame><template #menu>\n{template}</template></Frame>");
    assert_eq!(
        diagnostics(
            &tsgo,
            &[("GiantListenerOwners", template.as_str())],
            json!({})
        ),
        Vec::<CompactString>::new()
    );
}
