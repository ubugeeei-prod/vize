use crate::{
    BindingType, PropsDestructure, SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc,
};

const SOURCE: &str = "<script setup>const { count } = defineProps(['count']);</script><template>{{ count }}</template>";

#[test]
fn disabled_props_destructure_keeps_a_setup_local_in_every_output_mode() {
    let descriptor = parse_sfc(SOURCE, SfcParseOptions::default()).unwrap();
    for inline in [false, true] {
        for ssr in [false, true] {
            let mut options = SfcCompileOptions::default();
            options.script.props_destructure = PropsDestructure::False;
            options.script.inline_template = inline;
            options.template.ssr = ssr;
            let result = compile_sfc(&descriptor, options).unwrap();
            let bindings = result.bindings.unwrap();
            assert_eq!(
                bindings.bindings.get("count"),
                Some(&BindingType::SetupConst)
            );
            assert_eq!(bindings.props_aliases.len(), 0);
        }
    }
}

#[test]
fn default_and_enabled_props_destructure_have_the_same_reactive_output() {
    let descriptor = parse_sfc(SOURCE, SfcParseOptions::default()).unwrap();
    let default = compile_sfc(&descriptor, SfcCompileOptions::default()).unwrap();
    let mut options = SfcCompileOptions::default();
    options.script.props_destructure = PropsDestructure::True;
    let enabled = compile_sfc(&descriptor, options).unwrap();
    assert_eq!(default.code, enabled.code);
    assert_eq!(
        enabled.bindings.unwrap().bindings.get("count"),
        Some(&BindingType::Props)
    );
}

#[test]
fn error_mode_points_at_the_authored_destructure_pattern() {
    let descriptor = parse_sfc(SOURCE, SfcParseOptions::default()).unwrap();
    let mut options = SfcCompileOptions::default();
    options.script.props_destructure = PropsDestructure::Error;
    let error = compile_sfc(&descriptor, options).unwrap_err();
    let start = SOURCE.find("{ count }").unwrap();
    assert_eq!(
        error.message.as_str(),
        "Props destructure is explicitly prohibited via config."
    );
    let loc = error.loc.unwrap();
    assert_eq!((loc.start, loc.end), (start, start + "{ count }".len()));
}

#[test]
fn disabled_nested_alias_and_rest_bindings_remain_javascript_locals() {
    let source = "<script setup>const { user: { name }, count: initial = 1, ...rest } = defineProps(['user', 'count']);</script><template>{{ name }} {{ initial }} {{ rest.count }}</template>";
    let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
    let mut options = SfcCompileOptions::default();
    options.script.props_destructure = PropsDestructure::False;
    let result = compile_sfc(&descriptor, options).unwrap();
    let bindings = result.bindings.unwrap();
    assert_eq!(
        bindings.bindings.get("name"),
        Some(&BindingType::SetupMaybeRef)
    );
    assert_eq!(
        bindings.bindings.get("initial"),
        Some(&BindingType::SetupConst)
    );
    assert_eq!(
        bindings.bindings.get("rest"),
        Some(&BindingType::SetupConst)
    );
    assert_eq!(bindings.props_aliases.len(), 0);
}

#[test]
fn standalone_script_options_return_disabled_typed_destructure_locals() {
    let source = "<script setup lang=\"ts\">const { count } = defineProps<{ count: number }>();</script><template>{{ count }}</template>";
    let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
    let options = crate::ScriptCompileOptions {
        props_destructure: PropsDestructure::False,
        ..Default::default()
    };
    let result =
        crate::compile_script::compile_script(&descriptor, &options, "Widget", false, false)
            .unwrap();
    let returned: Vec<_> = result
        .code
        .lines()
        .map(str::trim)
        .filter(|line| line.starts_with("const __returned__ = "))
        .collect();
    assert_eq!(returned, ["const __returned__ = { count }"]);
    assert_eq!(
        result.bindings.unwrap().bindings.get("count"),
        Some(&BindingType::SetupConst)
    );
}

#[test]
fn error_pattern_spans_survive_macro_erasure_without_requesting_source_maps() {
    let source = "<script setup>\ndefinePage({ name: 'counter' });\n// 😀\nconst { count } = defineProps(['count']);\n</script><template>{{ count }}</template>";
    let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
    let mut options = SfcCompileOptions::default();
    options.script.props_destructure = PropsDestructure::Error;
    let error = compile_sfc(&descriptor, options).unwrap_err();
    let start = source.find("{ count }").unwrap();
    let loc = error.loc.unwrap();
    assert_eq!((loc.start, loc.end), (start, start + "{ count }".len()));
    assert_eq!(
        (
            loc.start_line,
            loc.start_column,
            loc.end_line,
            loc.end_column
        ),
        (4, 7, 4, 16)
    );
}

#[test]
fn standalone_disabled_nested_locals_match_the_retained_setup_facts() {
    let source = "<script setup>const { user: { name }, count: initial = 1, ...rest } = defineProps(['user', 'count']);</script><template>{{ name }} {{ initial }} {{ rest.count }}</template>";
    let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
    let options = crate::ScriptCompileOptions {
        props_destructure: PropsDestructure::False,
        ..Default::default()
    };
    let result =
        crate::compile_script::compile_script(&descriptor, &options, "Widget", false, false)
            .unwrap();
    let bindings = result.bindings.unwrap();
    assert_eq!(
        bindings.bindings.get("name"),
        Some(&BindingType::SetupMaybeRef)
    );
    assert_eq!(
        bindings.bindings.get("initial"),
        Some(&BindingType::SetupConst)
    );
    assert_eq!(
        bindings.bindings.get("rest"),
        Some(&BindingType::SetupConst)
    );
    let returned: Vec<_> = result
        .code
        .lines()
        .map(str::trim)
        .filter(|line| line.starts_with("const __returned__ = "))
        .collect();
    assert_eq!(returned, ["const __returned__ = { initial, name, rest }"]);
}

#[test]
fn disabled_js_default_is_accepted_while_reactive_modes_keep_the_type_diagnostic() {
    let source = "<script setup lang=\"ts\">const { count = \"zero\" } = defineProps<{ count?: number }>();</script><template>{{ count }}</template>";
    let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
    let mut disabled = SfcCompileOptions::default();
    disabled.script.props_destructure = PropsDestructure::False;
    assert!(compile_sfc(&descriptor, disabled).is_ok());
    for mode in [PropsDestructure::True, PropsDestructure::default()] {
        let mut reactive = SfcCompileOptions::default();
        reactive.script.props_destructure = mode;
        let error = compile_sfc(&descriptor, reactive).unwrap_err();
        assert_eq!(
            error.code.as_deref(),
            Some("DEFINE_PROPS_DESTRUCTURE_DEFAULT_TYPE")
        );
    }
}

#[test]
fn standalone_error_mode_reports_authored_sfc_positions_after_preparation() {
    for source in [
        "<script setup>const { count } = defineProps(['count']);</script>",
        "<script setup>\ndefinePage({ name: 'counter' });\n// 😀\nconst { count } = defineProps(['count']);\n</script>",
        "<script setup>\nconst Card = defineLazyHydrationComponent('visible', () => import('./Card.vue'));\ndefinePage({ name: 'counter' });\nconst { count } = defineProps(['count']);\n</script>",
    ] {
        let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
        let options = crate::ScriptCompileOptions {
            props_destructure: PropsDestructure::Error,
            ..Default::default()
        };
        let error =
            crate::compile_script::compile_script(&descriptor, &options, "Widget", false, false)
                .err()
                .unwrap();
        let start = source.find("{ count }").unwrap();
        let loc = error.loc.unwrap();
        assert_eq!((loc.start, loc.end), (start, start + "{ count }".len()));
        let prefix = &source[..start];
        assert_eq!(
            loc.start_line,
            prefix.bytes().filter(|byte| *byte == b'\n').count() + 1
        );
        assert_eq!(
            loc.start_column,
            prefix.rsplit('\n').next().unwrap().encode_utf16().count() + 1
        );
    }
}

#[test]
fn parenthesized_macro_callees_share_the_complete_props_mode_output() {
    for (bare, parenthesized) in [
        (
            "defineProps<{ count: number }>()",
            "((defineProps))<{ count: number }>()",
        ),
        (
            "withDefaults(defineProps<{ count?: number }>(), { count: 1 })",
            "(withDefaults)((defineProps)<{ count?: number }>(), { count: 1 })",
        ),
    ] {
        let source = vize_carton::cstr!(
            "<script setup lang=\"ts\">const {{ count }} = {bare};</script><template><p>{{{{ count }}}}</p></template>"
        );
        let wrapped = vize_carton::cstr!(
            "<script setup lang=\"ts\">const {{ count }} = {parenthesized};</script><template><p>{{{{ count }}}}</p></template>"
        );
        let bare = parse_sfc(&source, SfcParseOptions::default()).unwrap();
        let wrapped = parse_sfc(&wrapped, SfcParseOptions::default()).unwrap();
        for mode in [PropsDestructure::True, PropsDestructure::False] {
            let mut options = SfcCompileOptions::default();
            options.script.props_destructure = mode;
            let ordinary = compile_sfc(&bare, options.clone()).unwrap();
            let parenthesized = compile_sfc(&wrapped, options).unwrap();
            assert_eq!(parenthesized.code, ordinary.code);
            let options = crate::ScriptCompileOptions {
                props_destructure: mode,
                ..Default::default()
            };
            let ordinary =
                crate::compile_script::compile_script(&bare, &options, "Widget", false, false)
                    .unwrap();
            let parenthesized =
                crate::compile_script::compile_script(&wrapped, &options, "Widget", false, false)
                    .unwrap();
            assert_eq!(parenthesized.code, ordinary.code);
        }
        if parenthesized.starts_with("((defineProps))") {
            let mut options = SfcCompileOptions::default();
            options.script.props_destructure = PropsDestructure::Error;
            let error = compile_sfc(&wrapped, options).unwrap_err();
            assert_eq!(error.code.as_deref(), Some("PROPS_DESTRUCTURE_PROHIBITED"));
        }
    }
}

#[test]
fn with_defaults_captures_remain_locals_in_every_props_mode() {
    for init in [
        "withDefaults(defineProps<{ count?: number }>(), { count: 1 })",
        "(withDefaults)((defineProps)<{ count?: number }>(), { count: 1 })",
        "withDefaults((defineProps<{ count?: number }>()), { count: 1 })",
        "withDefaults(defineProps<{ count?: number }>(), { count: 1 }) as any",
    ] {
        let source = vize_carton::cstr!(
            "<script setup lang=\"ts\">const {{ count }} = {init};</script><template>{{{{ count }}}}</template>"
        );
        let descriptor = parse_sfc(&source, SfcParseOptions::default()).unwrap();
        let mut modules = Vec::new();
        let mut scripts = Vec::new();
        for mode in [
            PropsDestructure::True,
            PropsDestructure::False,
            PropsDestructure::Error,
        ] {
            let mut options = SfcCompileOptions::default();
            options.script.props_destructure = mode;
            let result = compile_sfc(&descriptor, options).unwrap();
            assert_eq!(result.map, None);
            assert_eq!(
                result.bindings.unwrap().bindings.get("count"),
                Some(&BindingType::SetupConst)
            );
            modules.push(result.code);
            let options = crate::ScriptCompileOptions {
                props_destructure: mode,
                ..Default::default()
            };
            let result = crate::compile_script::compile_script(
                &descriptor,
                &options,
                "Widget",
                false,
                false,
            )
            .unwrap();
            assert_eq!(
                result.bindings.unwrap().bindings.get("count"),
                Some(&BindingType::SetupConst)
            );
            scripts.push(result.code);
        }
        assert_eq!(modules[0], modules[1]);
        assert_eq!(modules[0], modules[2]);
        assert_eq!(scripts[0], scripts[1]);
        assert_eq!(scripts[0], scripts[2]);
    }
}

#[test]
fn with_defaults_invalid_inner_assertions_keep_authored_locations() {
    for name in ["withDefaults", "withDef\\u0061ults"] {
        let source = vize_carton::cstr!(
            "<script setup lang=\"ts\">\ndefinePage({{name:'counter'}});\nconst {{ count }} = {name}((defineProps<{{count?:number}}>() as {{count?:number}}), {{count:1}});\n</script>"
        );
        let descriptor = parse_sfc(&source, SfcParseOptions::default()).unwrap();
        for mode in [
            PropsDestructure::True,
            PropsDestructure::False,
            PropsDestructure::Error,
        ] {
            let mut options = SfcCompileOptions::default();
            options.script.props_destructure = mode;
            let error = compile_sfc(&descriptor, options).unwrap_err();
            assert_eq!(error.code.as_deref(), Some("WITH_DEFAULTS_DEFINE_PROPS"));
            let loc = error.loc.unwrap();
            assert_eq!(
                &source[loc.start..loc.end],
                "(defineProps<{count?:number}>() as {count?:number})"
            );
            let options = crate::ScriptCompileOptions {
                props_destructure: mode,
                ..Default::default()
            };
            let error = crate::compile_script::compile_script(
                &descriptor,
                &options,
                "Widget",
                false,
                false,
            )
            .err()
            .unwrap();
            let loc = error.loc.unwrap();
            assert_eq!(
                &source[loc.start..loc.end],
                "(defineProps<{count?:number}>() as {count?:number})"
            );
        }
    }
}
