use vize_carton::Allocator;
use vize_croquis::{Analyzer, AnalyzerOptions};

use super::super::{FallthroughComponentScope, fallthrough_props_type_ref};
use crate::virtual_ts::types::{VirtualTsCheckOptions, VirtualTsOptions};

const FORWARDED: Option<&str> = Some("Partial<$ComponentFallthroughProps<typeof Bar>>");

/// The fallthrough props of a component that disables `inheritAttrs` and
/// imports `Bar` after `imports`, with strict component attrs on or off.
fn forwarded(imports: &str, template: &str, strict: bool) -> Option<vize_carton::String> {
    let allocator = Allocator::new();
    let (root, _) = vize_armature::parse(&allocator, template);
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(
        vize_carton::cstr!(
            "{imports}\nimport Bar from './Bar.vue'\ndefineOptions({{ inheritAttrs: false }})"
        )
        .as_str(),
    );
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();
    let options = VirtualTsOptions::default();
    let type_imports = Default::default();
    let checks = VirtualTsCheckOptions {
        check_unknown_props: true,
        fallthrough_attributes: true,
        fallthrough_attributes_specified: true,
        strict_component_attrs: strict,
        ..Default::default()
    };
    let scope = FallthroughComponentScope::new(&summary, &options, &type_imports, checks);
    fallthrough_props_type_ref(&scope, Some(&root), false)
}

const VUE: &str = "import { mergeProps } from 'vue'";

#[test]
fn attrs_passed_to_vue_merge_props_are_forwarded() {
    for template in [
        r#"<Bar :="mergeProps($attrs)" />"#,
        r#"<Bar v-bind="mergeProps({}, $attrs)" />"#,
        r#"<Bar v-bind="mergeProps(activator, ($attrs), { class: 'x' })" />"#,
        r#"<Bar v-bind="mergeProps(activator, mergeProps($attrs))" />"#,
        r#"<Bar v-bind="{ id: 'x', ...mergeProps(activator, $attrs) }" />"#,
        r#"<div><Bar v-bind="mergeProps($attrs)" /></div>"#,
        // A slot binding of another name, and the element's own slot props,
        // leave the import in scope.
        r#"<div><template v-slot="{ props }"><Bar v-bind="mergeProps(props, $attrs)" /></template></div>"#,
        r#"<Bar v-slot="{ mergeProps }" v-bind="mergeProps($attrs)" />"#,
    ] {
        assert_eq!(
            forwarded(VUE, template, true).as_deref(),
            FORWARDED,
            "{template}"
        );
    }
    assert_eq!(
        forwarded(
            "import { mergeProps as merge } from 'vue'",
            r#"<Bar v-bind="merge($attrs)" />"#,
            true
        )
        .as_deref(),
        FORWARDED
    );
}

#[test]
fn only_vue_merge_props_given_attrs_forwards_them() {
    for (imports, template) in [
        // Not a direct argument of the call.
        (VUE, r#"<Bar v-bind="mergeProps(pick($attrs))" />"#),
        (VUE, r#"<Bar v-bind="mergeProps($attrs.class)" />"#),
        (VUE, r#"<Bar v-bind="mergeProps(...[$attrs])" />"#),
        (VUE, r#"<Bar v-bind="{ attrs: mergeProps($attrs) }" />"#),
        // Another callee: unrelated, foreign, aliased away, type-only.
        (VUE, r#"<Bar v-bind="pick($attrs)" />"#),
        (
            "import { mergeProps } from './merge'",
            r#"<Bar v-bind="mergeProps($attrs)" />"#,
        ),
        (
            "import { mergeProps as merge } from 'vue'",
            r#"<Bar v-bind="mergeProps($attrs)" />"#,
        ),
        (
            "import type { mergeProps } from 'vue'",
            r#"<Bar v-bind="mergeProps($attrs)" />"#,
        ),
        (
            "const mergeProps = (value: object) => value",
            r#"<Bar v-bind="mergeProps($attrs)" />"#,
        ),
        // A template scope rebinds the name.
        (
            VUE,
            r#"<template v-for="mergeProps in merges"><Bar v-bind="mergeProps($attrs)" /></template>"#,
        ),
        (
            VUE,
            r#"<Bar v-for="(mergeProps, i) in merges" v-bind="mergeProps($attrs)" />"#,
        ),
        (
            VUE,
            r#"<div><template #default="{ mergeProps }"><Bar v-bind="mergeProps($attrs)" /></template></div>"#,
        ),
        // Not an expression.
        (VUE, r#"<Bar v-bind="mergeProps($attrs" />"#),
    ] {
        assert_eq!(
            forwarded(imports, template, true),
            None,
            "{imports} {template}"
        );
    }
}

/// Without strict component attrs the generated surface is unchanged: only
/// `$attrs` itself and its spreads forward.
#[test]
fn merge_props_forwards_only_under_strict_component_attrs() {
    assert_eq!(
        forwarded(VUE, r#"<Bar :="mergeProps($attrs)" />"#, false),
        None
    );
    assert_eq!(
        forwarded(VUE, r#"<Bar :="{ ...$attrs }" />"#, false).as_deref(),
        FORWARDED
    );
}
