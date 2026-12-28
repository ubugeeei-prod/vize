//! Missing and empty directive values across dialects at L1→L2
//! lowering: historical empty getters, dynamic shorthand, Vue 2
//! consumed selectors, and slot carriers versus slot outlets.

use crate::support;

use support::{artifact, artifact_caps};
use vize_ir_l1_to_l2::LegacyCaps;
use vize_shared_lib::config::VueVersion;

#[test]
fn historical_empty_bind_getters_are_not_modern_missing_bindings() {
    for dialect in [
        VueVersion::V0_10,
        VueVersion::V0_11,
        VueVersion::V1,
        VueVersion::V2,
        VueVersion::V2_7,
        VueVersion::V3,
        VueVersion::V4,
    ] {
        for (source, vue2_exception) in [
            (r#"<input v-model="x" :type=" ">"#, true),
            (r#"<input v-bind:type=" " v-model="x">"#, true),
            (r#"<input v-model="x" :type="">"#, false),
            (r#"<input :type=" ">"#, false),
            (r#"<input v-model.trim="x" :type=" ">"#, false),
            (r#"<input v-model="x" :type.prop=" ">"#, false),
            (r#"<div :class=""></div>"#, true),
            (r#"<div v-bind:style="  "></div>"#, true),
            (r#"<div :key=""></div>"#, true),
            (r#"<div v-bind:ref="  "></div>"#, true),
            (r#"<div :slot=""></div>"#, true),
            (r#"<div :is=""></div>"#, true),
            (r#"<div :key.prop=""></div>"#, false),
            (r#"<div :ref.prop=""></div>"#, false),
            (r#"<div :slot.camel=""></div>"#, false),
            (r#"<div :is.sync=""></div>"#, false),
            (r#"<div :class.prop=""></div>"#, false),
            (r#"<div :style.sync=""></div>"#, false),
            (r#"<div :id=""></div>"#, false),
            (r#"<div :[arg]=""></div>"#, false),
            ("<div v-bind></div>", false),
            ("<div :[arg]></div>", false),
        ] {
            let early = matches!(
                dialect,
                VueVersion::V0_10 | VueVersion::V0_11 | VueVersion::V1
            );
            let vue2 = matches!(dialect, VueVersion::V2 | VueVersion::V2_7);
            let artifact = artifact_caps(source, LegacyCaps::for_version(dialect));
            assert_eq!(
                artifact
                    .diagnostics
                    .iter()
                    .any(|error| error.message.as_str() == "v-bind is missing expression."),
                !(early || vue2 && vue2_exception),
                "{dialect:?}: {source}: {:?}",
                artifact.diagnostics
            );
        }
    }
}

#[test]
fn structural_templates_check_dynamic_shorthand_before_unwrapping() {
    for (source, argument) in [
        (r#"<template v-if="a" :[k]><p></p></template>"#, "[k]"),
        (
            r#"<template v-for="x in xs" :[k]><p></p></template>"#,
            "[k]",
        ),
        (r#"<C><template #a :[k]>x</template></C>"#, "[k]"),
        (r#"<template v-if="a" :[key]><p></p></template>"#, "[key]"),
    ] {
        let result = artifact(source);
        let mut errors = result.diagnostics.iter().filter(|diagnostic| {
            diagnostic.message.as_str()
                == "v-bind with same-name shorthand only allows static argument."
        });
        let error = errors.next().expect(source);
        assert_eq!(
            source.get(error.span.start as usize..error.span.end as usize),
            Some(argument)
        );
        assert!(errors.next().is_none());
        assert!(
            !result
                .diagnostics
                .iter()
                .any(|d| d.message.as_str() == "v-bind is missing expression.")
        );
    }
}

#[test]
fn ordinary_dynamic_shorthand_reports_argument_then_missing_value() {
    let source = "<div :[key]></div>";
    let result = artifact(source);
    let diagnostics: Vec<_> = result
        .diagnostics
        .iter()
        .map(|d| (d.message.as_str(), d.span.start, d.span.end))
        .collect();
    assert_eq!(
        diagnostics,
        [
            (
                "v-bind with same-name shorthand only allows static argument.",
                6,
                11
            ),
            ("v-bind is missing expression.", 5, 11),
        ]
    );
}

#[test]
fn vue2_model_input_consumes_only_the_selected_type_aliases() {
    for (source, remaining) in [
        (r#"<input v-model="x" :type=" " v-bind:type=" ">"#, 1),
        (r#"<input v-model="x" :type="" v-bind:type=" ">"#, 0),
        (r#"<input v-model="x" v-bind:type=" " :type="">"#, 0),
        (r#"<input v-model="x" v-bind:type=" " :type=" ">"#, 1),
        (r#"<input v-model="x" :type=" " v-bind:type="">"#, 1),
    ] {
        for dialect in [VueVersion::V2, VueVersion::V2_7, VueVersion::V3] {
            let result = artifact_caps(source, LegacyCaps::for_version(dialect));
            let missing = result
                .diagnostics
                .iter()
                .filter(|d| d.message.as_str() == "v-bind is missing expression.")
                .count();
            assert_eq!(
                missing,
                if dialect == VueVersion::V3 {
                    2
                } else {
                    remaining
                },
                "{dialect:?}: {source}"
            );
        }
    }
}

#[test]
fn vue2_modified_slot_and_component_selectors_do_not_consume_empty_bindings() {
    for (source, modified) in [
        (r#"<component :is.prop=""></component>"#, true),
        (r#"<div><slot :name.prop=""/></div>"#, true),
        (r#"<component :is=""></component>"#, false),
        (r#"<div><slot :name=""/></div>"#, false),
    ] {
        for dialect in [VueVersion::V2, VueVersion::V2_7, VueVersion::V3] {
            let result = artifact_caps(source, LegacyCaps::for_version(dialect));
            assert_eq!(
                result
                    .diagnostics
                    .iter()
                    .any(|d| d.message.as_str() == "v-bind is missing expression."),
                dialect != VueVersion::V3 && modified,
                "{dialect:?}: {source}"
            );
        }
    }
}

#[test]
fn vue2_branch_consumed_keys_preserve_modifier_diagnostics() {
    for (source, legacy_missing) in [
        (r#"<div v-if="ok" :key.prop=""></div>"#, true),
        (r#"<div v-if="ok" :key=""></div>"#, false),
        (r#"<div v-if="ok" :[key]=""></div>"#, true),
        (
            r#"<div v-if="ok"></div><div v-else :key.prop=""></div>"#,
            true,
        ),
    ] {
        for dialect in [VueVersion::V2, VueVersion::V2_7, VueVersion::V3] {
            let result = artifact_caps(source, LegacyCaps::for_version(dialect));
            assert_eq!(
                result
                    .diagnostics
                    .iter()
                    .any(|d| d.message.as_str() == "v-bind is missing expression."),
                dialect == VueVersion::V3 || legacy_missing,
                "{dialect:?}: {source}"
            );
        }
    }
}

#[test]
fn slot_template_carriers_do_not_validate_unapplied_listeners_or_show() {
    for (source, expected) in [
        (
            "<Child><template #default @click v-show><div /></template></Child>",
            &[][..],
        ),
        (
            "<Child @click v-show />",
            &[
                "v-on is missing expression.",
                "v-show is missing expression.",
            ][..],
        ),
        ("<slot @click />", &["v-on is missing expression."][..]),
    ] {
        let result = artifact(source);
        let messages = result
            .diagnostics
            .iter()
            .map(|d| d.message.as_str())
            .filter(|message| {
                matches!(
                    *message,
                    "v-on is missing expression." | "v-show is missing expression."
                )
            })
            .collect::<Vec<_>>();
        assert_eq!(messages, expected, "{source}");
    }
}
