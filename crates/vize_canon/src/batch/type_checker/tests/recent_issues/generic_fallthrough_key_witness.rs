//! A generic child's undeclared attribute is reported against the same type
//! text whatever alias computes its fallthrough key witness: the witness has
//! no alias name of its own, so the checker prints its members, never a
//! private helper name.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};

const CHILD: &str = r#"<script setup lang="ts" generic="T extends string">
defineProps<{ bar: T }>();
</script>

<template>
  <section />
</template>
"#;

const PROBE: &str = r#"<script setup lang="ts">
import Child from "./Child.vue";
</script>

<template>
  <Child bar="a" p0 />
</template>
"#;

#[test]
fn undeclared_attribute_message_keeps_the_type_text_of_its_witness() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = super::real_vue::create_project_case(
        "generic-fallthrough-key-witness",
        &[("src/Child.vue", CHILD), ("src/Probe.vue", PROBE)],
    );
    std::fs::write(
        root.join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "noEmit": true,
    "skipLibCheck": true,
    "strict": true,
    "target": "ESNext"
  },
  "vueCompilerOptions": { "strictTemplates": true },
  "include": ["src/**/*.vue"]
}"#,
    )
    .unwrap();
    let diagnostics = snapshot_project_diagnostics(&root);
    let _ = std::fs::remove_dir_all(&root);
    assert_eq!(
        diagnostics.unwrap(),
        super::component_intersections::expected(
            vec![("src/Probe.vue".into(), Some(2353), EXPECTED.into(),)],
            2
        ),
    );
}

/// The message `main` reported before the witness became a shared alias,
/// with the child's props printed as authored.
const EXPECTED: &str = r#"6:18:error Object literal may only specify known properties, and '"p0"' does not exist in type '{ bar: "a"; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { abbr?: unknown; about?: unknown; "accent-height"?: unknown; accentHeight?: unknown; ... 678 more ...; zoomAndPan?: unknown; } & { ...; } & { ...; }'."#;
