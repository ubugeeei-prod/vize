//! Vue 2 dialect payloads at L1→L2 lowering (P2-9 installment 7).
//!
//! The legalizing pass is a later PR; this suite pins that the
//! lowering admits `.sync` / `slot-scope` / pipe filters as dialect
//! ops and expressions under Vue 2, and that Vue 3 stays inert.

use crate::support;

use support::{artifact, artifact_caps, assert_sound, assert_sound_caps};
use vize_ir_l1_to_l2::LegacyCaps;
use vize_shared_lib::config::VueVersion;

fn vue2() -> LegacyCaps {
    LegacyCaps::for_version(VueVersion::V2)
}

#[test]
fn vue3_leaves_sync_as_a_bind_modifier() {
    let source = r#"<Comp :title.sync="heading"/>"#;
    let art = artifact(source);
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=2\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.component Comp @0:29\n\
         \x20 ui.bind name=\"title\" mods=\"sync\" value=js(\"heading\" @19:26) @6:27\n\
         \n"
    );
    assert_sound(source, "vue3-sync-inert");
}

#[test]
fn vue2_admits_sync_as_the_dialect_op() {
    let source = r#"<Comp :title.sync="heading"/>"#;
    let art = artifact_caps(source, vue2());
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=2\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.component Comp @0:29\n\
         \x20 vue.sync name=\"title\" value=js(\"heading\" @19:26) @6:27\n\
         \n"
    );
    assert_sound_caps(source, vue2(), "vue2-sync");
}

#[test]
fn vue2_keeps_non_sync_bind_modifiers_on_the_dialect_op() {
    let source = r#"<Comp :title.sync.camel="heading"/>"#;
    let art = artifact_caps(source, vue2());
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=2\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.component Comp @0:35\n\
         \x20 vue.sync name=\"title\" mods=\"camel\" value=js(\"heading\" @25:32) @6:33\n\
         \n"
    );
    assert_sound_caps(source, vue2(), "vue2-sync-camel");
}

#[test]
fn vue2_leaves_dynamic_sync_as_bind() {
    let source = r#"<Comp :[foo].sync="heading"/>"#;
    let art = artifact_caps(source, vue2());
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=2\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.component Comp @0:29\n\
         \x20 ui.bind name=js(\"foo\" @8:11) mods=\"sync\" value=js(\"heading\" @19:26) @6:27\n\
         \n"
    );
    assert_sound_caps(source, vue2(), "vue2-dynamic-sync");
}

#[test]
fn vue3_reads_a_pipe_as_js() {
    let source = "{{msg | cap}}";
    let art = artifact(source);
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=1\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.interpolation js(\"msg | cap\" @2:11) @0:13\n\
         \n"
    );
    assert_sound(source, "vue3-pipe-js");
}

#[test]
fn vue2_admits_a_pipe_as_the_filter_expression() {
    let source = "{{msg | cap}}";
    let art = artifact_caps(source, vue2());
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=1\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.interpolation vue.filter(\"msg | cap\" @2:11) @0:13\n\
         \n"
    );
    assert_sound_caps(source, vue2(), "vue2-filter");
}

#[test]
fn vue3_leaves_slot_scope_as_an_attribute() {
    let source = r#"<Comp><template slot-scope="props">x</template></Comp>"#;
    let art = artifact(source);
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=3\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.component Comp @0:54\n\
         \x20 ui.element template @6:47\n\
         \x20   attr slot-scope=\"props\" @16:34\n\
         \x20   ui.text \"x\" @35:36\n\
         \n"
    );
    assert_sound(source, "vue3-slot-scope-inert");
}

#[test]
fn vue2_admits_slot_scope_as_the_dialect_op() {
    let source = r#"<Comp><template slot-scope="props">x</template></Comp>"#;
    let art = artifact_caps(source, vue2());
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=4\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.component Comp @0:54\n\
         \x20 ui.element template @6:47\n\
         \x20   vue.slot-scope params=js(\"props\" @28:33) @16:34\n\
         \x20   ui.text \"x\" @35:36\n\
         \n"
    );
    assert_eq!(art.scopes.len(), 1);
    assert_sound_caps(source, vue2(), "vue2-slot-scope");
}

#[test]
fn vue2_consumes_the_companion_slot_attribute() {
    let source = r#"<Comp><template slot="header" slot-scope="props">x</template></Comp>"#;
    let art = artifact_caps(source, vue2());
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=4\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.component Comp @0:68\n\
         \x20 ui.element template @6:61\n\
         \x20   vue.slot-scope name=\"header\" params=js(\"props\" @42:47) @30:48\n\
         \x20   ui.text \"x\" @49:50\n\
         \n"
    );
    assert_sound_caps(source, vue2(), "vue2-slot-scope-named");
}

#[test]
fn vue2_leaves_slot_scope_when_v_slot_is_already_authored() {
    let source = r#"<Comp><template v-slot:header slot-scope="props">x</template></Comp>"#;
    let art = artifact_caps(source, vue2());
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=4\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.component Comp @0:68\n\
         \x20 ui.element template @6:61\n\
         \x20   attr slot-scope=\"props\" @30:48\n\
         \x20   ui.slot-content name=\"header\" @16:29\n\
         \x20   ui.text \"x\" @49:50\n\
         \n"
    );
    assert_sound_caps(source, vue2(), "vue2-slot-scope-conflict");
}

#[test]
fn vue1_admits_filters_but_not_sync() {
    let caps = LegacyCaps::for_version(VueVersion::V1);
    let sync = artifact_caps(r#"<Comp :title.sync="heading"/>"#, caps);
    assert_eq!(
        sync.folio,
        "[l2-dump-v2]\n\
         ops=2\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.component Comp @0:29\n\
         \x20 ui.bind name=\"title\" mods=\"sync\" value=js(\"heading\" @19:26) @6:27\n\
         \n"
    );
    let filter = artifact_caps("{{msg | cap}}", caps);
    assert_eq!(
        filter.folio,
        "[l2-dump-v2]\n\
         ops=1\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.interpolation vue.filter(\"msg | cap\" @2:11) @0:13\n\
         \n"
    );
    assert_sound_caps("{{msg | cap}}", caps, "vue1-filter");
}

#[test]
fn vue2_admits_a_pipe_on_a_bind_value() {
    let source = r#"<div :id="raw | formatId"/>"#;
    let art = artifact_caps(source, vue2());
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=2\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.element div @0:27\n\
         \x20 ui.bind name=\"id\" value=vue.filter(\"raw | formatId\" @10:24) @5:25\n\
         \n"
    );
    assert_sound_caps(source, vue2(), "vue2-bind-filter");
}

#[test]
fn vue2_reads_an_event_handler_pipe_as_js() {
    let source = r#"<div @click="left | right"/>"#;
    let art = artifact_caps(source, vue2());
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=2\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.element div @0:28\n\
         \x20 ui.on name=\"click\" handler=js(\"left | right\" @13:25) @5:26\n\
         \n"
    );
    assert_sound_caps(source, vue2(), "vue2-on-bitwise-or");
}

#[test]
fn vue2_scope_on_template_is_the_dialect_op() {
    let source = r#"<Comp><template scope="props">x</template></Comp>"#;
    let art = artifact_caps(source, vue2());
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=4\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.component Comp @0:49\n\
         \x20 ui.element template @6:42\n\
         \x20   vue.slot-scope params=js(\"props\" @23:28) @16:29\n\
         \x20   ui.text \"x\" @30:31\n\
         \n"
    );
    assert_sound_caps(source, vue2(), "vue2-template-scope");
}

#[test]
fn vue2_scope_on_a_div_stays_an_attribute() {
    let source = r#"<div scope="props">x</div>"#;
    let art = artifact_caps(source, vue2());
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=2\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.element div @0:26\n\
         \x20 attr scope=\"props\" @5:18\n\
         \x20 ui.text \"x\" @19:20\n\
         \n"
    );
    assert_sound_caps(source, vue2(), "vue2-div-scope");
}

#[test]
fn vue2_slot_scope_on_a_div_is_the_dialect_op() {
    let source = r#"<div slot-scope="props">x</div>"#;
    let art = artifact_caps(source, vue2());
    assert_eq!(
        art.folio,
        "[l2-dump-v2]\n\
         ops=3\n\
         \n\
         [l2-dump-v2.ops]\n\
         ui.element div @0:31\n\
         \x20 vue.slot-scope params=js(\"props\" @17:22) @5:23\n\
         \x20 ui.text \"x\" @24:25\n\
         \n"
    );
    assert_sound_caps(source, vue2(), "vue2-div-slot-scope");
}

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
