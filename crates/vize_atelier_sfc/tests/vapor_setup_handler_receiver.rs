//! Inline Vapor handlers call setup bindings through the raw state in development (#14720).

use vize_atelier_core::{CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher};
use vize_atelier_sfc::{
    SfcCompileOptions, SfcParseOptions, SfcScriptOutputMode, TemplateCompileOptions,
    compile_sfc_for_adapter, parse_sfc,
};
use vize_carton::String;

const PROBE: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/vapor-receiver-14720/Probe.vue.txt"
);

const SCOPE_PROBE: &str = r#"<script setup vapor>
import { ref } from 'vue'
const probe = function () {}
const handlerRef = ref(probe)
const callbacks = [probe]
const { callback: propCallback } = defineProps({ callback: Function })
const Widget = {}
</script>
<template>
  <button @click="probe?.($event); handlerRef($event)">statements</button>
  <Widget @some-event="probe($event)"/>
  <button v-for="probe in callbacks" @click="probe($event)">loop</button>
  <Widget v-slot="{ probe }"><button @click="probe($event)">slot</button></Widget>
  <button @click="propCallback($event)">prop</button>
</template>
"#;

const OPTIONS_PROBE: &str = r#"<script>
export default {
  methods: {
    probe() { return this.$attrs }
  }
}
</script>
<template><button @click="probe()">go</button></template>
"#;

fn compile(source: &str, is_prod: bool) -> String {
    let descriptor = parse_sfc(
        source,
        SfcParseOptions {
            filename: "Probe.vue".into(),
            ..Default::default()
        },
    )
    .expect("parse");
    let result = compile_sfc_for_adapter(
        &descriptor,
        SfcCompileOptions {
            template: TemplateCompileOptions {
                vapor: true,
                is_prod,
                ..Default::default()
            },
            vapor: true,
            ..Default::default()
        },
        TemplateSyntaxMode::Standard,
        CustomElementMatcher::default(),
        CodegenOptions::default(),
        if is_prod {
            SfcScriptOutputMode::InlineTemplate
        } else {
            SfcScriptOutputMode::SeparateTemplate
        },
    )
    .expect("compile");
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    result.code
}

fn render_lines(output: &str) -> Vec<&str> {
    output
        .lines()
        .skip_while(|line| !line.starts_with("function render("))
        .scan(false, |finished, line| {
            if *finished {
                return None;
            }
            *finished = line == "}";
            Some(line)
        })
        .collect()
}

#[test]
fn vapor_dev_calls_the_setup_function_with_its_setup_state_as_receiver() {
    let dev = compile(PROBE, false);
    // Exact lowered render for the reporter's authored input. Vue 3.6.0-rc.19
    // also calls `$setup.probe()`; Vize keeps its inline wrapper and adds a
    // default receiver for older runtimes.
    let expected = include_str!(
        "../../../tests/_fixtures/differential/compiler/vapor-receiver-14720/render.expected.txt"
    );
    assert_eq!(render_lines(&dev).join("\n"), expected.trim_end());
}

#[test]
fn production_and_options_api_keep_the_context_receiver() {
    for (source, is_prod) in [(PROBE, true), (OPTIONS_PROBE, false)] {
        let code = compile(source, is_prod);
        assert_eq!(
            render_lines(&code),
            [
                "function render(_ctx, $props, $emit, $attrs, $slots) {",
                "  const n0 = t0()",
                r#"  _on(n0, "click", $event => (_ctx.probe()))"#,
                "  return n0",
                "}",
            ]
        );
    }
}

#[test]
fn handler_references_and_authored_callbacks_use_raw_setup_dispatch() {
    let source = r#"<script setup vapor>
const probe = (event) => event
</script>
<template>
  <button @click="probe">reference</button>
  <button @click="(e) => probe(e)">callback</button>
</template>
"#;
    let code = compile(source, false);
    assert_eq!(
        render_lines(&code),
        [
            "function render(_ctx, $props, $emit, $attrs, $slots, $setup = _ctx) {",
            "  const n0 = t0()",
            "  const n1 = t1()",
            r#"  _on(n0, "click", e => $setup.probe(e))"#,
            r#"  _on(n1, "click", (e) => $setup.probe(e))"#,
            "  return [n0, n1]",
            "}",
        ]
    );
}

#[test]
fn inline_handler_receivers_respect_template_and_statement_scopes() {
    let dev = compile(SCOPE_PROBE, false);
    let event_lines: Vec<_> = render_lines(&dev)
        .into_iter()
        .filter(|line| {
            line.trim_start().starts_with("_on(")
                || line.starts_with("$setup.")
                || line.starts_with("const $setup ")
                || line
                    .trim_start()
                    .starts_with("const n1 = _createComponentWithFallback")
        })
        .collect();
    assert_eq!(
        event_lines,
        [
            "  const n1 = _createComponentWithFallback(_component_Widget, { onSomeEvent: () => ($event => ($setup.probe($event))) }, null, false)",
            r#"    _on(n4, "click", $event => (_for_item0.value($event)))"#,
            r#"      _on(n5, "click", $event => (_slotProps0.probe($event)))"#,
            r#"  _on(n0, "click", $event => {"#,
            "$setup.probe?.($event); $setup.handlerRef($event)",
            r#"  _on(n7, "click", $event => ($props.callback($event)))"#,
        ]
    );
}

#[test]
fn receiver_parameter_does_not_shadow_an_authored_setup_name() {
    let source = r#"<script setup vapor>
const $setup = 42
const $setup_ = 24
const probe = (value) => value
</script>
<template>
  <button @click="const value = $setup; probe(value)">go</button>
</template>
"#;
    let dev = compile(source, false);
    assert_eq!(
        render_lines(&dev),
        [
            "function render(_ctx, $props, $emit, $attrs, $slots, $setup__ = _ctx) {",
            "  const n0 = t0()",
            r#"  _on(n0, "click", $event => {"#,
            "const value = $setup; $setup__.probe(value)",
            "})",
            "  return n0",
            "}",
        ]
    );
}

#[test]
fn mounted_vapor_handler_uses_the_raw_receiver_on_rc19_and_keeps_rc17_compatibility() {
    use std::{
        io::Write,
        path::Path,
        process::{Command, Stdio},
    };

    let Some(current) = std::env::var_os("VIZE_RECEIVER_VAPOR_RUNTIME") else {
        eprintln!("Set VIZE_RECEIVER_VAPOR_RUNTIME to also run the mounted receiver check.");
        return;
    };
    let fallback =
        std::env::var_os("VIZE_RECEIVER_VAPOR_OLD_RUNTIME").expect("Vue rc.17 runtime path");
    let dom = std::env::var_os("VIZE_RECEIVER_VAPOR_DOM").expect("happy-dom entry path");
    let helper = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/compiler/vapor-receiver-14720/runtime.mjs");
    let modules = serde_json::to_vec(&serde_json::json!({
        "dev": compile(PROBE, false),
        "prod": compile(PROBE, true),
    }))
    .expect("serialize complete untouched generated modules");
    for (path, version) in [(current, "3.6.0-rc.19"), (fallback, "3.6.0-rc.17")] {
        let mut child = Command::new("node")
            .args([
                helper.as_os_str(),
                path.as_os_str(),
                version.as_ref(),
                dom.as_os_str(),
            ])
            .stdin(Stdio::piped())
            .spawn()
            .expect("launch mounted check");
        child
            .stdin
            .take()
            .expect("piped stdin")
            .write_all(&modules)
            .expect("pass generated modules");
        assert!(child.wait().expect("wait for Node").success(), "{version}");
    }
}
