use super::super::parse_script_setup;
use crate::macros::MacroKind;
use vize_relief::BindingType;

fn bindings(result: &super::super::super::ScriptParseResult) -> Vec<(&str, BindingType)> {
    let mut bindings: Vec<_> = result
        .bindings
        .bindings
        .iter()
        .map(|(name, kind)| (name.as_str(), *kind))
        .collect();
    bindings.sort_unstable_by_key(|(name, _)| *name);
    bindings
}

#[test]
fn destructured_slots_keep_complete_authored_call_and_slot_facts() {
    let call = "defineSlots<{ bottom(props: { num: number }): any[] }>()";
    let source = format!("// α\nconst {{ bottom: footer, ...rest }} = {call};");
    let result = parse_script_setup(&source);
    let calls = result.macros.all_calls();
    assert_eq!(calls.len(), 1);
    let actual = &calls[0];
    assert_eq!(actual.kind, MacroKind::DefineSlots);
    assert_eq!(actual.name, "defineSlots");
    assert_eq!(actual.start as usize, source.find(call).unwrap());
    assert_eq!(actual.end as usize, source.find(call).unwrap() + call.len());
    assert_eq!(actual.runtime_args, None);
    assert_eq!(
        actual.type_args.as_deref(),
        Some("<{ bottom(props: { num: number }): any[] }>")
    );
    let slots = result.macros.slots();
    assert_eq!(slots.len(), 1);
    assert_eq!(slots[0].name, "bottom");
    assert_eq!(slots[0].props_type.as_deref(), Some("{ num: number }"));
    assert_eq!(
        bindings(&result),
        [
            ("footer", BindingType::SetupMaybeRef),
            ("rest", BindingType::SetupMaybeRef),
        ]
    );
}

#[test]
fn object_patterns_record_other_macros_once_and_keep_props_destructuring() {
    for (name, call, kind) in [
        (
            "defineEmits",
            "defineEmits(['change'])",
            MacroKind::DefineEmits,
        ),
        (
            "defineModel",
            "defineModel<number>()",
            MacroKind::DefineModel,
        ),
        (
            "defineExpose",
            "defineExpose({ bottom: 1 })",
            MacroKind::DefineExpose,
        ),
        (
            "defineOptions",
            "defineOptions({ name: 'Panel' })",
            MacroKind::DefineOptions,
        ),
        (
            "defineProps",
            "defineProps<{ bottom: number }>()",
            MacroKind::DefineProps,
        ),
    ] {
        let source = format!("const {{ bottom }} = {call};");
        let result = parse_script_setup(&source);
        let calls = result.macros.all_calls();
        assert_eq!(calls.len(), 1, "{source}");
        assert_eq!(calls[0].name, name, "{source}");
        assert_eq!(calls[0].kind, kind, "{source}");
        assert_eq!(
            &source[calls[0].start as usize..calls[0].end as usize],
            call,
            "{source}"
        );
        assert_eq!(
            bindings(&result),
            [(
                "bottom",
                if kind == MacroKind::DefineProps {
                    BindingType::Props
                } else {
                    BindingType::SetupMaybeRef
                }
            )],
            "{source}"
        );
    }
    let result = parse_script_setup(
        "const { bottom = 1 } = withDefaults(defineProps<{ bottom?: number }>(), { bottom: 2 });",
    );
    assert_eq!(
        result
            .macros
            .all_calls()
            .iter()
            .map(|call| call.kind)
            .collect::<Vec<_>>(),
        [MacroKind::WithDefaults, MacroKind::DefineProps]
    );
    assert_eq!(result.macros.props().len(), 1);
    let destructure = result.macros.props_destructure().unwrap();
    assert_eq!(destructure.get("bottom").unwrap().local, "bottom");
    assert_eq!(
        destructure.get("bottom").unwrap().default.as_deref(),
        Some("1")
    );
}

#[test]
fn unrelated_and_member_calls_do_not_become_destructured_macro_facts() {
    for call in [
        "ordinary()",
        "provider.defineSlots<{ bottom: number }>()",
        "defineArt('./Panel.vue')",
        "defineArtMeta({ title: 'Panel' })",
        "withDefaults(defineArt('./Panel.vue'), {})",
    ] {
        let source = format!("const {{ bottom }} = {call};");
        let result = parse_script_setup(&source);
        assert!(result.macros.all_calls().is_empty(), "{source}");
        assert_eq!(
            bindings(&result),
            [("bottom", BindingType::SetupMaybeRef)],
            "{source}"
        );
    }
}
