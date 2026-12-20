use std::{fs, path::PathBuf};

use serde_json::json;

use super::super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    workspace_root,
};

#[test]
fn typed_slot_component_ref_is_accepted_as_a_vue_public_instance() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let project = project.path();
    install_mapper_manifest(project);
    install_vue_package(project);
    let fixture = workspace_root()
        .join("tests/_fixtures/differential/typechecker/public-slot-instance-ref-14922");
    for file in ["App.vue", "ButtonBase.vue"] {
        fs::copy(fixture.join(format!("{file}.txt")), project.join(file)).unwrap();
    }
    fs::write(
        project.join("tsconfig.json"),
        serde_json::to_vec(&json!({
            "compilerOptions": {
                "strict": true, "noEmit": true, "skipLibCheck": true,
                "target": "ES2022", "module": "ESNext", "moduleResolution": "bundler",
                "types": [], "lib": ["ES2022", "DOM"]
            },
            "contentMappers": [{ "package": "vize", "extensions": [".vue"] }],
            "include": ["App.vue"]
        }))
        .unwrap(),
    )
    .unwrap();
    let output = check_project(&tsgo, project, "tsconfig.json");
    assert!(!output.status.success(), "{}", output_text(&output));
    let stdout = std::str::from_utf8(&output.stdout).unwrap();
    // Keep location, diagnostic code, and leading text exact. TypeScript
    // pretty-prints the mapped slot object and abbreviates it by version.
    let diagnostics: Vec<_> = stdout
        .lines()
        .filter(|line| !line.starts_with(' '))
        .map(|line| {
            line.split_once(" does not exist on type")
                .map_or(line, |(head, _)| head)
        })
        .collect();
    assert_eq!(
        diagnostics,
        [
            "App.vue(9,34): error TS2769: No overload matches this call.",
            "App.vue(11,8): error TS2345: Argument of type 'boolean' is not assignable to parameter of type 'Readonly<ShallowRef<ComponentPublicInstance | null>>'.",
            "App.vue(13,24): error TS2339: Property 'missing'",
            "App.vue(17,35): error TS2769: No overload matches this call.",
            "App.vue(18,43): error TS2769: No overload matches this call.",
            "App.vue(20,44): error TS2769: No overload matches this call.",
        ],
        "{}",
        output_text(&output)
    );
    let causes: Vec<_> = stdout
        .lines()
        .filter(|line| line.starts_with("    "))
        .map(str::trim)
        .collect();
    assert_eq!(
        causes,
        [
            "Type 'string' is not assignable to type 'number'.",
            "Object literal may only specify known properties, and 'third' does not exist in type '{ second: 2; }'.",
            "Object literal may only specify known properties, and 'label' does not exist in type '{ count: number; }'.",
            r#"Argument of type '"second"' is not assignable to parameter of type '"first"'."#,
        ],
        "{stdout}"
    );
}

#[test]
fn public_slots_preserve_union_branches_and_declared_undefined() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let project = project.path();
    install_mapper_manifest(project);
    install_vue_package(project);
    fs::write(project.join("Child.vue"), r#"<script setup lang="ts">
type Default = (props: { value: number }) => unknown
type Slots =
 | { default: Default, left: (value: number) => unknown, maybe: Default | undefined, optional?: Default }
 | { default: Default, right: (value: string) => unknown, maybe: Default | undefined, optional?: Default }
defineSlots<Slots>()
</script>
<template><div/></template>
"#).unwrap();
    fs::write(
        project.join("App.vue"),
        r#"<script setup lang="ts">
import { useTemplateRef } from 'vue'
import Child from './Child.vue'
const child = useTemplateRef('child')
if (child.value) {
  const slots = child.value.$slots
  if ('left' in slots) {
    slots.left(1)
    // @ts-expect-error left only accepts a number
    slots.left('bad')
  }
  // @ts-expect-error explicit undefined needs a guard
  slots.maybe({value: 1})
  slots.maybe?.({value: 1})
  slots.maybe = undefined
  slots.optional?.({value: 1})
  // @ts-expect-error optional presence does not permit writing undefined
  slots.optional = undefined
  // @ts-expect-error no arbitrary slot names
  void slots.missing
}
</script>
<template><Child ref="child" /></template>
"#,
    )
    .unwrap();
    fs::write(
        project.join("tsconfig.json"),
        serde_json::to_vec(&json!({
            "compilerOptions": {
                "strict": true, "exactOptionalPropertyTypes": true, "noEmit": true,
                "skipLibCheck": true, "target": "ES2022", "module": "ESNext",
                "moduleResolution": "bundler", "types": [], "lib": ["ES2022", "DOM"]
            },
            "contentMappers": [{ "package": "vize", "extensions": [".vue"] }],
            "include": ["App.vue"]
        }))
        .unwrap(),
    )
    .unwrap();
    let output = check_project(&tsgo, project, "tsconfig.json");
    assert!(output.status.success(), "{}", output_text(&output));
}
