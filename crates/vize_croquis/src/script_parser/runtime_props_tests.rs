use super::parse_script_setup;

#[test]
fn parenthesizes_function_union_members() {
    let result = parse_script_setup(
        r#"
            const props = defineProps({
                data: { type: [Array, Function], required: true },
                formatter: Function,
                labelOrPredicate: [
                    String,
                    Function as PropType<(value: string) => boolean>,
                ],
            })
        "#,
    );

    let props = result.macros.props();
    assert_eq!(props.len(), 3);
    assert_eq!(
        props
            .iter()
            .find(|prop| prop.name == "data")
            .and_then(|prop| prop.prop_type.as_deref()),
        Some("unknown[] | ((...args: any[]) => any)")
    );
    assert_eq!(
        props
            .iter()
            .find(|prop| prop.name == "formatter")
            .and_then(|prop| prop.prop_type.as_deref()),
        Some("(...args: any[]) => any"),
        "a standalone function type does not need an extra pair of parentheses"
    );
    assert_eq!(
        props
            .iter()
            .find(|prop| prop.name == "labelOrPredicate")
            .and_then(|prop| prop.prop_type.as_deref()),
        Some("string | ((value: string) => boolean)"),
        "PropType function members need the same union precedence protection"
    );
}

#[test]
fn infers_object_factory_assertion_return_type() {
    let result = parse_script_setup(
        r#"
            interface Settings {
                country: boolean
                platform: boolean
            }

            const props = defineProps({
                settings: {
                    type: Object as () => Settings,
                    default: () => ({ country: true, platform: true }),
                },
            })
        "#,
    );

    let settings = result
        .macros
        .props()
        .iter()
        .find(|prop| prop.name == "settings")
        .expect("settings runtime prop");
    assert_eq!(settings.prop_type.as_deref(), Some("Settings"));
    assert_eq!(
        settings.default_value.as_deref(),
        Some("() => ({ country: true, platform: true })")
    );
}

#[test]
fn quoted_computed_and_cooked_runtime_option_keys_preserve_metadata() {
    let plain = parse_script_setup(
        "defineProps({ label: { type: String, required: true, default: 'Authored' }, count: { type: Number, required: true, default: 0 }, flag: { type: Boolean, required: false, default: false } })",
    );
    let quoted = parse_script_setup(
        r#"defineProps({
      label: { "type": String, 'required': true, "default": 'Authored' },
      count: { ["type"]: Number, ['required']: true, ["default"]: 0 },
      flag: { "ty\u0070e": Boolean, "requ\u0069red": false, "def\u0061ult": false }
    })"#,
    );
    let packet = |result: &super::ScriptParseResult| {
        result
            .macros
            .props()
            .iter()
            .map(|prop| {
                (
                    prop.name.clone(),
                    prop.prop_type.clone(),
                    prop.required,
                    prop.default_value.clone(),
                )
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(packet(&quoted), packet(&plain));
    assert_eq!(quoted.macros.props().len(), 3);
    assert_eq!(
        quoted.types.literal_member_parse_calls(),
        0,
        "existing runtime AST keys do not demand a second parser"
    );
}

#[test]
fn runtime_options_refuse_dynamic_computed_names_without_executing_them() {
    let result = parse_script_setup(
        r#"defineProps({
      unknown: { [typeKey]: String, [requiredKey]: true, [defaultKey]: 'wrong' },
      expression: { ['ty' + 'pe']: Number, [required()]: true, [getDefault()]: 3 },
      mixed: { [unknownKey]: 'opaque', ['type']: Boolean, ['default']: false }
    })"#,
    );
    for name in ["unknown", "expression"] {
        let prop = result
            .macros
            .props()
            .iter()
            .find(|prop| prop.name == name)
            .expect(name);
        assert!(prop.prop_type.is_none());
        assert!(!prop.required);
        assert!(prop.default_value.is_none());
    }
    let mixed = result
        .macros
        .props()
        .iter()
        .find(|prop| prop.name == "mixed")
        .expect("mixed");
    assert_eq!(mixed.prop_type.as_deref(), Some("boolean"));
    assert_eq!(mixed.default_value.as_deref(), Some("false"));
}

fn prop_types(result: &super::ScriptParseResult) -> Vec<(&str, Option<&str>, bool)> {
    result
        .macros
        .props()
        .iter()
        .map(|prop| (prop.name.as_str(), prop.prop_type.as_deref(), prop.required))
        .collect()
}

/// #13112: Vue infers any other constructor value as what it builds.
#[test]
fn constructor_values_type_props_from_the_value() {
    let result = parse_script_setup(
        r#"
            import { Counter } from "./Counter";
            import * as shapes from "./shapes";
            defineProps({
                counter: { type: Counter },
                required: { type: Counter, required: true },
                shorthand: Counter,
                member: { type: shapes.Counter },
                either: { type: [Counter, String] },
                deep: [shapes.nested.Counter, Number],
                optionalChain: { type: shapes?.Counter },
                computed: { type: shapes["Counter"] },
                call: { type: makeCounter() },
            })
        "#,
    );
    assert_eq!(
        prop_types(&result),
        [
            ("counter", Some("__RuntimePropCtor<typeof Counter>"), false),
            ("required", Some("__RuntimePropCtor<typeof Counter>"), true),
            (
                "shorthand",
                Some("__RuntimePropCtor<typeof Counter>"),
                false
            ),
            (
                "member",
                Some("__RuntimePropCtor<typeof shapes.Counter>"),
                false
            ),
            (
                "either",
                Some("__RuntimePropCtor<typeof Counter> | string"),
                false
            ),
            (
                "deep",
                Some("__RuntimePropCtor<typeof shapes.nested.Counter> | number"),
                false
            ),
            ("optionalChain", None, false),
            ("computed", None, false),
            ("call", None, false),
        ]
    );
}

#[test]
fn builtin_constructors_keep_their_spelling() {
    let result = parse_script_setup(
        "defineProps({ s: String, n: Number, b: Boolean, a: Array, o: Object, d: Date, f: Function, both: [String, Date] })",
    );
    assert_eq!(
        prop_types(&result),
        [
            ("s", Some("string"), false),
            ("n", Some("number"), false),
            ("b", Some("boolean"), false),
            ("a", Some("unknown[]"), false),
            ("o", Some("Record<string, any>"), false),
            ("d", Some("Date"), false),
            ("f", Some("(...args: any[]) => any"), false),
            ("both", Some("string | Date"), false),
        ]
    );
}

#[test]
fn parentheses_preserve_runtime_null_prop_context() {
    let result = parse_script_setup(
        r#"
            defineProps({
                wrapped: { type: [String, (null)] },
                nested: [Number, ((null))],
                standalone: { type: (null) },
                asserted: [String, (null as PropType<number>)],
                qualified: { type: null as unknown as import('vue').PropType<number> },
            })
        "#,
    );
    assert_eq!(
        prop_types(&result),
        [
            ("wrapped", Some("string | null"), false),
            ("nested", Some("number | null"), false),
            ("standalone", Some("any"), false),
            ("asserted", Some("string | number"), false),
            ("qualified", Some("number"), false),
        ]
    );
}

/// A lone `type: null` is any; array null members retain their union type.
#[test]
fn null_in_a_type_array_joins_the_union() {
    let result = parse_script_setup(
        "defineProps({ id: { type: [String, null], default: null }, count: [Number, null], only: { type: [null] }, any: { type: null }, bare: null })",
    );
    assert_eq!(
        prop_types(&result),
        [
            ("id", Some("string | null"), false),
            ("count", Some("number | null"), false),
            ("only", Some("null"), false),
            ("any", Some("any"), false),
            ("bare", Some("any"), false),
        ]
    );
    for (source, expected) in [
        (
            "defineProps({ target: null, ...{ target: { type: Number, required: true } } })",
            None,
        ),
        ("defineProps({ target: null, ...options })", None),
        ("defineProps({ target: null, [key]: Number })", None),
        ("defineProps({ ...options, target: null })", Some("any")),
        (
            "defineProps({ target: null, ...{ other: Number } })",
            Some("any"),
        ),
        ("defineProps({ target: { type: null, ...options } })", None),
        (
            "defineProps({ target: { type: String, ...labelWithDefault() } })",
            Some("string"),
        ),
        (
            "defineProps({ target: { ...options, type: null } })",
            Some("any"),
        ),
        (
            "defineProps({ target: { type: null, type: String } })",
            Some("string"),
        ),
        (
            "defineProps({ target: { type: String, type: null } })",
            Some("any"),
        ),
        (
            "defineProps({ target: { type: null, [key]: String } })",
            None,
        ),
        (
            "defineProps({ target: { [key]: String, type: null } })",
            Some("any"),
        ),
    ] {
        let parsed = parse_script_setup(source);
        assert_eq!(
            prop_types(&parsed),
            [("target", expected, false)],
            "{source}"
        );
    }
}

#[test]
fn recorded_spreads_preserve_only_effective_null_props() {
    let parsed = parse_script_setup(
        "const options = { target: null, ...{ target: Number } };
         defineProps({ label: null, ...options })",
    );
    assert_eq!(
        prop_types(&parsed),
        [
            ("label", Some("any"), false),
            ("target", None, false),
            ("target", Some("number"), false),
        ]
    );
    let parsed = parse_script_setup(
        "const options = { before: null, ...unknown, after: null };
         defineProps({ label: null, ...options })",
    );
    assert_eq!(
        prop_types(&parsed),
        [
            ("label", None, false),
            ("before", None, false),
            ("after", Some("any"), false),
        ]
    );
}

/// The props type is module scoped; Vue rejects setup locals in `defineProps`.
#[test]
fn setup_local_constructor_values_stay_untyped() {
    let result = parse_script_setup(
        r#"
            import { Counter } from "./Counter";
            class Local {}
            defineProps({
                local: { type: Local },
                later: { type: Later },
                mixed: { type: [Counter, Local] },
                imported: { type: Counter },
                global: { type: Map },
            })
            function Later() { return 1 }
        "#,
    );
    assert_eq!(
        prop_types(&result),
        [
            ("local", None, false),
            ("later", None, false),
            ("mixed", None, false),
            ("imported", Some("__RuntimePropCtor<typeof Counter>"), false),
            ("global", Some("__RuntimePropCtor<typeof Map>"), false),
        ]
    );
}

#[test]
fn literal_null_metadata_requires_the_final_runtime_prop_owner() {
    for (source, expected) in [
        (
            "defineProps({ target: null, ...options })",
            vec![("target", None, false)],
        ),
        (
            "defineProps({ ...options, target: null })",
            vec![("target", Some("any"), false)],
        ),
        (
            "defineProps({ target: null, target: Number })",
            vec![("target", None, false), ("target", Some("number"), false)],
        ),
        (
            "defineProps({ target: Number, target: null })",
            vec![
                ("target", Some("number"), false),
                ("target", Some("any"), false),
            ],
        ),
        (
            "defineProps({ target: { type: null }, [key]: String })",
            vec![("target", None, false)],
        ),
        (
            "defineProps({ [key]: String, target: { type: null } })",
            vec![("target", Some("any"), false)],
        ),
        (
            "defineProps({ target: { type: null }, other: Number })",
            vec![
                ("target", Some("any"), false),
                ("other", Some("number"), false),
            ],
        ),
    ] {
        let parsed = parse_script_setup(source);
        assert_eq!(prop_types(&parsed), expected, "{source}");
    }
}

#[test]
fn null_type_assertions_keep_their_own_type_authority() {
    for (source, expected) in [
        ("defineProps({ target: { type: null! } })", None),
        (
            "defineProps({ target: { type: null as unknown as Alias<number> } })",
            None,
        ),
        (
            "defineProps({ target: { type: null as unknown as import('other').PropType<number> } })",
            None,
        ),
        (
            "defineProps({ target: { type: null as unknown as import('vue').PropType<number> } })",
            Some("number"),
        ),
        (
            "defineProps({ target: { type: null as any } })",
            Some("any"),
        ),
        (
            "defineProps({ target: { type: null as ((any)) } })",
            Some("any"),
        ),
        ("defineProps({ target: { type: null as (Alias) } })", None),
        (
            "defineProps({ target: { type: null } as const })",
            Some("any"),
        ),
    ] {
        let parsed = parse_script_setup(source);
        assert_eq!(
            prop_types(&parsed),
            [("target", expected, false)],
            "{source}"
        );
    }
}
