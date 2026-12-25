//! Module-scope type exports of generic SFCs must re-declare the
//! `<script setup generic="...">` parameters they reference. The plain check
//! drops diagnostics that map to no source position, so a dangling generic
//! name in `Slots`/`Exposed` or a constraint-violating `Props<unknown>`
//! fallback only surfaced when Corsa compiled the materialized project for
//! declaration emit (#3065).

use super::{assert_virtual_ts_snapshot, generate_virtual_ts_with_offsets};
use crate::sfc_typecheck::{SfcTypeCheckOptions, type_check_sfc};
use vize_semantic::{Analyzer, AnalyzerOptions};

fn generate_virtual_ts_from_sfc(source: &str) -> vize_carton::String {
    let options = SfcTypeCheckOptions::new("test.vue").with_virtual_ts();
    type_check_sfc(source, &options)
        .virtual_ts
        .unwrap_or_default()
}

#[test]
fn snapshot_virtual_ts_generic_slots_component() {
    let source = r#"<script setup lang="ts" generic="T extends string = 'a'">
const { value = undefined } = defineProps<{
  value?: T;
}>();

const emit = defineEmits<{
  "update:value": [value: T];
}>();

defineSlots<{
  default: (props: { value: T | undefined }) => unknown;
}>();

function onClick(): void {
  if (value !== undefined) emit("update:value", value);
}
</script>

<template>
  <button type="button" @click="onClick">
    <slot :value="value" />
  </button>
</template>"#;

    let virtual_ts = generate_virtual_ts_from_sfc(source);
    assert_virtual_ts_snapshot("virtual_ts_generic_slots_component", virtual_ts.as_str());
}

#[test]
fn snapshot_virtual_ts_multi_generic_exposed_component() {
    let source = r#"<script setup lang="ts" generic="Mode extends 'row' | 'cell', TEvent extends Mode">
const props = defineProps<{
  mode: Mode;
  event?: TEvent;
}>();

defineSlots<{
  default: (props: { mode: Mode; event: TEvent | undefined }) => unknown;
}>();

defineExpose<{
  current: () => Mode;
}>();
</script>

<template>
  <slot :mode="props.mode" :event="props.event" />
</template>"#;

    let virtual_ts = generate_virtual_ts_from_sfc(source);
    assert_virtual_ts_snapshot(
        "virtual_ts_multi_generic_exposed_component",
        virtual_ts.as_str(),
    );
}

#[test]
fn test_script_setup_generic_param_injected_into_hoisted_type() {
    // A type declared in `<script setup generic="T">` that references the
    // generic parameter is lifted to module scope; the generic must be
    // re-declared on it so `T` resolves there (a residual of the repro-8
    // hoisting fix). Bare uses like `Option[]` still resolve via `= any`.
    let script = r#"type Option = { key: T; label: string }

defineProps<{
  options: Option[]
  current: T | undefined
}>()
"#;

    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup_with_generic(script, Some("T extends string"));
    let summary = analyzer.finish();

    let output =
        generate_virtual_ts_with_offsets(&summary, Some(script), None, 0, 0, &Default::default());

    let (module_scope, _setup_scope) = output
        .code
        .split_once("// ========== Setup Scope ==========")
        .expect("setup scope marker present");

    assert!(
        module_scope.contains("type Option<T extends string = any> = { key: T; label: string }"),
        "hoisted type should gain the SFC generic parameter so `T` resolves at module scope:\n{}",
        output.code
    );
}

#[test]
fn generic_function_instantiates_generic_module_aliases() {
    // #3354: the SFC's type parameters are in scope inside the generic
    // function, so an alias that re-declared them must be instantiated.
    // Bare `Slots`/`Emits`/`Exposed` are legal TypeScript — they silently
    // resolve to the alias defaults — so this only surfaces as wrong inferred
    // types downstream, never as a compile error in the virtual module.
    let source = r#"<script setup lang="ts" generic="T extends string = 'fallback'">
defineProps<{ name: T }>();
defineSlots<{ default(props: { item: T }): unknown }>();
const emit = defineEmits<{ pick: [value: T] }>();
defineExpose<{ current: T }>();
void emit;
</script>

<template>
  <div><slot :item="name" /></div>
</template>"#;

    let virtual_ts = generate_virtual_ts_from_sfc(source);
    for expected in [
        "slots: $Slots<T>",
        "emit: $PublicEmit<Emits<T>>",
        "ShallowUnwrapRef<Exposed<T>>",
        "__EmitProps<Emits<T>>",
        "type $GenericComponent = <T extends string = 'fallback'>",
    ] {
        assert!(
            virtual_ts.contains(expected),
            "missing {expected}:\n{virtual_ts}"
        );
    }
    assert!(!virtual_ts.contains("type $Ctor "));
}

#[test]
fn generic_function_leaves_non_generic_aliases_bare() {
    // The counterpart: a generic SFC whose `defineSlots`/`defineExpose` types do
    // not reference the parameter produce non-generic aliases. Instantiating
    // those would emit `Slots<T>` for `type Slots = {...}`, which is a hard
    // TS2315 in the virtual module, so the reference must stay bare.
    let source = r#"<script setup lang="ts" generic="T extends string = 'fallback'">
defineProps<{ name: T }>();
defineSlots<{ default(props: { label: string }): unknown }>();
defineExpose<{ ready: boolean }>();
</script>

<template>
  <div><slot label="x" /></div>
</template>"#;

    let virtual_ts = generate_virtual_ts_from_sfc(source);
    assert!(virtual_ts.contains("type $Slots = {"), "{virtual_ts}");
    assert!(virtual_ts.contains("slots: $Slots;"), "{virtual_ts}");
    assert!(!virtual_ts.contains("$Slots<T>"), "{virtual_ts}");
    assert!(!virtual_ts.contains("Exposed<T>"), "{virtual_ts}");
}

#[test]
fn generic_event_payload_alias_is_resolved_in_the_instantiated_setup_scope() {
    let source = r#"<script setup lang="ts" generic="T extends 'number' | 'text'">
type Value = T extends 'number' ? number : string
defineProps<{ type: T }>()
defineEmits<{ 'change': [value: Value] }>()
</script>"#;
    let virtual_ts = generate_virtual_ts_from_sfc(source);
    for expected in [
        "type Value = $HoistedGeneric0<T>;",
        "const __vize_typed_emits = undefined as unknown as { 'change': [value: Value] };",
        "export type Emits<T extends 'number' | 'text' = any> = Awaited<ReturnType<typeof __setup<T>>>[\"__vize_typed_emits\"];",
        "__EmitProps<Emits<T>>",
    ] {
        assert!(
            virtual_ts.contains(expected),
            "missing {expected}:\n{virtual_ts}"
        );
    }
    assert!(
        !virtual_ts.contains("= { 'change': [value: Value] };\n"),
        "the public alias must not instantiate a bare module-level Value with its fallback:\n{virtual_ts}"
    );
}

#[test]
fn setup_value_in_slot_type_is_captured_before_module_export() {
    let source = r#"<script setup lang="ts">
defineSlots<{ item?(scope: ReturnType<typeof itemScope>): unknown }>();
function itemScope(index: number) {
  return { index, label: `#${index}` };
}
</script>"#;
    let virtual_ts = generate_virtual_ts_from_sfc(source);

    assert_eq!(
        virtual_ts
            .matches(
                "const __vize_typed_slots = undefined as unknown as { item?(scope: ReturnType<typeof itemScope>): unknown };"
            )
            .count(),
        1,
        "the authored type must be evaluated beside its setup binding:\n{virtual_ts}"
    );
    assert_eq!(
        virtual_ts
            .matches(
                "type $Slots = Awaited<ReturnType<typeof __setup>>['__vize_typed_slots'] & { item?: unknown; };"
            )
            .count(),
        1,
        "the module alias must read the captured setup type:\n{virtual_ts}"
    );
    assert_eq!(
        virtual_ts
            .matches("type $Slots = { item?(scope: ReturnType<typeof itemScope>): unknown };")
            .count(),
        0,
        "a module-scope copy cannot resolve the setup-local function:\n{virtual_ts}"
    );
}

#[test]
fn generic_setup_value_in_slot_type_keeps_the_public_alias_generic() {
    let source = r#"<script setup lang="ts" generic="T extends string">
defineProps<{ value: T }>();
defineSlots<{ item?(scope: ReturnType<typeof itemScope>): unknown }>();
function itemScope(value: T) { return { value }; }
</script>"#;
    let virtual_ts = generate_virtual_ts_from_sfc(source);

    for expected in [
        "const __vize_typed_slots = undefined as unknown as { item?(scope: ReturnType<typeof itemScope>): unknown };",
        "type $Slots<T extends string = any> = Awaited<ReturnType<typeof __setup<T>>>['__vize_typed_slots'] & { item?: unknown; };",
        "slots: $Slots<T>",
    ] {
        assert_eq!(
            virtual_ts.matches(expected).count(),
            1,
            "wrong count for {expected}:\n{virtual_ts}"
        );
    }
}

#[test]
fn generic_setup_value_in_slot_type_checks_outlets_against_the_setup_parameters() {
    let source = r#"<script setup lang="ts" generic="T = boolean">
import type { Ref } from 'vue'
import { ref } from 'vue'
defineSlots<{ default?: (props: { modelValue: typeof modelValue.value }) => any }>()
const modelValue = ref() as Ref<T | 'indeterminate'>
</script>
<template><slot :model-value="modelValue" /></template>"#;
    let virtual_ts = generate_virtual_ts_from_sfc(source);

    assert_eq!(
        virtual_ts
            .matches("__vizeSlotOutlet((undefined as unknown as Readonly<$Slots<T>> & $Slots<T> & Record<string, unknown>)[\"default\"])")
            .count(),
        1,
        "the outlet must read the slots of this setup's T, not its default:\n{virtual_ts}"
    );
    assert_eq!(
        virtual_ts
            .matches("__vizeSlotOutlet((undefined as unknown as $Slots & Record<string, unknown>)[")
            .count(),
        0,
        "the bare alias collapses T to boolean:\n{virtual_ts}"
    );
}

#[test]
fn generic_event_alias_keeps_indirect_callable_and_model_contracts() {
    for (emits, model, expected) in [
        ("{ change: [value: Alias] }", "", "type Alias = Value\n"),
        (
            "(event: 'change', value: Value) => void",
            "",
            "[\"__vize_typed_emits\"];",
        ),
        (
            "{ change: [value: Value] }",
            "defineModel<number>()",
            "__EmitFn<Awaited<ReturnType<typeof __setup<T>>>[\"__vize_typed_emits\"]> & __EmitFn<{",
        ),
    ] {
        let source = format!(
            "<script setup lang=\"ts\" generic=\"T extends 'number' | 'text'\">\ntype Value = T extends 'number' ? number : string\ntype Alias = Value\ndefineProps<{{ type: T }}>()\ndefineEmits<{emits}>()\n{model}\n</script>"
        );
        let virtual_ts = generate_virtual_ts_from_sfc(&source);
        assert!(
            virtual_ts.contains(expected),
            "missing {expected}:\n{virtual_ts}"
        );
        assert!(
            virtual_ts.contains(&format!(
                "const __vize_typed_emits = undefined as unknown as {emits};"
            )),
            "{virtual_ts}"
        );
        assert!(virtual_ts.contains("__EmitProps<Emits<T>>"), "{virtual_ts}");
    }
}

#[test]
fn hoisted_generic_declarations_forward_the_parameters_to_each_other() {
    // Setup reads `Expose` as `$HoistedGeneric1<TStep>`, which is the module
    // declaration. A bare `StepValue` there would be `StepValue<any>`.
    let script = r#"type StepValue = TStep["value"]
type Expose = { step: TStep | null; value: StepValue | null; children: Expose[] }
defineExpose({} as Expose)
"#;
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup_with_generic(script, Some("TStep extends { value: string }"));
    let summary = analyzer.finish();
    let output =
        generate_virtual_ts_with_offsets(&summary, Some(script), None, 0, 0, &Default::default());
    let (module_scope, _) = output
        .code
        .split_once("// ========== Setup Scope ==========")
        .expect("setup scope marker present");
    let declarations: Vec<_> = module_scope
        .lines()
        .filter(|line| line.starts_with("type StepValue") || line.starts_with("type Expose"))
        .collect();
    assert_eq!(
        declarations,
        [
            r#"type StepValue<TStep extends { value: string } = any> = TStep["value"]"#,
            "type Expose<TStep extends { value: string } = any> = { step: TStep | null; value: StepValue<TStep> | null; children: Expose<TStep>[] }",
        ]
    );
    // The authored reference keeps its span; the arguments map to nothing.
    let value = script.find("value: StepValue").unwrap() + "value: ".len();
    let generated = output.mapping.to_generated(value).unwrap();
    assert_eq!(
        output
            .code
            .get(generated..generated + "StepValue<TStep>".len()),
        Some("StepValue<TStep>")
    );
}
