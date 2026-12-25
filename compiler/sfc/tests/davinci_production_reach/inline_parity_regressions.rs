//! Inline production compiles must retain transform-time scope and helper order.

use sha2::{Digest, Sha256};
use vize_compiler_sfc::dom_differential::shapes::{Shape, compile};
use vize_compiler_sfc::{SfcParseOptions, parse_sfc};
use vize_shared_lib::profiler::global_profiler;

#[test]
fn inline_scope_and_helper_order_match_shipped_compiler() {
    let _guard = crate::PROFILER_TEST_LOCK.lock().unwrap();
    assert_inline_parity(
        "for-value-shadow.vue",
        r#"<script setup lang="ts">
const props = defineProps<{ version: string }>()
const visibleDeps = [['dep', '1.0.0']]
</script>
<template><ul><li v-for="[dep, version] in visibleDeps" :key="dep"><LinkBase :to="dep">{{ version }}</LinkBase></li></ul></template>"#,
    );
    assert_inline_parity(
        "model-before-for.vue",
        r#"<script setup lang="ts">
import { ref } from 'vue'
let activeTab = ref('a')
const tabs = ['a', 'b']
</script>
<template><select v-model="activeTab"><option v-for="tab in tabs" :key="tab">{{ tab }}</option></select></template>"#,
    );
    assert_inline_parity(
        "transition-slot-before-for.vue",
        r#"<script setup lang="ts">
import { ref } from 'vue'
let label = ref('ready')
const items = [1, 2]
</script>
<template><PageWithHeader><div v-if="items.length">{{ label }}<TransitionGroup><div v-for="item in items" :key="item">{{ item }}</div></TransitionGroup></div><template #footer><Transition><div v-show="items.length">{{ label }}</div></Transition></template></PageWithHeader></template>"#,
    );
    assert_inline_parity(
        "loop-callback-unref.vue",
        r#"<script setup lang="ts">
import { getKey } from './key'
const items = [{ id: 1 }]
</script>
<template><div><template v-for="item in items" :key="getKey(item)"><span>{{ getKey(item) }}</span></template></div></template>"#,
    );
    assert_inline_parity(
        "show-before-loop.vue",
        r#"<script setup lang="ts">
import { shown } from './shown'
const items = [1, 2]
</script>
<template><Transition><div v-show="shown"><span v-for="item in items" :key="item">{{ item }}</span></div></Transition></template>"#,
    );
    assert_inline_parity(
        "runtime-directive-before-loop.vue",
        r#"<script setup lang="ts">
import { options } from './options'
const items = [1, 2]
</script>
<template><div v-draggable="options"><TransitionGroup><span v-for="item in items" :key="item">{{ item }}</span></TransitionGroup></div></template>"#,
    );
}

#[test]
fn typed_slot_handlers_keep_the_current_scope_and_outside_cache() {
    let _guard = crate::PROFILER_TEST_LOCK.lock().unwrap();
    let fixture: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../tests/_fixtures/differential/compiler/typed-slot-handler-scope-8142/cases.json"
    ))
    .expect("whole independent typed scope controls");
    let cases = fixture["cases"]
        .as_array()
        .expect("complete six authored controls");
    assert_eq!(cases.len(), 6);
    for case in cases {
        let filename = case["filename"].as_str().expect("authored filename");
        let source = case["source"].as_str().expect("whole authored SFC");
        assert_inline_parity(filename, source);
    }
}

#[test]
fn typed_component_method_references_preserve_callable_identity() {
    let _guard = crate::PROFILER_TEST_LOCK.lock().unwrap();
    assert_inline_parity(
        "events-expression.vue",
        include_str!(
            "../../../../tests/_fixtures/vue-language-tools/upstream/test-workspace/tsc/events/expression.vue"
        ),
    );
}

#[test]
fn component_reference_layout_preserves_authored_typed_syntax() {
    let _guard = crate::PROFILER_TEST_LOCK.lock().unwrap();
    for (filename, handler) in [
        ("component-ref-bare.vue", "foo"),
        ("component-ref-padded.vue", " foo "),
        ("component-ref-parenthesized.vue", "(foo)"),
        ("component-ref-non-null.vue", "foo!"),
        ("component-ref-as.vue", "foo as Handler"),
        ("component-ref-satisfies.vue", "foo satisfies Handler"),
        ("component-ref-assertion.vue", "(<Handler>foo)"),
        (
            "component-ref-composite.vue",
            "(<Handler>foo! as Handler satisfies Handler)",
        ),
    ] {
        let source = format!(
            r#"<script setup lang="ts">
declare function Comp(props: {{ onClick?: (event: unknown) => unknown }}): void;
type Handler = (event: unknown) => unknown;
declare const foo: unknown;
</script>
<template><Comp @click="{handler}" /></template>"#
        );
        assert_inline_parity(filename, &source);
    }
}

#[test]
fn transformed_handler_layout_matches_both_production_dom_shapes() {
    let _guard = crate::PROFILER_TEST_LOCK.lock().unwrap();
    for shape in [Shape::DomInline, Shape::DomModule] {
        for (filename, source) in [
            (
                "dynamic-typed-object-original.vue",
                include_str!(
                    "../../../../tests/_fixtures/vue-language-tools/upstream/test-workspace/tsc/#2514/main.vue"
                ),
            ),
            (
                "tagged-handler-original.vue",
                include_str!(
                    "../../../../tests/_fixtures/vue-language-tools/upstream/test-workspace/tsc/withDotValue/main.vue"
                ),
            ),
        ] {
            assert_dom_parity(filename, source, shape);
        }
        for (filename, handler) in [
            ("tagged-handler.vue", "helper`foo`"),
            ("typed-object-handler.vue", "({} as any)"),
            ("reference-handler.vue", "helper"),
            ("typed-reference-handler.vue", "helper as any"),
            ("null-handler.vue", "null"),
        ] {
            for (event_case, event) in [("static", "click"), ("dynamic", "[eventName]")] {
                let source = format!(
                    r#"<script setup lang="ts">
import {{ helper }} from './helper';
let eventName: string | null = null;
</script>
<template><button @{event}="{handler}" /></template>"#
                );
                let filename = format!("{}-{event_case}-{filename}", shape.id());
                assert_dom_parity(&filename, &source, shape);
            }
        }
    }
}

#[test]
fn typed_options_method_handlers_keep_their_live_cache() {
    let _guard = crate::PROFILER_TEST_LOCK.lock().unwrap();
    assert_inline_parity(
        "typed-options-component-handlers.vue",
        r#"<script lang="ts">
export default { methods: { method(value: unknown) { return value } } }
</script>
<script setup lang="ts">
import Child from './Child.vue'
type Fn = (value: unknown) => unknown
</script>
<template><Child @pick="method" /><Child @pick="method!" /><Child @pick="method as Fn" /><Child @pick="method($event)" /></template>"#,
    );
    assert_inline_parity(
        "js-options-component-handlers.vue",
        r#"<script>
export default { methods: { method(value) { return value } } }
</script>
<script setup>
import Child from './Child.vue'
</script>
<template><Child @pick="method" /><Child @pick="method($event)" /></template>"#,
    );
}

#[test]
fn typed_maybe_ref_handlers_keep_reference_and_call_roles() {
    let _guard = crate::PROFILER_TEST_LOCK.lock().unwrap();
    assert_inline_parity(
        "typed-maybe-ref-handler.vue",
        r#"<script setup lang="ts">
import useLocale from './locale'
type Fn = (event: unknown) => unknown
const { changeLocale } = useLocale()
</script>
<template><Dropdown @select="changeLocale as any" /><Dropdown @select="changeLocale!" /><Dropdown @select="changeLocale satisfies Fn" /><Dropdown @select="(<Fn>changeLocale)" /><Dropdown @select="changeLocale($event)" /><Dropdown @select="() => changeLocale" /></template>"#,
    );
}

#[test]
fn maybe_ref_model_writes_match_shipped_compiler() {
    let _guard = crate::PROFILER_TEST_LOCK.lock().unwrap();
    assert_inline_parity(
        "maybe-ref-model.vue",
        r#"<script setup>
import Child from './Child.js'
import { useThing } from './thing.js'
const { value } = useThing()
</script>
<template><Child v-model="value" /></template>"#,
    );
}

#[test]
fn maybe_ref_authored_handler_writes_match_the_pinned_vue_shape() {
    let _guard = crate::PROFILER_TEST_LOCK.lock().unwrap();
    assert_inline_parity(
        "maybe-ref-authored-handlers-10164.vue",
        include_str!(
            "../../../../tests/_fixtures/differential/compiler/maybe-ref-authored-handlers-10164/Layout.vue.txt"
        ),
    );
}

#[test]
fn padded_const_handlers_on_branch_components_match_shipped_compiler() {
    let _guard = crate::PROFILER_TEST_LOCK.lock().unwrap();
    assert_inline_parity(
        "padded-branch-component-handler.vue",
        r#"<script setup>
import { ref } from 'vue'
import Overlay from './Overlay.vue'
const shown = ref(true)
function switchOrg() {}
</script>
<template><div><Overlay @switch="
    switchOrg
"></Overlay><Overlay v-if="shown" @switch="
    switchOrg
"></Overlay><p>x</p></div></template>"#,
    );
}

fn assert_inline_parity(filename: &str, source: &str) {
    assert_dom_parity(filename, source, Shape::DomInline);
}

fn assert_dom_parity(filename: &str, source: &str, shape: Shape) {
    let descriptor = parse_sfc(
        source,
        SfcParseOptions {
            filename: filename.into(),
            ..Default::default()
        },
    )
    .expect("fixture parses");
    let profiler = global_profiler();
    profiler.clear();
    profiler.enable();
    let emitted = compile(&descriptor, filename, shape);
    let counters = profiler.counter_summary();
    profiler.disable();
    profiler.clear();
    let legacy = vize_compiler_vdom::differential::with_legacy_lane(|| {
        compile(&descriptor, filename, shape)
    });
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../target/differential/typed-slot-handler-scope");
    std::fs::create_dir_all(&root).expect("whole scope compiler packet directory");
    let executable = std::env::current_exe().expect("actual source test producer");
    let binary = std::fs::read(&executable).expect("actual source test producer bytes");
    let binary_sha256 = Sha256::digest(binary)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    let packet = serde_json::json!({
        "filename": filename, "source": source, "shape": shape.id(),
        "producer": { "executable": executable, "binarySha256": binary_sha256,
            "githubSha": std::env::var("GITHUB_SHA").ok(),
            "argv": std::env::args().collect::<Vec<_>>() },
        "counters": format!("{counters:?}"),
        "selectedResult": emitted, "legacyResult": legacy,
    });
    std::fs::write(
        root.join(if shape == Shape::DomInline {
            format!("{filename}.json")
        } else {
            format!("{filename}.{}.json", shape.id())
        }),
        serde_json::to_vec_pretty(&packet).expect("complete original compiler outputs"),
    )
    .expect("retain whole actual packet before parity assertion");
    assert!(
        counters
            .entries
            .iter()
            .any(|entry| entry.name == "l2.dom.accepted" && entry.total == 1),
        "{filename} must reach L2: {counters:?}"
    );
    let emitted = emitted.expect("L2 compile");
    let legacy = legacy.expect("legacy compile");
    assert_eq!(emitted.code, legacy.code, "{filename}");
}
