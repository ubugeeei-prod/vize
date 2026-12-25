//! `vue.version` "4" has no released Vue to differ from, so every command
//! must answer exactly as it does for the default Vue 3 mode.
use super::{assert_success, corsa_path, corsa_requirement, run, typecheck, write};
use std::fs;

const APP: &str = r#"<script setup lang="ts">
import { ref } from "vue";
const open = ref(false);
const props = defineProps<{ label: string }>();
const emit = defineEmits<{ toggle: [value: boolean] }>();
</script>

<template>
  <button :class="{ open }" @click.prevent="emit('toggle', !open)">{{ props.label.toFixed() }}</button>
  <p v-for="n in 3" :key="n" :slot-scope="n"><b>{{ n | 1 }}</b><p>nested</p></p>
</template>
"#;

fn select(root: &std::path::Path, version: &str) {
    write(
        root,
        "vite.config.mjs",
        &vize_shared_lib::cstr!("export default {{ vue: {{ version: \"{version}\" }} }};\n"),
    );
}

#[test]
fn vue4_mode_builds_lints_and_formats_exactly_as_vue3() {
    let project = tempfile::tempdir().unwrap();
    let root = project.path();
    write(root, "App.vue", APP);
    let observe = |version: &str| {
        select(root, version);
        let mut seen = Vec::new();
        for target in [&[][..], &["--ssr"], &["--vapor"]] {
            let mut args = vec!["build", "App.vue", "-o", "out"];
            args.extend_from_slice(target);
            assert_success(&run(root, &args));
            seen.push(fs::read(root.join("out/App.js")).unwrap());
        }
        let lint = run(root, &["lint", "App.vue", "--format", "json"]);
        // Two runs that fail alike would compare equal without any report.
        assert!(matches!(lint.status.code(), Some(0 | 1)), "{lint:?}");
        serde_json::from_slice::<serde_json::Value>(&lint.stdout)
            .unwrap_or_else(|error| panic!("invalid lint JSON: {error}; {lint:?}"));
        let format = run(root, &["fmt", "--check", "App.vue"]);
        for output in [lint, format] {
            seen.push(output.stdout);
            seen.push(vec![u8::try_from(output.status.code().unwrap()).unwrap()]);
        }
        assert_success(&run(root, &["fmt", "--write", "App.vue"]));
        seen.push(fs::read(root.join("App.vue")).unwrap());
        write(root, "App.vue", APP);
        seen
    };
    assert_eq!(observe("4"), observe("3"));
}

#[test]
fn vue4_mode_type_checks_exactly_as_vue3() {
    let Some(corsa) =
        corsa_requirement::required_or_skip(corsa_path::resolve(typecheck::workspace_root()))
    else {
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let root = project.path();
    typecheck::link_vue(root);
    write(root, "src/App.vue", APP);
    write(
        root,
        "tsconfig.json",
        r#"{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","target":"esnext","noEmit":true,"skipLibCheck":true},"include":["src"]}"#,
    );
    let [vue3, vue4] = ["3", "4"].map(|version| {
        select(root, version);
        let (output, report) = typecheck::check(root, &corsa);
        assert_eq!(output.status.code(), Some(1), "{output:?}");
        report
    });
    assert_eq!(vue4, vue3);
}
