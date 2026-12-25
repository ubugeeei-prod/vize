use super::{Command, create_cli_project, resolve_test_corsa_path};

// vue-vben-admin `examples/count-to`: spreading a deeply unwrapped `reactive()`
// object fails in plain TypeScript too, so report its diagnostic on the tag.
const TYPES: &str = r#"type Css = { [key: string]: string | number | undefined }
export type StyleValue = false | null | undefined | string | Css | Array<StyleValue>
export type TransitionPresets = 'easeInSine' | 'easeOutQuart' | 'easeOutExpo'
export interface CountToProps {
  startVal?: number; endVal: number
  transition?: [number, number, number, number] | ((n: number) => number) | TransitionPresets
  mainStyle?: StyleValue; decimalStyle?: StyleValue; prefixStyle?: StyleValue; suffixStyle?: StyleValue
}
// The shape of Vue's `UnwrapNestedRefs` that makes the spread deep.
type Unwrap<T> = T extends Function ? T : T extends object ? { [K in keyof T]: Unwrap<T[K]> } : T
export declare function reactive<T extends object>(value: T): Unwrap<T>
"#;

const CHILD: &str = r#"<script setup lang="ts">
import type { CountToProps } from './types'
const props = defineProps<CountToProps>()
defineEmits(['started'])
</script>

<template><div :style="props.mainStyle">{{ props.endVal }}</div></template>
"#;

const APP: &str = r#"<script setup lang="ts">
import CountTo from './CountTo.vue'
import { reactive, type CountToProps, type TransitionPresets } from './types'
const props = reactive<CountToProps & { transition: TransitionPresets }>({ endVal: 1, transition: 'easeOutQuart' })
function onStarted() {}
</script>

<template>
  <div><CountTo v-bind="props" @started="onStarted" /></div>
</template>
"#;

/// The depth comes from Vue's own component and ref types, so use the frozen
/// Playground Vue rather than the stub.
fn link_playground_vue(project_root: &std::path::Path) {
    let vue = super::workspace_root().join("playground/node_modules/vue");
    super::symlink_path(
        &vue.canonicalize()
            .expect("the depth check requires frozen Playground Vue"),
        &project_root.join("node_modules/vue"),
    )
    .unwrap();
}

#[test]
fn deep_spread_instantiation_is_reported_on_the_component_tag() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "spread-instantiation-depth",
        &[
            ("src/types.ts", TYPES),
            ("src/CountTo.vue", CHILD),
            ("src/App.vue", APP),
        ],
    );
    link_playground_vue(&project_root);
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", &corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();
    // Run the equivalent call after Vize so this control cannot affect the SFC.
    let control = r#"import { reactive, type CountToProps, type TransitionPresets } from './types'
const props = reactive<CountToProps & { transition: TransitionPresets }>({ endVal: 1, transition: 'easeOutQuart' })
declare function check(props: CountToProps): void
check({ ...props })
"#;
    std::fs::write(project_root.join("src/control.ts"), control).unwrap();
    let native = Command::new(&corsa_path)
        .current_dir(&project_root)
        .args(["--pretty", "false", "-p", "tsconfig.json"])
        .output()
        .unwrap();
    let _ = std::fs::remove_dir_all(&project_root);
    let exit = davinci_test_support::native_exit::diagnostic_exit(corsa_path.as_ref()).unwrap();
    let (code, message) = match exit {
        1 => (
            2589,
            "Type instantiation is excessively deep and possibly infinite.",
        ),
        2 => (
            5114,
            "Instantiations of type 'Unwrap' appear infinitely circular.",
        ),
        _ => unreachable!(),
    };
    assert_eq!(native.status.code(), Some(exit));
    assert!(native.stderr.is_empty());
    assert_eq!(
        String::from_utf8(native.stdout).unwrap(),
        format!("src/control.ts(4,1): error TS{code}: {message}\n")
    );
    assert_eq!(output.status.code(), Some(1), "{output:?}");
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    let diagnostics: Vec<_> = json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| file["diagnostics"].as_array().unwrap().clone())
        .collect();
    assert_eq!(
        diagnostics,
        [serde_json::json!(format!(
            "error:9:9 [TS{code}] {message} (source: <div><CountTo v-bind=\"props\" @started=\"onStarted\" /></div>)"
        ))]
    );
}

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            "../../../../tests/_fixtures/differential/typechecker/spread-generic-instantiation/",
            $file,
            ".txt"
        ))
    };
}

// The same deep spread onto a generic component: vue-tsc reports only the wrong
// value, because the component call infers the type parameter instead of
// comparing the spread with its constraint.
#[test]
fn a_spread_onto_a_generic_component_reports_only_its_wrong_value() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "spread-generic-instantiation",
        &[
            ("src/types.ts", fixture!("types.ts")),
            ("src/CountTo.vue", fixture!("CountTo.vue")),
            ("src/App.vue", fixture!("App.vue")),
        ],
    );
    link_playground_vue(&project_root);
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", &corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();
    let _ = std::fs::remove_dir_all(&project_root);
    assert_eq!(output.status.code(), Some(1), "{output:?}");
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    // The message shortens the props type differently in 7.0 and 7.1.
    let diagnostics: Vec<_> = json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| file["diagnostics"].as_array().unwrap())
        .map(|diagnostic| diagnostic.as_str().unwrap().split(']').next().unwrap())
        .collect();
    assert_eq!(diagnostics, ["error:11:4 [TS2345"], "{json:#}");
}
