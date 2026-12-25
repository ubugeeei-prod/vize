//! #6258: an expectation's interval holds the listeners of its native owner
//! and the replayed checks of its slot-loop component, and no sibling's.

use super::super::protocol::DIRECTIVE_POLICY_EXPECT;
use super::transform;
use vize_shared_lib::String;

const SCRIPT: &str = "<script setup lang=\"ts\">\nimport { ref } from 'vue'\nimport Frame from './Frame.vue'\nimport Item from './Item.vue'\nconst items = ref([])\nconst memo = 'x'\nconst onUpdate = (value: string) => console.log(value)\n</script>\n";

/// Which generated `needles` start inside the expectation's interval.
fn covered(template: &str, needles: &[&str]) -> Vec<bool> {
    let source = format!("{SCRIPT}<template>\n{template}\n</template>\n");
    let result = transform(&source);
    let directives = result.diagnostic_directives.unwrap();
    let [_, _, start, end, _, _] = directives
        .directives
        .iter()
        .find(|row| row.0[4] == DIRECTIVE_POLICY_EXPECT)
        .unwrap()
        .0;
    let text = result.text.as_str();
    needles
        .iter()
        .map(|needle| {
            let at = text.find(needle).unwrap();
            start <= at && at < end
        })
        .collect()
}

#[test]
fn native_listener_follows_its_bindings_before_a_bound_sibling() {
    let owner = "<input :value=\"memo\" @change=\"(event) => onUpdate(event?.target?.value)\" />";
    let needles = [
        "$NativeElement<\"input\">, \"value\"> = (",
        "(event) => onUpdate(event?.target?.value)",
        "$NativeElement<\"p\">, \"title\"> = (",
    ];
    for template in [
        format!(
            "  <div>\n    <!-- @vue-expect-error -->{owner}\n    <p :title=\"memo\" />\n  </div>"
        ),
        format!(
            "  <ul><li v-for=\"row in items\" :key=\"row\">\n    <!-- @vue-expect-error -->{owner}\n    <p :title=\"row\" />\n  </li></ul>"
        ),
    ] {
        assert_eq!(
            covered(&template, &needles),
            [true, true, false],
            "{template}"
        );
    }
}

#[test]
fn slot_loop_component_replay_follows_its_bindings() {
    let template = "  <Frame><template #menu>\n    <!-- @vue-expect-error --><Item v-for=\"item in items\" :key=\"item.key\" name=\"a\" />\n    <Item :name=\"memo\" />\n  </template></Frame>\n  <p :title=\"memo\" />";
    let needles = [
        "items);\n    for (const [item] of",
        "({ key: (item.key) })",
        "\"name\": \"a\"",
        "\"name\": (undefined as unknown as __vize_binding_read)(memo),",
        "as unknown as __Frame_Check_2)(",
        "$NativeElement<\"p\">, \"title\"> = (",
    ];
    assert_eq!(
        covered(template, &needles),
        [true, true, true, false, false, false]
    );
}

#[test]
fn an_owners_binding_call_stays_before_its_listener() {
    let template = r#"  <div>
    <!-- @vue-expect-error --><input :value="String(memo)" @change="(event) => onUpdate(event?.target?.value)" />
    <p :title="memo.nope" />
  </div>"#;
    let needles = [
        "$NativeElement<\"input\">, \"value\"> = (",
        "(event) => onUpdate(event?.target?.value)",
        "$NativeElement<\"p\">, \"title\"> = (",
    ];
    assert_eq!(covered(template, &needles), [true, true, false]);
    let source = format!("{SCRIPT}<template>\n{template}\n</template>\n");
    let text = transform(&source).text;
    assert!(text.find(needles[0]).unwrap() < text.find(needles[1]).unwrap());
    assert!(text.find(needles[1]).unwrap() < text.find(needles[2]).unwrap());
}

#[test]
fn a_render_time_call_keeps_the_listener_after_the_sibling() {
    // A sibling call could be an assertion that narrows what the listener
    // captures. A stationary binding must not bypass this or nested effects.
    for (value, title) in [
        ("memo", "String(memo)"),
        ("String(memo)", "String(memo)"),
        ("String(String(memo))", "memo"),
        ("String(memo = 'y')", "memo"),
    ] {
        let template = format!(
            r#"  <div>
    <!-- @vue-expect-error --><input :value="{value}" @change="(event) => onUpdate(event?.target?.value)" />
    <p :title="{title}" />
  </div>"#
        );
        let source = format!("{SCRIPT}<template>\n{template}\n</template>\n");
        let text = transform(&source).text;
        let sibling = text.find("$NativeElement<\"p\">, \"title\">").unwrap();
        let listener = text.find("// @change handler").unwrap();
        assert!(sibling < listener, "{template}");
    }
}

const OWNER_SCRIPT: &str = "<script setup lang=\"ts\">\nimport { ref } from 'vue'\nimport Frame from './Frame.vue'\nimport Item from './Item.vue'\nconst items = ref([])\nconst typed = ref([{ id: 1 }])\nconst memo = 'x'\nconst flag = memo === 'x'\nconst onPick = (value: string) => console.log(value)\nconst onUpdate = (value: string) => console.log(value)\n</script>\n";

/// Which generated `needles` start inside the expectation's interval, in the
/// diagnostics projection a `tsc` host checks.
fn owner_covered(header: &str, template: &str, needles: &[&str]) -> Vec<bool> {
    let source = format!("{header}{OWNER_SCRIPT}<template>\n{template}\n</template>\n");
    let result = super::super::transform_with_diagnostic_ownership(
        std::path::Path::new("/project/App.vue"),
        &source,
        super::super::ContentMapperTransformOptions::default().with_diagnostics_only(true),
        None,
        Some(Default::default()),
    )
    .unwrap();
    let directives = result.diagnostic_directives.unwrap();
    let [_, _, start, end, _, _] = directives
        .directives
        .iter()
        .find(|row| row.0[4] == DIRECTIVE_POLICY_EXPECT)
        .unwrap()
        .0;
    let text = result.text.as_str();
    needles
        .iter()
        .map(|needle| {
            let at = text.find(needle).unwrap();
            start <= at && at < end
        })
        .collect()
}

#[test]
fn closure_component_listener_and_replay_follow_its_bindings() {
    let template = "  <Frame><template #menu>\n    <!-- @vue-expect-error --><Item v-for=\"item in items\" :key=\"item.key\" name=\"a\" @pick=\"onPick\" />\n    <p :title=\"memo\" />\n  </template></Frame>";
    let needles = [
        "({ key: (item.key) })",
        "= (onPick);",
        "const __vize_prop_check_0_name",
        "$NativeElement<\"p\">, \"title\"> = (",
    ];
    assert_eq!(
        owner_covered("", template, &needles),
        [true, true, true, false]
    );
}

#[test]
fn a_loop_component_owns_its_tag_and_not_its_children() {
    // Element locations own their opening tag; slot content stays in place.
    let template = "  <!-- @vue-expect-error --><Item v-for=\"item in typed\" name=\"a\" @pick=\"onPick\">{{ item.nope }}</Item>";
    let needles = [
        "= (onPick);",
        "const __vize_prop_check_0_name",
        "void (item.nope)",
    ];
    assert_eq!(owner_covered("", template, &needles), [true, true, false]);
}

#[test]
fn bindingless_closure_component_keeps_its_listener_with_its_replay() {
    let template = "  <Frame><template #menu>\n    <!-- @vue-expect-error --><Item name=\"a\" @pick=\"(v) => onUpdate(v)\" />\n    <Item :name=\"memo\" />\n  </template></Frame>";
    let needles = [
        "(v) => onUpdate(v)",
        "const __vize_prop_check_0_name",
        "const __vize_prop_check_1_name",
    ];
    assert_eq!(owner_covered("", template, &needles), [true, true, false]);
}

#[test]
fn guarded_and_destructured_owners_keep_their_listener() {
    let owner = "<input :value=\"memo\" @change=\"(event) => onUpdate(event?.target?.value)\" />";
    let needles = [
        "$NativeElement<\"input\">, \"value\"> = (",
        "// @change handler",
        "$NativeElement<\"p\">, \"title\"> = (",
    ];
    for template in [
        format!(
            "  <div>\n    <!-- @vue-expect-error -->{}\n    <p :title=\"memo\" />\n  </div>",
            owner.replace("<input ", "<input v-if=\"flag\" ")
        ),
        format!(
            "  <div v-if=\"flag\">\n    <!-- @vue-expect-error -->{owner}\n    <p :title=\"memo\" />\n  </div>"
        ),
        format!(
            "  <ul><li v-for=\"{{ id }} in typed\" :key=\"id\">\n    <!-- @vue-expect-error -->{owner}\n    <p :title=\"memo\" />\n  </li></ul>"
        ),
    ] {
        assert_eq!(
            owner_covered("", &template, &needles),
            [true, true, false],
            "{template}"
        );
    }
}

#[test]
fn an_owner_cut_by_its_else_branch_keeps_its_order() {
    // Splicing after the v-if branch would cut the chain apart.
    let template = "  <div>\n    <!-- @vue-expect-error --><input v-if=\"flag\" :value=\"memo\" @change=\"(event) => onUpdate(event?.target?.value)\" />\n    <p v-else :title=\"memo\" />\n  </div>";
    let source = format!("{OWNER_SCRIPT}<template>\n{template}\n</template>\n");
    let text = transform(&source).text;
    let sibling = text.find("$NativeElement<\"p\">, \"title\">").unwrap();
    let listener = text.find("// @change handler").unwrap();
    assert_eq!(sibling < listener, true);
}

#[test]
fn unknown_prop_name_checks_follow_their_native_owner() {
    let needles = [
        "$NativeElement<\"p\">, \"title\"> = (",
        "{ \"nope\": undefined as never }",
        "$NativeElement<\"input\">, \"value\"> = (",
    ];
    for template in [
        "  <div>\n    <p :title=\"memo\" />\n    <!-- @vue-expect-error --><input :nope=\"memo\" :value=\"memo\" />\n  </div>",
        "  <ul><li v-for=\"row in typed\" :key=\"row.id\">\n    <p :title=\"memo\" />\n    <!-- @vue-expect-error --><input :nope=\"memo\" :value=\"memo\" />\n  </li></ul>",
    ] {
        assert_eq!(
            owner_covered("<!-- @checkUnknownProps true -->\n", template, &needles),
            [false, true, true],
            "{template}"
        );
    }
}

#[test]
fn listener_owner_splices_preserve_whole_stream_interpolation_isolation() {
    for (reads, chunks) in [(511, vec![]), (512, vec![128; 4]), (8192, vec![128; 64])] {
        let mut template = String::default();
        for index in 0..reads {
            template.push_str(&format!("<p>{{{{ memo + {index} }}}}</p>\n"));
            if (index + 1) % 128 == 0 {
                template.push_str(
                    "<!-- @vue-expect-error --><Item name=\"a\" @pick=\"() => memo.nope\" />\n",
                );
            }
        }
        // A bindingless slot component anchors at its tag, between reads.
        let source = format!(
            "{OWNER_SCRIPT}<template>\n<Frame><template #menu>\n{template}</template></Frame>\n</template>\n"
        );
        let result = super::super::transform_with_diagnostic_ownership(
            std::path::Path::new("/project/App.vue"),
            &source,
            super::super::ContentMapperTransformOptions::default().with_diagnostics_only(true),
            None,
            Some(Default::default()),
        )
        .unwrap();
        let actual_chunks = result
            .text
            .split("void (() => {\n")
            .skip(1)
            .map(|chunk| {
                chunk
                    .split_once("});")
                    .unwrap()
                    .0
                    .lines()
                    .filter(|line| line.trim().starts_with("void (memo + "))
                    .count()
            })
            .collect::<Vec<_>>();
        assert_eq!(actual_chunks, chunks, "{reads} reads");
        let actual_reads = result
            .text
            .lines()
            .filter_map(|line| {
                let (read, _) = line.trim().strip_prefix("void (memo + ")?.split_once(')')?;
                Some(read)
            })
            .collect::<Vec<_>>();
        let expected_reads = (0..reads)
            .map(|index| index.to_string())
            .collect::<Vec<_>>();
        assert_eq!(actual_reads, expected_reads, "{reads} authored reads");
        let expectations = result
            .diagnostic_directives
            .unwrap()
            .directives
            .iter()
            .filter(|row| row.0[4] == DIRECTIVE_POLICY_EXPECT)
            .count();
        assert_eq!(
            expectations,
            reads / 128,
            "each listener keeps its expectation"
        );
    }
}

type NativeKeyRow = (
    usize,
    usize,
    std::string::String,
    usize,
    usize,
    usize,
    usize,
);

/// Every actual native/fragment key row, including the public protocol kind and
/// feature bits. Other prop-value/name navigation copies are not these checks.
fn native_key_rows(
    result: &super::super::protocol::ContentMapperTransform,
) -> Result<Vec<NativeKeyRow>, std::string::String> {
    let text = result.text.as_str();
    let mut rows = Vec::new();
    for span in &result.mappings {
        let [generated, length, original, original_length, kind, features] = span.0;
        let before = text.get(..generated).ok_or("invalid key start")?;
        let line = before.rfind('\n').map_or(0, |at| at + 1);
        let prefix = &before[line..];
        if prefix.contains("const __vize_native_key_")
            || prefix.contains("const __vize_fragment_prop_")
        {
            let key = text
                .get(generated..generated + length)
                .ok_or("invalid key range")?;
            rows.push((
                original,
                original_length,
                key.to_owned(),
                kind,
                features,
                generated,
                length,
            ));
        }
    }
    rows.sort_by_key(|row| row.0);
    Ok(rows)
}

#[test]
fn isolated_native_runs_keep_large_moved_expectations_and_barriers_owned()
-> Result<(), std::string::String> {
    const OPEN: &str = "  void (() => {\n";
    let ordinary = "<p class=\"ok\" />\n".repeat(512);
    // A moved owner itself exceeds the isolation threshold. It must still use
    // main's unwrapped helper, rather than separating its expectation interval.
    let names = (0..513)
        .map(|index| format!("wrong-{index}"))
        .collect::<Vec<_>>();
    let attrs = names
        .iter()
        .map(|name| format!("{name}=\"x\""))
        .collect::<Vec<_>>()
        .join(" ");
    let owner = format!("<input {attrs} :value=\"memo\" />");
    for barrier in [
        "<video :srcObject.prop=\"null\" />",
        "<template v-if=\"true\" unknown=\"x\" />",
    ] {
        let source = format!(
            "<!-- @checkUnknownProps true -->\n{SCRIPT}<template>\n<!-- 日本 🧪 -->\n{ordinary}<!-- @vue-expect-error -->{owner}\n{barrier}\n{ordinary}<p :title=\"memo\" />\n</template>\n"
        );
        for diagnostics_only in [false, true] {
            let options = super::super::ContentMapperTransformOptions::default()
                .with_diagnostics_only(diagnostics_only);
            let result = super::super::transform_with_diagnostic_ownership(
                std::path::Path::new("/project/App.vue"),
                &source,
                options,
                None,
                Some(Default::default()),
            )
            .map_err(|error| format!("{error:?}"))?;
            let text = result.text.as_str();
            let chunks = text
                .split(OPEN)
                .skip(1)
                .map(|chunk| {
                    chunk
                        .split("  });\n")
                        .next()
                        .map_or(0, |body| body.matches("const __vize_native_key_").count())
                })
                .collect::<Vec<_>>();
            assert_eq!(chunks, [256, 256, 256, 256, 1]);
            let directives = result
                .diagnostic_directives
                .as_ref()
                .ok_or("missing expectation table")?;
            let expectations = directives
                .directives
                .iter()
                .filter(|row| row.0[4] == DIRECTIVE_POLICY_EXPECT)
                .collect::<Vec<_>>();
            assert_eq!(expectations.len(), 1);
            let [original, original_length, start, end, _, _] = expectations[0].0;
            let marker = source.find("@vue-expect-error").ok_or("missing marker")?;
            assert!(original <= marker);
            assert!(marker + "@vue-expect-error".len() <= original + original_length);
            assert!(original_length <= "<!-- @vue-expect-error -->".len());
            let interval = text.get(start..end).ok_or("invalid expectation interval")?;
            assert_eq!(interval.matches("const __vize_native_key_").count(), 514);
            assert_eq!(interval.matches(OPEN).count(), 0);

            let rows = native_key_rows(&result)?;
            let mut expected = Vec::new();
            for name in names.iter().map(std::string::String::as_str).chain([
                "class",
                "value",
                "title",
                "srcObject",
                "unknown",
            ]) {
                let marker = if name == "srcObject" {
                    format!("{name}.prop=")
                } else {
                    format!("{name}=")
                };
                for (at, _) in source.match_indices(&marker) {
                    expected.push((at, name.len(), name.to_owned()));
                }
            }
            expected.sort_by_key(|row| row.0);
            assert_eq!(
                rows.iter()
                    .filter(|row| row.2 != "\"")
                    .map(|row| (row.0, row.1, row.2.clone()))
                    .collect::<Vec<_>>(),
                expected,
                "complete UTF-8 key sequence, including both ordinary runs and moved owner"
            );
            let owner_start = source.find(&owner).ok_or("missing owner")?;
            for row in &rows {
                if owner_start <= row.0 && row.0 < owner_start + owner.len() {
                    assert!(start <= row.5 && row.5 + row.6 <= end);
                } else {
                    assert!(row.5 + row.6 <= start || end <= row.5);
                }
            }

            // The refusal is after every mapped key, so its source insertion
            // changes no earlier coordinate. Both real paths must retain every
            // key's text, authored geometry, protocol kind and feature bits.
            let refused_source = source.replacen(
                "</template>",
                "<!-- __vize_native_key_refusal -->\n</template>",
                1,
            );
            let refused = super::super::transform_with_diagnostic_ownership(
                std::path::Path::new("/project/App.vue"),
                &refused_source,
                options,
                None,
                Some(Default::default()),
            )
            .map_err(|error| format!("{error:?}"))?;
            assert_eq!(refused.text.as_str().matches(OPEN).count(), 0);
            let signature = |rows: Vec<NativeKeyRow>| {
                rows.into_iter()
                    .map(|row| (row.0, row.1, row.2, row.3, row.4))
                    .collect::<Vec<_>>()
            };
            assert_eq!(signature(rows), signature(native_key_rows(&refused)?));
            assert_eq!(result.diagnostics, refused.diagnostics);
        }
    }
    Ok(())
}
