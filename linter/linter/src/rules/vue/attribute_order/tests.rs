use super::AttributeOrder;
use crate::linter::Linter;
use crate::rule::RuleRegistry;

fn create_linter() -> Linter {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(AttributeOrder));
    Linter::with_registry(registry)
}

#[test]
fn test_valid_order() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<div v-if="show" id="main" ref="el" :class="cls" @click="onClick"></div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn global_id_precedes_unique_key_and_ref() {
    let linter = create_linter();
    let valid = linter.lint_template(
        r#"<div v-for="item in items" :id="item.k" :key="item.k" ref="el" class="x" />"#,
        "test.vue",
    );
    assert_eq!(valid.warning_count, 0, "got: {:?}", valid.diagnostics);

    let invalid = linter.lint_template(
        r#"<div v-for="item in items" :key="item.k" :id="item.k" class="x" />"#,
        "test.vue",
    );
    assert_eq!(invalid.warning_count, 1, "got: {:?}", invalid.diagnostics);
}

#[test]
fn directives_participate_in_ordering() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<div @click="onClick" v-if="show"></div>"#, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn reports_late_directive_groups() {
    let linter = create_linter();
    for source in [
        r#"<div class="panel" v-if="show"></div>"#,
        r#"<button @click="save" :disabled="busy"></button>"#,
        r#"<CopyButton showLabel v-model:copied="copied" />"#,
        r#"<div class="panel" v-ripple></div>"#,
    ] {
        let result = linter.lint_template(source, "test.vue");
        assert_eq!(result.warning_count, 1, "{source}");
    }
}

#[test]
fn tracks_highest_seen_category() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<Comp @keydown.meta.s.prevent="save" :show="show" :size="size"></Comp>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 2);
}

#[test]
fn adjacent_object_v_bind_does_not_force_its_own_order() {
    let linter = create_linter();
    for source in [
        r#"<Comp v-bind="attrs" v-model="value" />"#,
        r#"<Comp v-bind="attrs" :id="id" />"#,
        r#"<Comp v-bind="attrs" :is="kind" />"#,
    ] {
        let result = linter.lint_template(source, "test.vue");
        assert_eq!(result.warning_count, 0, "{source}");
    }
}

#[test]
fn trailing_object_v_bind_preserves_caller_override_precedence() {
    let linter = create_linter();
    for source in [
        r#"<button type="button" class="base-button" @click="onClick" v-bind="attrs" />"#,
        r#"<Comp v-if="show" @finish="finish" v-bind="attrs" />"#,
    ] {
        let result = linter.lint_template(source, "test.vue");
        assert_eq!(
            result.warning_count, 0,
            "{source}: {:?}",
            result.diagnostics
        );
    }
}

#[test]
fn paired_object_listeners_and_bindings_preserve_merge_precedence() {
    let linter = create_linter();
    for (source, expected) in [
        (
            r#"<component v-if="component" v-bind="props" v-on="events" :is="component" :can-cancel="canCancel" @close="close" />"#,
            2,
        ),
        (
            r#"<md-button class="target" v-on="$listeners" v-bind="$attrs" @click="handleClick" />"#,
            0,
        ),
    ] {
        let result = linter.lint_template(source, "test.vue");
        assert_eq!(
            result.warning_count, expected,
            "{source}: {:?}",
            result.diagnostics
        );
        let binding_start = source.find("v-bind").unwrap() as u32;
        assert!(
            result
                .diagnostics
                .iter()
                .all(|diagnostic| diagnostic.start != binding_start),
            "{source}: {:?}",
            result.diagnostics
        );
    }
}

#[test]
fn test_valid_v_for_before_v_if() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<template v-for="item in items" :key="item.id"><div v-if="item.visible"></div></template>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn static_attributes_still_enforce_category_order() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<div class="list" id="list"></div>"#, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn static_vue_two_slot_attributes_use_unique_group() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<div slot="header" class="panel"></div><div class="panel" slot-scope="scope"></div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 1);

    let result = linter.lint_template(r#"<template slot-scope="props" slot="item" />"#, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn glyph_output_lints_clean_for_ordered_directives_and_static_slots() {
    let cases = [
        r#"<div v-show="open" v-once id="help" v-tooltip:dialog="tip" class="_button"></div>"#,
        r#"<Comp #default="{ x }" :data="d"></Comp>"#,
        r#"<div class="panel" slot="header"></div>"#,
    ];

    for source in cases {
        let formatted =
            vize_formatter::format_template(source, &vize_formatter::FormatOptions::default())
                .expect("formatting must succeed");
        let result = create_linter().lint_template(&formatted, "test.vue");
        assert_eq!(result.warning_count, 0, "{formatted}");
    }
}

#[test]
fn vue_two_scoped_slot_attributes_order_as_directives() {
    let linter = create_linter();
    for (source, expected) in [
        (r#"<div v-model="value" slot-scope="scope" />"#, 0),
        (r#"<div v-focus slot-scope="scope" />"#, 0),
        (r#"<template scope="scope" v-focus />"#, 0),
        (r#"<div slot-scope="scope" :key="key" />"#, 1),
        (r#"<div class="panel" scope="scope" v-focus />"#, 1),
    ] {
        let result = linter.lint_template(source, "test.vue");
        assert_eq!(
            result.warning_count, expected,
            "{source}: {:?}",
            result.diagnostics
        );
    }
}
