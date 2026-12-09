use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/union-props-model-precedence/",
            $name,
            ".txt"
        ))
    };
}

/// Every arm of a union or conditional `defineProps` type has the
/// `defineModel` props: module, setup-scoped, defaulted, generic, and an
/// argument that replaces an exported `Props`. The codes and positions are
/// vue-tsc's, including those inside the authored union.
#[test]
fn every_arm_of_a_union_props_type_has_the_model_props() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "union-props-model-precedence",
        &[
            ("tsconfig.json", fixture!("tsconfig.json")),
            ("src/Union.vue", fixture!("Union.vue")),
            ("src/Inline.vue", fixture!("Inline.vue")),
            ("src/Conditional.vue", fixture!("Conditional.vue")),
            ("src/SetupScoped.vue", fixture!("SetupScoped.vue")),
            ("src/ReplacedProps.vue", fixture!("ReplacedProps.vue")),
            ("src/Defaults.vue", fixture!("Defaults.vue")),
            ("src/Generic.vue", fixture!("Generic.vue")),
            ("src/UnknownTypes.vue", fixture!("UnknownTypes.vue")),
            ("src/Valid.vue", fixture!("Valid.vue")),
            ("src/Invalid.vue", fixture!("Invalid.vue")),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    let mut diagnostics: Vec<_> = diagnostics
        .iter()
        .map(|(file, code, message)| (file.as_str(), *code, message.as_str()))
        .collect();
    diagnostics.sort_unstable();
    assert_eq!(
        diagnostics,
        vec![
            (
                "src/Invalid.vue",
                Some(2322),
                "17:24:error Type 'number' is not assignable to type 'string'.",
            ),
            (
                "src/Invalid.vue",
                Some(2322),
                "18:47:error Type 'number' is not assignable to type 'boolean | undefined'.",
            ),
            (
                "src/Invalid.vue",
                Some(2322),
                "20:26:error Type 'number' is not assignable to type 'string'.",
            ),
            (
                "src/Invalid.vue",
                Some(2322),
                "22:25:error Type 'number' is not assignable to type 'string'.",
            ),
            (
                "src/Invalid.vue",
                Some(2322),
                "24:21:error Type 'number' is not assignable to type 'string'.",
            ),
            (
                "src/Invalid.vue",
                Some(2322),
                "26:25:error Type 'number' is not assignable to type 'string'.",
            ),
            (
                "src/Invalid.vue",
                Some(2322),
                "28:32:error Type 'number' is not assignable to type 'string'.",
            ),
            (
                "src/Invalid.vue",
                Some(2322),
                "30:22:error Type 'number' is not assignable to type 'string'.",
            ),
            (
                "src/Invalid.vue",
                Some(2322),
                "32:29:error Type 'number' is not assignable to type 'string'.",
            ),
            (
                "src/Invalid.vue",
                Some(2345),
                "16:4:error Argument of type '{ kind: \"a\"; a: string; }' is not assignable to parameter of type '({ readonly kind: \"a\"; readonly a: string; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly open?: boolean | undefined; readonly openModifiers?: Partial<...> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; readonly \"onUpdat...'.\nProperty '\"modelValue\"' is missing in type '{ kind: \"a\"; a: string; }' but required in type '{ readonly kind: \"a\"; readonly a: string; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly open?: boolean | undefined; readonly openModifiers?: Partial<...> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; readonly \"onUpdate...'.",
            ),
            (
                "src/Invalid.vue",
                Some(2345),
                "19:4:error Argument of type '{ kind: \"b\"; b: number; }' is not assignable to parameter of type '({ readonly kind: \"a\"; readonly a: string; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly open?: boolean | undefined; readonly openModifiers?: Partial<...> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; readonly \"onUpdat...'.\nProperty '\"modelValue\"' is missing in type '{ kind: \"b\"; b: number; }' but required in type '{ readonly kind: \"b\"; readonly b: number; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly open?: boolean | undefined; readonly openModifiers?: Partial<...> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; readonly \"onUpdate...'.",
            ),
            (
                "src/Invalid.vue",
                Some(2345),
                "21:4:error Argument of type '{ kind: \"a\"; a: string; }' is not assignable to parameter of type '({ readonly kind: \"a\"; readonly a: string; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; } | { ...; }) & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<...>'.\nType '{ kind: \"a\"; a: string; }' is not assignable to type '{ readonly kind: \"a\"; readonly a: string; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<...>'.\nProperty '\"modelValue\"' is missing in type '{ kind: \"a\"; a: string; }' but required in type '{ readonly kind: \"a\"; readonly a: string; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; }'.",
            ),
            (
                "src/Invalid.vue",
                Some(2345),
                "23:4:error Argument of type '{ x: string; }' is not assignable to parameter of type '{ readonly x: string; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<...>'.\nProperty '\"modelValue\"' is missing in type '{ x: string; }' but required in type '{ readonly x: string; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; }'.",
            ),
            (
                "src/Invalid.vue",
                Some(2345),
                "25:4:error Argument of type '{ kind: \"a\"; }' is not assignable to parameter of type '({ readonly kind: \"a\" | \"b\"; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; } | { ...; }) & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<...>'.\nType '{ kind: \"a\"; }' is not assignable to type '{ readonly kind: \"a\" | \"b\"; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<...>'.\nProperty '\"modelValue\"' is missing in type '{ kind: \"a\"; }' but required in type '{ readonly kind: \"a\" | \"b\"; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; }'.",
            ),
            (
                "src/Invalid.vue",
                Some(2345),
                "27:4:error Argument of type '{ kind: \"a\"; a: string; }' is not assignable to parameter of type '({ readonly kind: \"b\"; readonly b: number; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; } | { ...; }) & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<...>'.\nType '{ kind: \"a\"; a: string; }' is not assignable to type '{ readonly kind: \"a\"; readonly a: string; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<...>'.\nProperty '\"modelValue\"' is missing in type '{ kind: \"a\"; a: string; }' but required in type '{ readonly kind: \"a\"; readonly a: string; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; }'.",
            ),
            (
                "src/Invalid.vue",
                Some(2345),
                "29:4:error Argument of type '{ kind: \"a\"; }' is not assignable to parameter of type '({ readonly kind: \"a\"; readonly a?: string | undefined; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; } | { ...; }) & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<...>'.\nType '{ kind: \"a\"; }' is not assignable to type '{ readonly kind: \"a\"; readonly a?: string | undefined; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<...>'.\nProperty '\"modelValue\"' is missing in type '{ kind: \"a\"; }' but required in type '{ readonly kind: \"a\"; readonly a?: string | undefined; readonly modelValue: string; readonly modelModifiers?: Partial<Record<string, true>> | undefined; readonly \"onUpdate:modelValue\"?: ((value: string) => any) | undefined; }'.",
            ),
            (
                "src/Invalid.vue",
                Some(2345),
                "31:4:error Argument of type '{ kind: \"a\"; item: string; }' is not assignable to parameter of type '(((({ kind: \"a\"; item: string; } | { kind: \"b\"; items: string[]; }) & { modelValue: string; modelModifiers?: Partial<Record<string, true>> | undefined; }) & VNodeProps & AllowedComponentProps) & ComponentCustomProps) & { ...; } & { ...; } & Record<...>'.\nType '{ kind: \"a\"; item: string; }' is not assignable to type '{ kind: \"a\"; item: string; } & { modelValue: string; modelModifiers?: Partial<Record<string, true>> | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { ...; } & { ...; } & Record<...>'.\nProperty '\"modelValue\"' is missing in type '{ kind: \"a\"; item: string; }' but required in type '{ modelValue: string; modelModifiers?: Partial<Record<string, true>> | undefined; }'.",
            ),
            (
                "src/UnknownTypes.vue",
                Some(2304),
                "2:29:error Cannot find name 'Missing'.",
            ),
            (
                "src/UnknownTypes.vue",
                Some(2304),
                "3:27:error Cannot find name 'Missing2'.",
            ),
        ]
    );
}
