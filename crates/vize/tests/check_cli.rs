#![cfg(test)]
#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
use crate::support::{corsa_path, corsa_requirement, vite_config};
mod empty_inputs;
mod global_component_value_imports;
mod instance_globals;
mod quiet_output;
mod spread_instantiation_depth;
mod stubs;
use stubs::{write_test_vite_stub, write_test_vue_runtime_dom_stub, write_test_vue_stub};

use std::{
    io::{BufRead, Write},
    path::Path,
    process::Command,
};
use vize_carton::corsa_resolver::platform_suffix;
use {vize_carton::path::canonicalize_non_verbatim, vize_l0::cstr};

#[test]
fn check_json_reports_type_errors_via_project_typechecker() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "json-type-errors",
        &[
            (
                "src/App.vue",
                r#"<script setup lang="ts">
const count: string = 0;
</script>
"#,
            ),
            ("src/plain.ts", "export const plain: number = 1;\n"),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap();
    let snapshot = serde_json::json!({
        "status": output.status.code(),
        "errorCount": json["errorCount"],
        "fileCount": json["fileCount"],
        "diagnostics": json["files"][0]["diagnostics"],
    });

    insta::with_settings!({
        snapshot_path => "snapshots"
    }, {
        insta::assert_snapshot!(
            "check_json_reports_type_errors_via_project_typechecker",
            serde_json::to_string_pretty(&snapshot).unwrap()
        );
    });
    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_json_reports_ts_importing_vue_errors() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "json-ts-vue-import",
        &[
            (
                "src/App.vue",
                r#"<script setup lang="ts">
defineProps<{
  count: number
}>()
</script>

<template>
  <div>{{ count }}</div>
</template>
"#,
            ),
            (
                "src/main.ts",
                r#"import App from './App.vue'

type AppProps = InstanceType<typeof App>['$props']

const props: AppProps = {
  count: 'oops',
}

void props
"#,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap();
    let snapshot = serde_json::json!({
        "status": output.status.code(),
        "errorCount": json["errorCount"],
        "files": json["files"].as_array().unwrap().iter().map(|file| {
            serde_json::json!({
                "file": file["file"],
                "diagnostics": file["diagnostics"],
            })
        }).collect::<Vec<_>>(),
    });

    insta::with_settings!({
        snapshot_path => "snapshots"
    }, {
        insta::assert_snapshot!(
            "check_json_reports_ts_importing_vue_errors",
            serde_json::to_string_pretty(&snapshot).unwrap()
        );
    });

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_save_virtual_ts_for_accepts_multiple_targets() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "save-virtual-ts-multiple",
        &[
            (
                "src/Foo.vue",
                "<script setup lang=\"ts\">\nconst foo = 1\n</script>\n<template><div>{{ foo }}</div></template>\n",
            ),
            (
                "src/Bar.vue",
                "<script setup lang=\"ts\">\nconst bar = 2\n</script>\n<template><span>{{ bar }}</span></template>\n",
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/Foo.vue",
            "src/Bar.vue",
            "--save-virtual-ts-for",
            "src/Foo.vue",
            "--save-virtual-ts-for",
            "src/Bar.vue",
        ])
        .output()
        .unwrap();

    assert!(
        output.status.success(),
        "check failed: {}",
        std::string::String::from_utf8_lossy(&output.stderr)
    );

    let foo_virtual = project_root.join("src/Foo.vue.virtual.ts");
    let bar_virtual = project_root.join("src/Bar.vue.virtual.ts");
    assert!(
        foo_virtual.exists(),
        "expected {} to be written",
        foo_virtual.display()
    );
    assert!(
        bar_virtual.exists(),
        "expected {} to be written",
        bar_virtual.display()
    );
    assert!(
        std::fs::read_to_string(&foo_virtual)
            .unwrap()
            .contains("foo")
    );
    assert!(
        std::fs::read_to_string(&bar_virtual)
            .unwrap()
            .contains("bar")
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_save_virtual_ts_for_writes_shared_helpers_target() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "save-virtual-ts-helpers",
        &[(
            "src/Foo.vue",
            "<script setup lang=\"ts\">\nconst foo = 1\n</script>\n<template><div>{{ foo }}</div></template>\n",
        )],
    );
    let helpers_name = vize_canon::virtual_ts::SHARED_PREAMBLE_FILE_NAME;
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/Foo.vue",
            "--save-virtual-ts-for",
            "src/Foo.vue",
            "--save-virtual-ts-for",
            helpers_name,
        ])
        .output()
        .unwrap();

    assert!(
        output.status.success(),
        "check failed: {}",
        std::string::String::from_utf8_lossy(&output.stderr)
    );

    let helpers_path = project_root.join(helpers_name);
    assert!(
        helpers_path.exists(),
        "expected {} to be written",
        helpers_path.display()
    );
    assert_eq!(
        std::fs::read_to_string(&helpers_path).unwrap(),
        vize_canon::virtual_ts::SHARED_PREAMBLE_DTS
    );
    assert!(project_root.join("src/Foo.vue.virtual.ts").exists());

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_without_patterns_uses_parent_relative_tsconfig_includes() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "default-tsconfig-inputs",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
const count = 1
</script>

<template>
  <div>{{ count }}</div>
</template>
"#,
        )],
    );
    std::fs::create_dir_all(project_root.join(".nuxt")).unwrap();
    std::fs::write(
        project_root.join(".nuxt/tsconfig.json"),
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true
  },
  "include": ["../src/**/*"]
}"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join("tsconfig.json"),
        r#"{
  "extends": "./.nuxt/tsconfig.json"
}"#,
    )
    .unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", "--format", "json"])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(json["fileCount"], 1, "stdout:\n{stdout}\nstderr:\n{stderr}");
    assert_eq!(
        json["files"][0]["file"], "src/App.vue",
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_preserves_named_exports_from_split_script_vue() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "split-script-named-exports",
        &[
            (
                "src/Helper.vue",
                r#"<script lang="ts">
const DEFAULT_COUNT = 1;

export type HelperOption = {
  count?: number;
};

export interface HelperState {
  count: number;
}

export function useHelper(options: HelperOption = {}): HelperState {
  return {
    count: options.count ?? DEFAULT_COUNT,
  };
}
</script>

<script setup lang="ts">
defineProps<{ state?: HelperState }>();
</script>

<template>
  <div>{{ state?.count }}</div>
</template>
"#,
            ),
            (
                "src/Consumer.vue",
                r#"<script setup lang="ts">
import { useHelper, type HelperOption } from "./Helper.vue";

const option: HelperOption = {};
const state = useHelper(option);
</script>

<template>
  <Helper :state="state" />
</template>
"#,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"], 0,
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_computed_map_values_preserve_record_types() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "computed-map-values-record-types",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
import { computed } from 'vue';

interface Talk {
  title: string;
}

interface Speaker {
  name: string;
  talks: Talk[];
}

interface SpeakerRecord {
  name: string;
  talks: Talk[];
}

const props = defineProps<{
  allSpeakers: Speaker[];
}>();

function buildSpeakerMap(speakers: Speaker[]): Map<string, SpeakerRecord> {
  return new Map(
    speakers.map((speaker) => [
      speaker.name,
      { name: speaker.name, talks: speaker.talks },
    ]),
  );
}

const speakerMap = computed(() => buildSpeakerMap(props.allSpeakers));
const allRecords = computed(() => Array.from(speakerMap.value.values()));
const speakerOptions = computed(() =>
  allRecords.value.map((record) => ({
    label: `${record.name} (${record.talks.length})`,
    value: record.name,
  })),
);

const firstOptionValue: string | undefined = speakerOptions.value[0]?.value;
void firstOptionValue;
</script>
"#,
        )],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"].as_u64(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_nuxt_generated_computed_map_values_preserve_record_types() {
    if std::env::var_os("VIZE_NUXT_MEMBERSHIP_ARTIFACTS").is_some() {
        assert_eq!(std::env::var_os("VIZE_TEST_DISABLE_TSGO"), None);
        assert_eq!(
            std::env::var("VIZE_TEST_REQUIRE_TSGO").ok().as_deref(),
            Some("1")
        );
    }
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "nuxt-computed-map-values-record-types",
        &[
            ("nuxt.config.ts", "export default {}\n"),
            (
                "src/App.vue",
                r#"<script setup lang="ts">
interface Talk {
  title: string;
}

interface Speaker {
  name: string;
  talks: Talk[];
}

interface SpeakerRecord {
  name: string;
  talks: Talk[];
}

const props = defineProps<{
  allSpeakers: Speaker[];
}>();

function buildSpeakerMap(speakers: Speaker[]): Map<string, SpeakerRecord> {
  return new Map(
    speakers.map((speaker) => [
      speaker.name,
      { name: speaker.name, talks: speaker.talks },
    ]),
  );
}

const speakerMap = computed(() => buildSpeakerMap(props.allSpeakers));
const allRecords = computed(() => Array.from(speakerMap.value.values()));
const speakerOptions = computed(() =>
  allRecords.value.map((record) => ({
    label: `${record.name} (${record.talks.length})`,
    value: record.name,
  })),
);

const firstOptionValue: string | undefined = speakerOptions.value[0]?.value;
void firstOptionValue;
</script>
"#,
            ),
        ],
    );
    std::fs::create_dir_all(project_root.join(".nuxt/types")).unwrap();
    std::fs::write(
        project_root.join(".nuxt/types/imports.d.ts"),
        r#"declare global {
  const computed: typeof import('vue')['computed']
}
export {}
"#,
    )
    .unwrap();

    // The original bytes configure only src/**/*: the hidden declaration is
    // not part of that program. Preserve this as a complete negative control.
    let expected_negative = serde_json::json!({
        "files": [
            {"file":"nuxt.config.ts","diagnostics":[]},
            {"file":"src/App.vue","diagnostics":[
                "error:29:20 [TS2304] Cannot find name 'computed'.",
                "error:30:20 [TS2304] Cannot find name 'computed'.",
                "error:31:24 [TS2304] Cannot find name 'computed'.",
                "error:32:25 [TS7006] Parameter 'record' implicitly has an 'any' type."
            ]}
        ],
        "programs":[{"root":".","tsconfig":"tsconfig.json",
            "compilerOptions":{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","noEmit":true},
            "files":["nuxt.config.ts","src/App.vue"]}],
        "errorCount":4,"warningCount":0,"fileCount":2
    });
    let unreferenced = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", &corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();
    capture_nuxt_computed_membership_process(&project_root, "unreferenced-native", &unreferenced);
    assert_eq!(unreferenced.status.code(), Some(1));
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&unreferenced.stdout).unwrap(),
        expected_negative
    );
    assert_stock_nuxt_computed_membership(
        &project_root,
        "unreferenced-stock",
        "src/App.vue(29,20): error TS2304: Cannot find name 'computed'.\nsrc/App.vue(30,20): error TS2304: Cannot find name 'computed'.\nsrc/App.vue(31,24): error TS2304: Cannot find name 'computed'.\nsrc/App.vue(32,25): error TS7006: Parameter 'record' implicitly has an 'any' type.\n",
    );

    let unreferenced_stock_files =
        stock_nuxt_computed_membership_files(&project_root, "unreferenced-stock-files");

    // A real configured manifest references the same unchanged declaration.
    std::fs::write(
        project_root.join(".nuxt/nuxt.d.ts"),
        "/// <reference path=\"./types/imports.d.ts\" />\n",
    )
    .unwrap();
    let mut configured: serde_json::Value =
        serde_json::from_slice(&std::fs::read(project_root.join("tsconfig.json")).unwrap())
            .unwrap();
    configured["files"] = serde_json::json!([".nuxt/nuxt.d.ts"]);
    std::fs::write(
        project_root.join("tsconfig.json"),
        serde_json::to_vec_pretty(&configured).unwrap(),
    )
    .unwrap();
    assert_stock_nuxt_computed_membership(&project_root, "referenced-stock", "");
    if let Some(mut expected_files) = unreferenced_stock_files {
        expected_files.push(
            project_root
                .join(".nuxt/nuxt.d.ts")
                .to_string_lossy()
                .into_owned(),
        );
        expected_files.push(
            project_root
                .join(".nuxt/types/imports.d.ts")
                .to_string_lossy()
                .into_owned(),
        );
        expected_files.sort();
        assert_eq!(
            stock_nuxt_computed_membership_files(&project_root, "referenced-stock-files"),
            Some(expected_files),
            "complete stock physical graph adds only the configured manifest and its declaration"
        );
    }

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", &corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();

    capture_nuxt_computed_membership_process(&project_root, "referenced-native", &output);
    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    // The configured reference manifest stays a program root so its ordered
    // reference keeps declaration precedence. Nuxt codegen imports feed the
    // declaration graph, not extra diagnostic roots. Stock's full physical
    // graph is retained separately.
    let mut expected_positive = expected_negative;
    expected_positive["files"][1]["diagnostics"] = serde_json::json!([]);
    expected_positive["errorCount"] = serde_json::json!(0);
    expected_positive["programs"][0]["files"] =
        serde_json::json!([".nuxt/nuxt.d.ts", "nuxt.config.ts", "src/App.vue"]);
    assert_eq!(
        json, expected_positive,
        "complete configured manifest contract"
    );

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"].as_u64(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    // The configured declaration must preserve the callback record type:
    // an any-valued fallback would silently accept this invalid property.
    let original_source = std::fs::read_to_string(project_root.join("src/App.vue")).unwrap();
    let invalid_source = original_source.replacen("record.name", "record.missing", 1);
    assert_ne!(invalid_source, original_source);
    std::fs::write(project_root.join("src/App.vue"), &invalid_source).unwrap();
    assert_stock_nuxt_computed_membership(
        &project_root,
        "typed-invalid-stock",
        "src/App.vue(33,22): error TS2339: Property 'missing' does not exist on type 'SpeakerRecord'.\n",
    );
    let invalid = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", &corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();
    capture_nuxt_computed_membership_process(&project_root, "typed-invalid-native", &invalid);
    let mut expected_invalid = expected_positive.clone();
    expected_invalid["files"][1]["diagnostics"] = serde_json::json!([
        "error:33:22 [TS2339] Property 'missing' does not exist on type 'SpeakerRecord'."
    ]);
    expected_invalid["errorCount"] = serde_json::json!(1);
    assert_eq!(invalid.status.code(), Some(1));
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&invalid.stdout).unwrap(),
        expected_invalid
    );
    std::fs::write(project_root.join("src/App.vue"), original_source).unwrap();
    assert_stock_nuxt_computed_membership(&project_root, "repair-stock", "");
    let repaired = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", &corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();
    capture_nuxt_computed_membership_process(&project_root, "repair-native", &repaired);
    assert_eq!(repaired.status.code(), Some(0));
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&repaired.stdout).unwrap(),
        expected_positive
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_runtime_prop_type_array_preserves_computed_record_types() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "runtime-prop-type-computed-record-types",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
import { computed, type PropType } from 'vue';

interface Talk {
  title: string;
}

interface Speaker {
  name: string;
  talks: Talk[];
}

interface SpeakerRecord {
  name: string;
  talks: Talk[];
}

const props = defineProps({
  allSpeakers: {
    type: Array as PropType<Speaker[]>,
    required: true,
  },
});

function buildSpeakerMap(speakers: Speaker[]): Map<string, SpeakerRecord> {
  return new Map(
    speakers.map((speaker) => [
      speaker.name,
      { name: speaker.name, talks: speaker.talks },
    ]),
  );
}

const speakerMap = computed(() => buildSpeakerMap(props.allSpeakers));
const allRecords = computed(() => Array.from(speakerMap.value.values()));
const speakerOptions = computed(() =>
  allRecords.value.map((record) => ({
    label: `${record.name} (${record.talks.length})`,
    value: record.name,
  })),
);

const firstOptionValue: string | undefined = speakerOptions.value[0]?.value;
void firstOptionValue;
</script>
"#,
        )],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"].as_u64(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_directory_pattern_resolves_json_modules_imported_by_ts() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "json-module-imports",
        &[
            (
                "tsconfig.json",
                r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true,
    "resolveJsonModule": true
  },
  "include": ["src/**/*"]
}"#,
            ),
            (
                "src/tokens.ts",
                r#"import colors from './tokens/source/colors.tokens.json'

const primary: string = colors.primary
void primary
"#,
            ),
            (
                "src/tokens/source/colors.tokens.json",
                r##"{
  "primary": "#0057ff"
}
"##,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });
    let diagnostics = json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| file["diagnostics"].as_array().unwrap().iter())
        .filter_map(|diagnostic| diagnostic.as_str())
        .collect::<Vec<_>>();

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(json["errorCount"], 0, "diagnostics: {diagnostics:#?}");
    assert!(
        diagnostics
            .iter()
            .all(|diagnostic| !diagnostic.contains("Cannot find module")),
        "JSON modules should resolve with resolveJsonModule enabled: {diagnostics:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_vfor_over_object_types_key_as_keyof_not_number() {
    // Regression for vuejs/language-tools#5978 (#767): iterating an object with
    // `v-for="(value, key) in obj"` must type `value` as `T[keyof T]` and `key`
    // as `keyof T`. Vize used to emit `(obj).forEach((value: typeof obj[number],
    // key: number) => ...)`, which raised a spurious "forEach does not exist on
    // object" error and mis-typed `key` as `number`. vue-tsc reports zero
    // diagnostics here.
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "vfor-object-key",
        &[(
            "src/VForObject.vue",
            r#"<script setup lang="ts">
const obj: { foo: number; bar: number } = { foo: 1, bar: 2 }
function wantValue(n: number) { return n }
function wantKey(k: 'foo' | 'bar') { return k }
</script>

<template>
  <div v-for="(value, key) in obj">{{ wantValue(value) }} {{ wantKey(key) }}</div>
</template>
"#,
        )],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/VForObject.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        json["errorCount"], 0,
        "object v-for should type value as T[keyof T] and key as keyof T; stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_subset_resolves_relative_sibling_types() {
    // `vize check src/App.vue` only registers App.vue, but its relative import
    // `./types` must still resolve precisely (issue #766) — the sibling's types
    // should be pulled into the virtual project rather than degrading to `any`
    // or surfacing a false TS2307.
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "subset-sibling-types",
        &[
            (
                "src/types.ts",
                "export interface Sibling {\n  count: number\n}\n",
            ),
            (
                "src/App.vue",
                r#"<script setup lang="ts">
import type { Sibling } from './types'
const value: Sibling = { count: 'not a number' }
</script>

<template>
  <div>{{ value.count }}</div>
</template>
"#,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/App.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    // The cross-file type resolved, so the real assignability error surfaces
    // (`'not a number'` is not assignable to `count: number`) — and crucially
    // NOT a `TS2307 Cannot find module './types'`.
    let diagnostics = json["files"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|file| file["diagnostics"].as_array().cloned().unwrap_or_default())
        .map(|d| d.as_str().unwrap_or_default().to_string())
        .collect::<Vec<_>>();

    assert!(
        diagnostics
            .iter()
            .any(|message| message.contains("not assignable")),
        "expected a cross-file assignability error proving the sibling resolved; got {diagnostics:?}\nstderr:\n{stderr}"
    );
    assert!(
        !diagnostics
            .iter()
            .any(|message| message.contains("Cannot find module")),
        "import './types' should resolve, not degrade to TS2307; got {diagnostics:?}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_options_api_can_import_define_component_from_bundled_vue() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let Some(workspace_node_modules) = resolve_workspace_node_modules() else {
        return;
    };
    let bundled_vue = workspace_node_modules.join("vue");
    if !bundled_vue.exists() {
        return;
    }
    let project_root = create_cli_project(
        "options-api-define-component",
        &[(
            "src/OptionsApi.vue",
            r#"<script lang="ts">
import { defineComponent } from "vue";

export default defineComponent({
  name: "OptionsApi",
});
</script>

<template>
  <div>hello</div>
</template>
"#,
        )],
    );

    // Force the virtual project to use the bundled CLI Vue fallback instead of
    // a project-local full Vue installation.
    remove_path_if_exists(&project_root.join("node_modules").join("vue")).unwrap();
    remove_path_if_exists(&project_root.join("node_modules").join("@vue")).unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .env("VIZE_VUE_PACKAGE", bundled_vue)
        .args([
            "check",
            "src/OptionsApi.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"], 0,
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_links_real_vue_namespace_from_pnpm_vue_symlink() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let Some(workspace_node_modules) = resolve_workspace_node_modules() else {
        return;
    };
    if !workspace_node_modules.join("vue").exists() {
        return;
    }

    let project_root = create_cli_project(
        "pnpm-vue-symlink-runtime-helpers",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
import {
  Transition,
  createApp,
  defineProps,
  ref,
  useId,
  watch,
  watchEffect,
  type PropType,
} from "vue";

const labelType = String as PropType<string>;
const props = defineProps<{ label?: string }>();
const count = ref(0);
const id = useId();

watch(count, () => {}, { immediate: true });
watchEffect((onCleanup) => {
  onCleanup(() => {});
});

const app = createApp({});
app.config.globalProperties.$id = id;

void labelType;
void Transition;
</script>

<template>
  <Transition>
    <p>{{ props.label }} {{ id }}</p>
  </Transition>
</template>
"#,
        )],
    );

    // Simulate pnpm projects where root node_modules has a vue symlink but no
    // root @vue namespace. The real @vue packages live next to the symlink
    // target under node_modules/.pnpm.
    remove_path_if_exists(&project_root.join("node_modules").join("@vue")).unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/App.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"], 0,
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_resolves_named_exports_from_vue_imported_via_path_alias() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "vue-alias-named-export",
        &[
            (
                "src/AliasProvider.vue",
                r#"<script lang="ts">
export interface AliasConfig {
  key: string;
  label: string;
}
</script>

<script setup lang="ts">
defineProps<{ configs: AliasConfig[] }>();
</script>

<template>
  <div></div>
</template>
"#,
            ),
            (
                "src/AliasConsumer.vue",
                r#"<script setup lang="ts">
import AliasProvider, { type AliasConfig } from "@/AliasProvider.vue";

const configs: AliasConfig[] = [{ key: "a", label: "A" }];
</script>

<template>
  <AliasProvider :configs="configs" />
</template>
"#,
            ),
        ],
    );
    // The default helper tsconfig has no path aliases; rewrite it with the
    // `@/*` -> `src/*` mapping that drives the repro.
    std::fs::write(
        project_root.join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true,
    "paths": { "@/*": ["src/*"] }
  },
  "include": ["src/**/*"]
}"#,
    )
    .unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/AliasProvider.vue",
            "src/AliasConsumer.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"], 0,
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_scoped_slot_props_typed_from_child_define_slots() {
    // #764: a scoped slot on a child component should type its props from the
    // child's `defineSlots`, so misusing a slot prop raises a real diagnostic
    // (here `item` is `number`, so `.toUpperCase()` is TS2339) instead of `any`.
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "scoped-slot-prop-types",
        &[
            (
                "src/Child.vue",
                r#"<script setup lang="ts">
defineSlots<{ default(props: { item: number }): any }>()
</script>

<template>
  <slot :item="1" />
</template>
"#,
            ),
            (
                "src/Parent.vue",
                r#"<script setup lang="ts">
import Child from './Child.vue'
</script>

<template>
  <Child v-slot="{ item }">{{ item.toUpperCase() }}</Child>
</template>
"#,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/Parent.vue",
            "src/Child.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    let diagnostics = json["files"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|file| file["diagnostics"].as_array().cloned().unwrap_or_default())
        .map(|d| d.as_str().unwrap_or_default().to_string())
        .collect::<Vec<_>>();

    assert!(
        diagnostics
            .iter()
            .any(|message| message.contains("toUpperCase") && message.contains("number")),
        "expected the slot prop `item` to be typed `number` from the child's defineSlots; got {diagnostics:?}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_dynamic_scoped_slot_props_typed_from_child_define_slots() {
    // #1221: a dynamic v-slot name on the component should not treat the
    // binding identifier as a static slot key. The slot prop must still be
    // checked against the child's declared slots instead of collapsing to any.
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "dynamic-scoped-slot-prop-types",
        &[
            (
                "src/MyList.vue",
                r#"<script setup lang="ts">
defineSlots<{ items(props: { item: string }): any }>()
</script>

<template>
  <slot name="items" item="a" />
</template>
"#,
            ),
            (
                "src/Parent.vue",
                r#"<script setup lang="ts">
import MyList from './MyList.vue'

const slot = 'items'
const items = ['a', 'b']
</script>

<template>
  <MyList :items="items" v-slot:[slot]="{ item }">{{ item.toFixed() }}</MyList>
</template>
"#,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/Parent.vue",
            "src/MyList.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    let diagnostics = json["files"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|file| file["diagnostics"].as_array().cloned().unwrap_or_default())
        .map(|d| d.as_str().unwrap_or_default().to_string())
        .collect::<Vec<_>>();

    assert!(
        diagnostics
            .iter()
            .any(|message| message.contains("toFixed") && message.contains("string")),
        "expected dynamic slot prop `item` to be typed `string` from the child's defineSlots; got {diagnostics:?}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_explicit_file_loads_ambient_declare_global_types() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "ambient-declare-global",
        &[
            (
                "src/@types/globals.d.ts",
                r#"export {};

declare global {
  type GlobalTabType = "default" | "wireframes" | "liked";
}
"#,
            ),
            (
                "src/UseGlobalType.vue",
                r#"<script setup lang="ts">
const tab: GlobalTabType = "default";
</script>

<template>
  <div>{{ tab }}</div>
</template>
"#,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/UseGlobalType.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"], 0,
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_solution_tsconfig_uses_referenced_project_for_explicit_file() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "solution-tsconfig-references",
        &[(
            "src/App.vue",
            r##"<script setup lang="ts">
import { getEntry, type Registry } from "#registry";

const entry = getEntry("home");
const same: Registry["home"] = entry;
</script>

<template>
  <div>{{ same.title }}</div>
</template>
"##,
        )],
    );
    std::fs::create_dir_all(project_root.join(".generated")).unwrap();
    std::fs::write(
        project_root.join("tsconfig.json"),
        r#"{
  "files": [],
  "references": [{ "path": "./.generated/tsconfig.app.json" }]
}"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join(".generated/tsconfig.app.json"),
        r##"{
  "compilerOptions": {
    "composite": true,
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true,
    "paths": {
      "#registry": ["./registry"]
    }
  },
  "include": ["./types.d.ts", "../src/**/*.vue"]
}"##,
    )
    .unwrap();
    std::fs::write(
        project_root.join(".generated/registry.d.ts"),
        r#"export interface Registry {
  home: {
    title: string;
  };
}

export declare function getEntry<K extends keyof Registry>(key: K): Registry[K];
"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join(".generated/types.d.ts"),
        r##"import type { Registry as GeneratedRegistry } from "#registry";

declare global {
  type AppRegistry = GeneratedRegistry;
}
"##,
    )
    .unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "--tsconfig",
            "tsconfig.json",
            "src/App.vue",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });
    let diagnostics = json["files"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|file| file["diagnostics"].as_array().cloned().unwrap_or_default())
        .map(|d| d.as_str().unwrap_or_default().to_string())
        .collect::<Vec<_>>();

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"], 0,
        "diagnostics: {diagnostics:#?}\nstderr:\n{stderr}"
    );
    assert!(
        diagnostics
            .iter()
            .all(|diagnostic| !diagnostic.contains("Cannot find module")),
        "referenced project path mappings should resolve #registry: {diagnostics:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_template_dollar_globals_use_component_custom_properties() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "template-dollar-globals",
        &[
            (
                "src/@types/vue-globals.d.ts",
                r#"import "vue";

declare module "vue" {
  interface ComponentCustomProperties {
    $t: (key: string) => string;
  }
}
"#,
            ),
            (
                "src/App.vue",
                r#"<template>
  <p>{{ $t("app.title") }}</p>
</template>
"#,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/App.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"], 0,
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_generic_script_setup_resolves_type_referencing_generic_param() {
    // `<script setup generic="T">` declares a type that references `T`. The
    // type is lifted to module scope, so the generic parameter must be
    // re-declared on it; otherwise `T` is unbound there (TS2304).
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "generic-script-setup-hoisted-type",
        &[(
            "src/Generic.vue",
            r#"<script setup lang="ts" generic="T extends string">
type Option = { key: T; label: string }

defineProps<{
  options: Option[]
  current: T | undefined
}>()
</script>

<template>
  <ul>
    <li v-for="o in options" :key="o.key">{{ o.label }}</li>
  </ul>
</template>
"#,
        )],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/Generic.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"], 0,
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_v_else_branch_narrows_discriminated_union() {
    // Regression: a flat `v-if` / `v-else` pair (sibling elements, not grouped
    // into an `IfNode`) must narrow a discriminated union in the `v-else`
    // branch. Vize previously gave the else branch no guard, so accessing the
    // other variant's property raised a spurious TS2339. vue-tsc reports zero
    // diagnostics for this template.
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "v-else-narrowing",
        &[(
            "src/VElse.vue",
            r#"<script setup lang="ts">
type U = { kind: 'a'; x: number } | { kind: 'b'; y: string }
const props = defineProps<{ data: U }>()
</script>

<template>
  <div v-if="props.data.kind === 'a'">{{ props.data.x }}</div>
  <div v-else>{{ props.data.y }}</div>
</template>
"#,
        )],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/VElse.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"], 0,
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_lifts_script_setup_type_reexports() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "script-setup-type-reexport",
        &[
            (
                "src/ReExportType.ts",
                "export type FilterType = 'image' | 'text'\n",
            ),
            (
                "src/ReExportType.vue",
                r#"<script setup lang="ts">
import { type FilterType } from './ReExportType'

export type { FilterType }

defineProps<{ kind?: FilterType }>()
</script>

<template>
  <div></div>
</template>
"#,
            ),
            (
                "src/ReExportTypeConsumer.vue",
                r#"<script setup lang="ts">
import ReExportType, { type FilterType } from './ReExportType.vue'

const v: FilterType = 'image'
</script>

<template>
  <ReExportType :kind="v" />
</template>
"#,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/ReExportType.vue",
            "src/ReExportTypeConsumer.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"], 0,
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_respects_explicit_corsa_path() {
    let project_root = create_cli_project(
        "explicit-corsa-path",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
const count = 1;
</script>
"#,
        )],
    );
    let missing_corsa = project_root.join("__missing_corsa__");
    let missing_corsa_arg = missing_corsa.to_string_lossy().into_owned();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .args([
            "check",
            "src/App.vue",
            "--quiet",
            "--corsa-path",
            missing_corsa_arg.as_str(),
        ])
        .output()
        .unwrap();

    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    assert!(!output.status.success());
    assert!(
        stderr.contains("Configured Corsa executable does not exist"),
        "{stderr}"
    );
    assert!(stderr.contains("__missing_corsa__"), "{stderr}");

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_respects_configured_tsgo_path() {
    let project_root = create_cli_project(
        "configured-tsgo-path",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
const count = 1;
</script>
"#,
        )],
    );
    let missing_corsa = project_root.join("__missing_configured_tsgo__");
    std::fs::write(
        project_root.join("vite.config.mjs"),
        vite_config::source(
            cstr!(
                r#"{{
  "typeChecker": {{
    "tsgoPath": "{}"
  }}
}}"#,
                missing_corsa.display()
            )
            .as_str()
            .as_bytes(),
        ),
    )
    .unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .args(["check", "src/App.vue", "--quiet"])
        .output()
        .unwrap();

    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    assert!(!output.status.success());
    assert!(
        stderr.contains("Configured Corsa executable does not exist"),
        "{stderr}"
    );
    assert!(stderr.contains("__missing_configured_tsgo__"), "{stderr}");

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_respects_configured_corsa_path() {
    let project_root = create_cli_project(
        "configured-corsa-path",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
const count = 1;
</script>
"#,
        )],
    );
    let config_dir = project_root.join("config");
    std::fs::create_dir_all(&config_dir).unwrap();
    std::fs::write(
        config_dir.join("vite.config.mjs"),
        vite_config::source(
            r#"{
  "typeChecker": {
    "corsaPath": "__missing_configured_corsa__"
  }
}"#,
        ),
    )
    .unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .args([
            "check",
            "--config",
            "config/vite.config.mjs",
            "src/App.vue",
            "--quiet",
        ])
        .output()
        .unwrap();

    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    assert!(!output.status.success());
    assert!(
        stderr.contains("Configured Corsa executable does not exist"),
        "{stderr}"
    );
    assert!(stderr.contains("__missing_configured_corsa__"), "{stderr}");
    assert!(
        stderr.contains("config/__missing_configured_corsa__"),
        "{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_respects_configured_template_syntax_quirks() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "configured-template-syntax-quirks",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
defineProps<{
  test: string
}>()
</script>

<template>
  <div />
</template>
"#,
        )],
    );
    std::fs::write(
        project_root.join("vite.config.mjs"),
        vite_config::source(
            r#"{
  "compiler": {
    "templateSyntax": "quirks"
  }
}"#,
        ),
    )
    .unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", "src/App.vue", "--format", "json"])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"], 0,
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn lint_type_aware_rules_respect_configured_corsa_path() {
    let project_root = create_cli_project(
        "lint-configured-corsa-path",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
async function loadData(): Promise<number> {
  return 1
}

loadData()
</script>
"#,
        )],
    );
    let missing_corsa = project_root.join("__missing_lint_corsa__");
    std::fs::write(
        project_root.join("vite.config.mjs"),
        vite_config::source(
            cstr!(
                r#"{{
  "typeChecker": {{
    "corsaPath": "{}"
  }}
}}"#,
                missing_corsa.display()
            )
            .as_str()
            .as_bytes(),
        ),
    )
    .unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .args([
            "lint",
            "--preset",
            "opinionated",
            "--type-aware",
            "--help-level",
            "none",
            "src/App.vue",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    assert_eq!(output.status.code(), Some(1), "{stdout}");
    assert!(
        stdout.contains("Configured Corsa executable does not exist"),
        "{stdout}"
    );
    assert!(stdout.contains("__missing_lint_corsa__"), "{stdout}");
    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn lint_json_output_is_valid_when_error_exit_runs() {
    let project_root = create_cli_project(
        "lint-json-error-exit",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
const items = [1, 2]
</script>

<template>
  <div v-for="item in items">{{ item }}</div>
</template>
"#,
        )],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .args([
            "lint",
            "--format",
            "json",
            "--help-level",
            "none",
            "src/App.vue",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    assert_eq!(output.status.code(), Some(1), "{stderr}");
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });
    let files = json
        .as_array()
        .expect("lint JSON output should be an array");
    assert_eq!(files.len(), 1, "{stdout}");
    assert_eq!(files[0]["errorCount"], 1, "{stdout}");

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_rejects_unsupported_corsa_server_count() {
    let project_root = create_cli_project(
        "unsupported-corsa-servers",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
const count = 1;
</script>
"#,
        )],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .args(["check", "src/App.vue", "--quiet", "--servers", "64"])
        .output()
        .unwrap();

    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    assert_eq!(output.status.code(), Some(2));
    assert!(
        stderr.contains("typeChecker.servers=64 exceeds the supported maximum"),
        "{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn lint_cross_file_reports_ssr_browser_api_risk() {
    let project_root = create_cli_project(
        "cross-file-ssr-browser-api",
        &[
            (
                "src/App.vue",
                r#"<script setup lang="ts">
import BrowserBadge from './BrowserBadge.vue'
</script>

<template>
  <BrowserBadge />
</template>
"#,
            ),
            (
                "src/BrowserBadge.vue",
                r#"<template>
  <span>{{ window.innerWidth }}</span>
</template>
"#,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .args(["lint", "--cross-file", "--help-level", "none", "src"])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    assert!(
        stdout.contains("vize:croquis/cf/browser-api-ssr"),
        "{stdout}"
    );
    assert!(stdout.contains("window"), "{stdout}");

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_json_reports_broken_sfc_parse_errors_without_secondary_noise() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "json-broken-sfc",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
const count =
</script>

<template>
  <div>{{ count }}</div>
</template>
"#,
        )],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap();
    assert_eq!(output.status.code(), Some(1));
    assert_eq!(json["errorCount"], 1);
    assert_eq!(
        json["files"][0]["diagnostics"],
        serde_json::json!(["error:3:1 [TS1109] Expression expected."])
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_define_emits_quoted_colon_key_accepts_valid_payload_and_reports_invalid_payload() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "define-emits-quoted-colon-key",
        &[
            (
                "src/Good.vue",
                r#"<script setup lang="ts">
const emit = defineEmits<{
  "update:open": [value: boolean]
}>()

emit("update:open", true)
</script>
"#,
            ),
            (
                "src/Bad.vue",
                r#"<script setup lang="ts">
const emit = defineEmits<{
  "update:open": [value: boolean]
}>()

emit("update:open", "bad")
</script>
"#,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });
    let files = json["files"].as_array().unwrap();
    let diagnostics: Vec<_> = files
        .iter()
        .flat_map(|file| file["diagnostics"].as_array().unwrap().iter())
        .filter_map(|diagnostic| diagnostic.as_str())
        .collect();
    let bad_file = files
        .iter()
        .find(|file| file["file"] == "src/Bad.vue")
        .expect("Bad.vue should be present");
    let good_file = files
        .iter()
        .find(|file| file["file"] == "src/Good.vue")
        .expect("Good.vue should be present");

    assert_eq!(output.status.code(), Some(1), "stderr:\n{stderr}");
    assert_eq!(json["errorCount"], 1, "diagnostics: {diagnostics:#?}");
    assert_eq!(bad_file["diagnostics"].as_array().unwrap().len(), 1);
    assert_eq!(good_file["diagnostics"].as_array().unwrap().len(), 0);
    assert!(
        diagnostics
            .iter()
            .any(|diagnostic| diagnostic.contains("[TS2345]")
                && diagnostic.contains("string")
                && diagnostic.contains("boolean")),
        "expected invalid payload diagnostic, got: {diagnostics:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[cfg(unix)]
#[test]
fn check_socket_json_preserves_json_output_contract() {
    use std::os::unix::net::UnixListener;

    let project_root = create_cli_project(
        "socket-json",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
const count: string = 0;
</script>
"#,
        )],
    );
    std::fs::write(
        project_root.join("src/plain.ts"),
        "export const plain: number = 1;\n",
    )
    .unwrap();
    let socket_path = std::path::PathBuf::from(
        cstr!("/tmp/vize-check-{}-socket-json.sock", std::process::id()).as_str(),
    );
    let _ = std::fs::remove_file(&socket_path);
    let listener = UnixListener::bind(&socket_path).unwrap();
    let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut line = std::string::String::new();
        std::io::BufReader::new(stream.try_clone().unwrap())
            .read_line(&mut line)
            .unwrap();
        let request: serde_json::Value = serde_json::from_str(&line).unwrap();
        assert_eq!(request["method"], "check-project");
        let files = request["params"]["files"].as_array().unwrap();
        assert_eq!(files.len(), 2);
        assert!(
            files
                .iter()
                .any(|file| file["uri"].as_str().unwrap().ends_with("plain.ts"))
        );
        let file = files
            .iter()
            .find(|file| file["uri"].as_str().unwrap().ends_with("App.vue"))
            .unwrap()["uri"]
            .clone();

        let response = serde_json::json!({
            "jsonrpc": "2.0",
            "id": request["id"],
            "result": {
                "diagnostics": [
                    {
                        "file": file,
                        "message": "Type 'number' is not assignable to type 'string'.",
                        "severity": "error",
                        "line": 2,
                        "column": 7,
                        "code": "TS2322"
                    },
                    {
                        "file": file,
                        "message": "Unused binding.",
                        "severity": "warning",
                        "line": 2,
                        "column": 7,
                        "code": null
                    }
                ],
                "errorCount": 1,
                "warningCount": 1,
                "fileCount": 2
            }
        });
        writeln!(stream, "{response}").unwrap();
    });

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .args([
            "check",
            "src",
            "--socket",
            socket_path.to_str().unwrap(),
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    server.join().unwrap();
    let _ = std::fs::remove_file(&socket_path);
    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap();

    assert_eq!(output.status.code(), Some(1));
    assert_eq!(json["errorCount"], 1);
    assert_eq!(json["warningCount"], 1);
    assert_eq!(json["fileCount"], 2);
    assert_eq!(json["files"].as_array().unwrap().len(), 2);
    assert_eq!(json["files"][0]["file"], "src/App.vue");
    assert!(json["files"][0].get("virtualTs").is_none(), "{json:#}");
    assert_eq!(
        json["files"][0]["diagnostics"],
        serde_json::json!([
            "error:2:7 [TS2322] Type 'number' is not assignable to type 'string'.",
            "warning:2:7 Unused binding."
        ])
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[cfg(unix)]
#[test]
fn check_socket_show_virtual_ts_includes_shared_helpers() {
    use std::os::unix::net::UnixListener;

    let project_root = create_cli_project(
        "socket-show-virtual-ts-helpers",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
const count = 0;
</script>
"#,
        )],
    );
    let socket_path = std::path::PathBuf::from(
        cstr!(
            "/tmp/vize-check-{}-show-virtual-ts-helpers.sock",
            std::process::id()
        )
        .as_str(),
    );
    let _ = std::fs::remove_file(&socket_path);
    let listener = UnixListener::bind(&socket_path).unwrap();
    let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut line = std::string::String::new();
        std::io::BufReader::new(stream.try_clone().unwrap())
            .read_line(&mut line)
            .unwrap();
        let request: serde_json::Value = serde_json::from_str(&line).unwrap();

        let response = serde_json::json!({
            "jsonrpc": "2.0",
            "id": request["id"],
            "result": {
                "diagnostics": [],
                "virtualTs": "const count = 0;",
                "errorCount": 0
            }
        });
        writeln!(stream, "{response}").unwrap();
    });

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .args([
            "check",
            "src",
            "--socket",
            socket_path.to_str().unwrap(),
            "--show-virtual-ts",
        ])
        .output()
        .unwrap();

    server.join().unwrap();
    let _ = std::fs::remove_file(&socket_path);
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();

    assert!(
        stderr.contains(vize_canon::virtual_ts::SHARED_PREAMBLE_FILE_NAME),
        "expected shared helpers header in --show-virtual-ts output, got:\n{stderr}"
    );
    assert!(
        stderr.contains("declare function __vize_defineProps"),
        "expected shared helpers content in --show-virtual-ts output, got:\n{stderr}"
    );
    assert!(
        stderr.contains("const count = 0;"),
        "expected per-file virtual TS in --show-virtual-ts output, got:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_can_emit_declarations() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "emit-declarations",
        &[
            (
                "src/App.vue",
                r#"<script lang="ts">
export interface PublicProps {
  count: number
}
</script>

<script setup lang="ts">
const props = defineProps<PublicProps>()
</script>

<template>
  <div>{{ props.count }}</div>
</template>
"#,
            ),
            (
                "src/index.ts",
                r#"export { default as App } from './App.vue'
"#,
            ),
        ],
    );
    let declaration_dir = project_root.join("types");

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            ".",
            "--format",
            "json",
            "--declaration",
            "--declaration-dir",
            "types",
        ])
        .output()
        .unwrap();
    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap();
    let declarations = collect_declaration_snapshot(&declaration_dir);
    let snapshot = serde_json::json!({
        "status": output.status.code(),
        "errorCount": json["errorCount"],
        "declarations": json["declarations"],
        "files": declarations,
    });
    insta::with_settings!({
        snapshot_path => "snapshots"
    }, {
        insta::assert_snapshot!(
            "check_can_emit_declarations_slot_reexport",
            serde_json::to_string_pretty(&snapshot).unwrap()
        );
    });

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_json_reports_nuxt_auto_imports_and_preserves_builtin_components() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "nuxt-auto-imports",
        &[
            ("nuxt.config.ts", "export default {}\n"),
            (
                "app.vue",
                r#"<script setup lang="ts">
const count = 'oops'
</script>

<template>
  <AutoCard :count="count" />
  <NuxtLink to="/">Home</NuxtLink>
  <ClientOnly>
    {{ useCounter().count.toUpperCase() }}
  </ClientOnly>
</template>
"#,
            ),
            (
                "components/AutoCard.vue",
                r#"<script setup lang="ts">
defineProps<{
  count: number
}>()
</script>

<template>
  <div>{{ count }}</div>
</template>
"#,
            ),
            (
                "app/composables/counter.ts",
                r#"export function useCounter(): { count: number } {
  return { count: 1 }
}
"#,
            ),
        ],
    );
    std::fs::create_dir_all(project_root.join(".nuxt")).unwrap();
    std::fs::write(
        project_root.join(".nuxt/components.d.ts"),
        r#"declare module 'vue' {
  export interface GlobalComponents {
    AutoCard: typeof import('../components/AutoCard.vue')['default']
  }
}
export {}
"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join(".nuxt/imports.d.ts"),
        r#"export { useCounter } from '../app/composables/counter';
"#,
    )
    .unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap();
    let diagnostics = json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| file["diagnostics"].as_array().unwrap().iter())
        .filter_map(|diagnostic| diagnostic.as_str())
        .collect::<Vec<_>>();

    assert_eq!(output.status.code(), Some(1));
    assert!(
        diagnostics
            .iter()
            .any(|diagnostic| diagnostic.contains("[TS2322]") && diagnostic.contains("number")),
        "expected AutoCard prop type error, got: {diagnostics:#?}"
    );
    assert!(
        diagnostics
            .iter()
            .any(|diagnostic| diagnostic.contains("[TS2339]") && diagnostic.contains("toUpperCase")),
        "expected typed Nuxt auto-import composable error, got: {diagnostics:#?}"
    );
    assert!(
        diagnostics.iter().all(|diagnostic| {
            !diagnostic.contains("NuxtLink") && !diagnostic.contains("ClientOnly")
        }),
        "Nuxt built-in components should not produce diagnostics: {diagnostics:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_project_global_components_are_typed_from_ambient_dts() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "global-components-ambient-dts",
        &[
            (
                "src/GlobalComponent.vue",
                r#"<template>
  <div></div>
</template>

<script setup lang="ts">
defineProps<{
  thisWantsString?: string
}>()

defineEmits<{
  someEvent: [eventArg: string]
}>()
</script>
"#,
            ),
            (
                "src/UserComponent.vue",
                r#"<template>
  <GlobalComponent thisWantsString="ok" />
  <GlobalComponent @someEvent="eventHandler" />
</template>

<script setup lang="ts">
function eventHandler(eventArg: string) {
  console.log(eventArg)
}
</script>
"#,
            ),
            (
                "src/components.d.mts",
                r#"import "vue";

declare module "vue" {
  export interface GlobalComponents {
    GlobalComponent: typeof import("./GlobalComponent.vue")["default"]
  }
}

export {};
"#,
            ),
            (
                "tsconfig.json",
                r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true
  },
  "include": ["src/**/*"]
}
"#,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", ".", "--format", "json", "--no-config"])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });
    let diagnostics = json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| file["diagnostics"].as_array().unwrap().iter())
        .filter_map(|diagnostic| diagnostic.as_str())
        .collect::<Vec<_>>();

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert!(
        diagnostics
            .iter()
            .all(|diagnostic| !diagnostic.contains("Cannot find name 'GlobalComponent'")),
        "GlobalComponent should be recognized from ambient declarations, got: {diagnostics:#?}"
    );
    assert!(
        diagnostics
            .iter()
            .all(|diagnostic| !diagnostic.contains("unknown")),
        "global component event payload should be typed, got: {diagnostics:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_node_modules_global_components_are_typed_from_reference_types() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "global-components-node-modules-types",
        &[(
            "src/UserComponent.vue",
            r#"<template>
  <QBtn :disable="'string'" />
  <QBtn @click="clickHandler" />
</template>

<script setup lang="ts">
/// <reference types="quasar" />

function clickHandler(event: Event) {
  console.log(event)
}
</script>
"#,
        )],
    );
    let quasar_dir = project_root.join("node_modules/quasar");
    std::fs::create_dir_all(quasar_dir.join("dist/types")).unwrap();
    std::fs::write(
        quasar_dir.join("package.json"),
        r#"{
  "name": "quasar",
  "version": "0.0.0-test",
  "typings": "dist/types/index.d.ts"
}
"#,
    )
    .unwrap();
    std::fs::write(
        quasar_dir.join("dist/types/index.d.ts"),
        r#"export interface QBtnProps {
  disable?: boolean | undefined;
  onClick?: (event: Event) => void;
}

export type GlobalComponentConstructor<Props> = {
  new (): { $props: Props };
};

interface _GlobalComponents {
  QBtn: GlobalComponentConstructor<QBtnProps>;
}

declare module "vue" {
  interface GlobalComponents extends _GlobalComponents {}
}

export const QBtn: GlobalComponentConstructor<QBtnProps>;
"#,
    )
    .unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "src/UserComponent.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
            "--no-config",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });
    let diagnostics = json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| file["diagnostics"].as_array().unwrap().iter())
        .filter_map(|diagnostic| diagnostic.as_str())
        .collect::<Vec<_>>();

    assert_eq!(
        output.status.code(),
        Some(1),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert!(
        diagnostics
            .iter()
            .any(|diagnostic| diagnostic.contains("[TS2322]") && diagnostic.contains("boolean")),
        "expected QBtn prop type error, got: {diagnostics:#?}"
    );
    assert!(
        diagnostics.iter().all(|diagnostic| {
            !diagnostic.contains("Cannot find name 'QBtn'") && !diagnostic.contains("unknown")
        }),
        "QBtn should be typed from node_modules GlobalComponents, got: {diagnostics:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_nuxt_import_meta_augmentations_do_not_conflict() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "nuxt-import-meta",
        &[
            ("nuxt.config.ts", "export default {}\n"),
            (
                "app.vue",
                r#"<script setup lang="ts">
const side = import.meta.client ? 'client' : 'server'
</script>

<template>
  <div>{{ side }}</div>
</template>
"#,
            ),
        ],
    );
    std::fs::create_dir_all(project_root.join(".nuxt/types")).unwrap();
    std::fs::write(
        project_root.join(".nuxt/types/import-meta.d.ts"),
        r#"export {};

declare global {
  interface ImportMeta {
    client: boolean;
    server: boolean;
    dev: boolean;
    prod: boolean;
    ssr: boolean;
  }
}
"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true
  },
  "include": ["app.vue", ".nuxt/types/**/*.d.ts"]
}"#,
    )
    .unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "app.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });
    let diagnostics = json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| file["diagnostics"].as_array().unwrap().iter())
        .filter_map(|diagnostic| diagnostic.as_str())
        .collect::<Vec<_>>();

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert!(
        diagnostics
            .iter()
            .all(|diagnostic| !diagnostic.contains("[TS2687]")),
        "ImportMeta augmentations should not conflict: {diagnostics:#?}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_explicit_nuxt_file_loads_hidden_declarations_and_project_shims() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "nuxt-hidden-declarations-and-shims",
        &[
            ("nuxt.config.ts", "export default {}\n"),
            (
                "app.vue",
                r#"<script setup lang="ts">
import IconX from "~icons/icons/ic_x"
import "~/assets/styles/main.css"

const ticketSalesEnabled: boolean = import.meta.vfFeatures.ticketSales
</script>

<template>
  <IconX />
  <div>{{ ticketSalesEnabled }}</div>
</template>
"#,
            ),
            ("assets/styles/main.css", "body { color: black; }\n"),
        ],
    );
    std::fs::create_dir_all(project_root.join(".nuxt/types")).unwrap();
    std::fs::write(
        project_root.join(".nuxt/tsconfig.json"),
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true,
    "paths": {
      "~/*": ["../*"]
    }
  },
  "include": ["./nuxt.d.ts", "../app.vue", "../shim.d.ts"]
}"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join(".nuxt/nuxt.d.ts"),
        r#"/// <reference path="types/feature-flags.d.ts" />
export {};
"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join(".nuxt/types/feature-flags.d.ts"),
        r#"export {};

declare global {
  interface ImportMetaFeatureFlags {
    readonly ticketSales: boolean;
  }

  interface ImportMeta {
    readonly vfFeatures: ImportMetaFeatureFlags;
  }
}
"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join("shim.d.ts"),
        r#"declare module "*.css";
declare module "~icons/icons/ic_x";
"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join("tsconfig.json"),
        r#"{
  "extends": "./.nuxt/tsconfig.json"
}"#,
    )
    .unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args([
            "check",
            "app.vue",
            "--tsconfig",
            "tsconfig.json",
            "--format",
            "json",
        ])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });

    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(
        json["errorCount"], 0,
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_declaration_emit_uses_tsconfig_options() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "emit-declarations-tsconfig",
        &[
            (
                "tsconfig.json",
                r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true,
    "declaration": true,
    "declarationDir": "types-from-tsconfig",
    "declarationMap": true
  },
  "include": ["src/**/*"]
}"#,
            ),
            (
                "src/App.vue",
                r#"<script lang="ts">
export interface PublicProps {
  label: string
}
</script>

<script setup lang="ts">
defineProps<PublicProps>()
</script>

<template>
  <button>{{ label }}</button>
</template>
"#,
            ),
            (
                "src/index.ts",
                r#"export { default as App } from './App.vue'
"#,
            ),
        ],
    );
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", ".", "--format", "json", "--declaration"])
        .output()
        .unwrap();
    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    assert_eq!(
        output.status.code(),
        Some(0),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );

    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap();
    let declarations = json["declarations"]
        .as_array()
        .unwrap()
        .iter()
        .map(|path| path.as_str().unwrap())
        .collect::<Vec<_>>();

    assert_eq!(
        declarations,
        vec![
            "types-from-tsconfig/App.vue.d.ts",
            "types-from-tsconfig/__vize_helpers.d.ts",
            "types-from-tsconfig/index.d.ts"
        ]
    );
    assert!(
        project_root
            .join("types-from-tsconfig/App.vue.d.ts")
            .is_file()
    );
    assert!(
        project_root
            .join("types-from-tsconfig/App.vue.d.ts.map")
            .is_file()
    );
    assert!(
        project_root
            .join("types-from-tsconfig/index.d.ts")
            .is_file()
    );
    assert!(
        project_root
            .join("types-from-tsconfig/index.d.ts.map")
            .is_file()
    );
    assert!(!project_root.join("dist/types").exists());

    let app_declaration =
        std::fs::read_to_string(project_root.join("types-from-tsconfig/App.vue.d.ts")).unwrap();
    assert!(app_declaration.contains("export interface PublicProps"));

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn check_json_handles_monorepo_tsconfig_extends_paths_and_excludes() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "monorepo-tsconfig",
        &[
            (
                "tsconfig.base.json",
                r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "paths": {
      "@shared/*": ["packages/shared/src/*"]
    },
    "noEmit": true
  }
}"#,
            ),
            (
                "tsconfig.json",
                r#"{
  "extends": "./tsconfig.base.json",
  "include": [
    "packages/*/src/**/*.ts",
    "packages/*/src/**/*.vue"
  ],
  "exclude": [
    "packages/*/src/generated/**"
  ]
}"#,
            ),
            (
                "packages/app/tsconfig.json",
                r#"{
  "extends": "../../tsconfig.base.json",
  "include": ["src/**/*.ts", "src/**/*.vue"]
}"#,
            ),
            (
                "packages/ui/tsconfig.json",
                r#"{
  "extends": "../../tsconfig.base.json",
  "include": ["src/**/*.ts", "src/**/*.vue"]
}"#,
            ),
            (
                "packages/shared/tsconfig.json",
                r#"{
  "extends": "../../tsconfig.base.json",
  "include": ["src/**/*.ts"]
}"#,
            ),
            (
                "packages/shared/src/contracts.ts",
                r#"export type Label = string
"#,
            ),
            (
                "packages/ui/src/UiButton.vue",
                r#"<script setup lang="ts">
import type { Label } from '@shared/contracts'

defineProps<{
  label: Label
  count: number
}>()
</script>

<template>
  <button>{{ label }} {{ count }}</button>
</template>
"#,
            ),
            (
                "packages/app/src/App.vue",
                r#"<script setup lang="ts">
import UiButton from '../../ui/src/UiButton.vue'
import type { Label } from '@shared/contracts'

const label: Label = 'Save'
const count: number = 'not a number'
</script>

<template>
  <UiButton :label="label" :count="count" />
</template>
"#,
            ),
            (
                "packages/app/src/generated/Bad.vue",
                r#"<script setup lang="ts">
const shouldNotBeChecked: string = 0
</script>
"#,
            ),
        ],
    );

    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", "--format", "json"])
        .output()
        .unwrap();

    let stdout = std::string::String::from_utf8(output.stdout).unwrap();
    let stderr = std::string::String::from_utf8(output.stderr).unwrap();
    let json: serde_json::Value = serde_json::from_str(&stdout).unwrap_or_else(|error| {
        panic!("failed to parse stdout as JSON: {error}\nstdout:\n{stdout}\nstderr:\n{stderr}")
    });
    let diagnostics = json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| file["diagnostics"].as_array().unwrap().iter())
        .filter_map(|diagnostic| diagnostic.as_str())
        .collect::<Vec<_>>();

    assert_eq!(
        output.status.code(),
        Some(1),
        "stdout:\n{stdout}\nstderr:\n{stderr}"
    );
    assert_eq!(json["fileCount"], 3);
    assert!(
        diagnostics
            .iter()
            .any(|diagnostic| diagnostic.contains("[TS2322]") && diagnostic.contains("number")),
        "expected monorepo tsconfig path type error, got: {diagnostics:#?}"
    );
    assert!(
        diagnostics.iter().all(|diagnostic| {
            !diagnostic.contains("Cannot find module")
                && !diagnostic.contains("shouldNotBeChecked")
                && !diagnostic.contains("generated/Bad.vue")
        }),
        "monorepo tsconfig paths/excludes should be respected: {diagnostics:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

fn collect_declaration_snapshot(
    declaration_dir: &Path,
) -> Vec<(std::string::String, std::string::String)> {
    let mut files = Vec::new();
    collect_declaration_snapshot_recursive(declaration_dir, declaration_dir, &mut files);

    files.sort();
    files
}

fn collect_declaration_snapshot_recursive(
    root: &Path,
    current: &Path,
    files: &mut Vec<(std::string::String, std::string::String)>,
) {
    let Ok(entries) = std::fs::read_dir(current) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_declaration_snapshot_recursive(root, &path, files);
            continue;
        }
        if !path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.ends_with(".d.ts"))
        {
            continue;
        }
        files.push((
            relative_path(root, &path),
            std::fs::read_to_string(path).unwrap(),
        ));
    }
}

fn relative_path(root: &Path, file: &Path) -> std::string::String {
    file.strip_prefix(root)
        .map(|path| path.display().to_string())
        .unwrap_or_else(|_| file.display().to_string())
}

fn workspace_root() -> &'static std::path::Path {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(Path::parent)
        .expect("workspace root should exist")
}

fn unique_case_dir(name: &str) -> std::path::PathBuf {
    static NEXT_CASE_ID: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let case_id = NEXT_CASE_ID.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    workspace_root()
        .join("target")
        .join("vize-tests")
        .join("tests")
        .join(cstr!("{name}-{}-{case_id}", std::process::id()).as_str())
}

fn capture_nuxt_computed_membership_process(
    root: &Path,
    name: &str,
    output: &std::process::Output,
) {
    if let Some(artifacts) = std::env::var_os("VIZE_NUXT_MEMBERSHIP_ARTIFACTS") {
        let artifacts = Path::new(&artifacts);
        std::fs::create_dir_all(artifacts).unwrap();
        std::fs::write(artifacts.join(format!("{name}.stdout")), &output.stdout).unwrap();
        std::fs::write(artifacts.join(format!("{name}.stderr")), &output.stderr).unwrap();
        std::fs::write(
            artifacts.join(format!("{name}.status")),
            format!("{:?}\n", output.status),
        )
        .unwrap();
        std::fs::write(artifacts.join(format!("{name}.process.json")), serde_json::to_vec_pretty(&serde_json::json!({"exitCode":output.status.code(),"success":output.status.success(),"cwd":root.to_string_lossy()})).unwrap()).unwrap();
        for source in [
            "tsconfig.json",
            "src/App.vue",
            ".nuxt/nuxt.d.ts",
            ".nuxt/types/imports.d.ts",
        ] {
            if let Ok(bytes) = std::fs::read(root.join(source)) {
                let path = artifacts.join(name).join(source);
                std::fs::create_dir_all(path.parent().unwrap()).unwrap();
                std::fs::write(path, bytes).unwrap();
            }
        }
    }
}

fn assert_stock_nuxt_computed_membership(root: &Path, name: &str, expected: &str) {
    let Some(stock) = std::env::var_os("VIZE_TEST_STOCK_VUE_TSC") else {
        assert!(
            std::env::var_os("VIZE_NUXT_MEMBERSHIP_ARTIFACTS").is_none(),
            "focused qualification requires independent stock vue-tsc"
        );
        return;
    };
    let output = Command::new("node")
        .arg(stock)
        .args(["--noEmit", "--pretty", "false", "-p", "tsconfig.json"])
        .current_dir(root)
        .output()
        .unwrap();
    capture_nuxt_computed_membership_process(root, name, &output);
    assert_eq!(String::from_utf8_lossy(&output.stdout), expected);
    assert_eq!(output.stderr, b"");
    assert_eq!(
        output.status.code(),
        Some(if expected.is_empty() { 0 } else { 2 })
    );
}

fn stock_nuxt_computed_membership_files(root: &Path, name: &str) -> Option<Vec<String>> {
    let Some(stock) = std::env::var_os("VIZE_TEST_STOCK_VUE_TSC") else {
        assert!(
            std::env::var_os("VIZE_NUXT_MEMBERSHIP_ARTIFACTS").is_none(),
            "focused qualification requires stock inventory"
        );
        return None;
    };
    let output = Command::new("node")
        .arg(stock)
        .args([
            "--noEmit",
            "--pretty",
            "false",
            "--listFilesOnly",
            "-p",
            "tsconfig.json",
        ])
        .current_dir(root)
        .output()
        .unwrap();
    capture_nuxt_computed_membership_process(root, name, &output);
    assert_eq!(output.status.code(), Some(0));
    assert_eq!(output.stderr, b"");
    let mut files = String::from_utf8(output.stdout)
        .unwrap()
        .lines()
        .map(str::to_owned)
        .collect::<Vec<_>>();
    files.sort();
    Some(files)
}

fn create_cli_project(name: &str, files: &[(&str, &str)]) -> std::path::PathBuf {
    let project_root = unique_case_dir(name);
    let _ = std::fs::remove_dir_all(&project_root);
    std::fs::create_dir_all(&project_root).unwrap();
    link_workspace_node_modules(&project_root).unwrap();
    std::fs::write(
        project_root.join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true
  },
  "include": ["src/**/*"]
}"#,
    )
    .unwrap();

    for (path, source) in files {
        let file_path = project_root.join(path);
        if let Some(parent) = file_path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(file_path, source).unwrap();
    }

    project_root
}

fn resolve_test_corsa_path() -> Option<String> {
    corsa_requirement::required_or_skip(corsa_path::resolve(workspace_root()))
}

fn link_workspace_node_modules(project_root: &Path) -> std::io::Result<()> {
    let workspace_node_modules = resolve_workspace_node_modules();

    let target = project_root.join("node_modules");
    remove_path_if_exists(&target)?;
    std::fs::create_dir_all(&target)?;

    if let Some(ref workspace_node_modules) = workspace_node_modules {
        link_or_stub_package(workspace_node_modules, &target, "vue", write_test_vue_stub)?;
        link_or_stub_package(
            workspace_node_modules,
            &target,
            "vite",
            write_test_vite_stub,
        )?;

        if let Some(vue_namespace) = resolve_test_vue_runtime_namespace(workspace_node_modules) {
            symlink_path(&vue_namespace, &target.join("@vue"))?;
        } else {
            write_test_vue_runtime_dom_stub(&target)?;
        }
    } else {
        write_test_vue_stub(&target)?;
        write_test_vite_stub(&target)?;
    }

    if let Some(corsa_path) = resolve_test_corsa_path() {
        let source = std::path::PathBuf::from(corsa_path);
        if source.exists() {
            let file_name = source.file_name().ok_or_else(|| {
                std::io::Error::new(
                    std::io::ErrorKind::InvalidInput,
                    "invalid corsa binary path",
                )
            })?;
            if !is_node_modules_bin_wrapper(&source) {
                symlink_path(
                    &source,
                    &target
                        .join("@typescript")
                        .join(&*cstr!("typescript-{}", platform_suffix()))
                        .join("lib")
                        .join(if cfg!(windows) { "tsc.exe" } else { "tsc" }),
                )?;
            }
            symlink_path(&source, &target.join(".bin").join(file_name))?;
        }
    }

    Ok(())
}

fn resolve_test_vue_runtime_namespace(workspace_node_modules: &Path) -> Option<std::path::PathBuf> {
    let vue_source = workspace_node_modules.join("vue");
    let adjacent = resolve_adjacent_vue_namespace(&vue_source);
    let ancestor = {
        let path = workspace_node_modules.join("@vue");
        path.exists().then_some(path)
    };

    adjacent
        .filter(|path| is_vue_runtime_namespace(path))
        .or_else(|| ancestor.filter(|path| is_vue_runtime_namespace(path)))
}

fn resolve_adjacent_vue_namespace(vue_source: &Path) -> Option<std::path::PathBuf> {
    let mut candidates = Vec::new();

    if let Some(parent) = vue_source.parent() {
        candidates.push(parent.join("@vue"));
    }

    if let Ok(real_vue_source) = std::fs::canonicalize(vue_source)
        && let Some(parent) = real_vue_source.parent()
    {
        candidates.push(parent.join("@vue"));
    }

    candidates
        .into_iter()
        .find(|candidate| candidate.exists() && is_vue_runtime_namespace(candidate))
}

fn is_vue_runtime_namespace(path: &Path) -> bool {
    path.join("runtime-dom").exists() || path.join("runtime-core").exists()
}

fn remove_path_if_exists(path: &Path) -> std::io::Result<()> {
    if path.is_symlink() || path.is_file() {
        std::fs::remove_file(path)?;
    } else if path.exists() {
        std::fs::remove_dir_all(path)?;
    }
    Ok(())
}

fn is_node_modules_bin_wrapper(path: &Path) -> bool {
    path.parent()
        .and_then(|parent| parent.file_name())
        .and_then(|name| name.to_str())
        == Some(".bin")
}

fn link_or_stub_package(
    workspace_node_modules: &Path,
    target: &Path,
    package: &str,
    stub_writer: fn(&Path) -> std::io::Result<()>,
) -> std::io::Result<()> {
    let source = workspace_node_modules.join(package);
    if source.exists() {
        let link_source = package_link_source(&source, package);
        symlink_path(&link_source, &target.join(package))
    } else {
        stub_writer(target)
    }
}

fn package_link_source(source: &Path, package: &str) -> std::path::PathBuf {
    if package == "vue" {
        canonicalize_non_verbatim(source)
    } else {
        source.to_path_buf()
    }
}

fn resolve_workspace_node_modules() -> Option<std::path::PathBuf> {
    let override_path = std::env::var_os("VIZE_TEST_WORKSPACE_NODE_MODULES");
    if let Some(override_path) = override_path {
        let override_path = std::path::PathBuf::from(override_path);
        if override_path.as_os_str() == "__none__" {
            return None;
        }
        return override_path.exists().then_some(override_path);
    }

    let workspace_node_modules = workspace_root().join("node_modules");
    workspace_node_modules
        .exists()
        .then_some(workspace_node_modules)
}

fn symlink_path(source: &Path, target: &Path) -> std::io::Result<()> {
    remove_path_if_exists(target)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }

    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(source, target)
    }
    #[cfg(windows)]
    {
        let metadata = std::fs::metadata(source)?;
        if metadata.is_dir() {
            std::os::windows::fs::symlink_dir(source, target)
        } else {
            std::os::windows::fs::symlink_file(source, target)
        }
    }
}
