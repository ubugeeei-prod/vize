use super::{
    SCRIPT, VirtualTsOutput, generate_template, generate_template_at, generate_template_with_script,
};

const ELEMENT: &str = "<div class=\"ok\"></div>\n";
const OPEN: &str = "  void (() => {\n";

#[test]
fn native_name_isolation_preserves_every_key_mapping_at_the_boundary() {
    for (checks, chunks) in [(511, 0), (512, 2), (513, 3), (5002, 20)] {
        let template = ELEMENT.repeat(checks);
        let output = generate_template(&template, false);
        assert_eq!(output.code.matches(OPEN).count(), chunks);
        let actual: Vec<_> = output
            .mapping
            .spans()
            .iter()
            .filter(|span| &output.code[span.gen_range.clone()] == "\"class\"")
            .map(|span| (span.src_range.clone(), &output.code[span.gen_range.clone()]))
            .collect();
        let expected: Vec<_> = template
            .match_indices("class")
            .map(|(start, _)| (start..start + "class".len(), "\"class\""))
            .collect();
        assert_eq!(actual, expected, "complete native-name mapping sequence");
        assert_eq!(
            output.code.matches("const __vize_native_key_").count(),
            checks
        );
        assert_eq!(
            output.code.matches("void __vize_native_key_").count(),
            checks
        );
    }
}

#[test]
fn native_name_isolation_refuses_non_owned_and_unsupported_preludes() {
    let base = ELEMENT.repeat(512);
    let short = ELEMENT.repeat(300);
    for (script, template, expected_names) in [
        (
            format!("{SCRIPT}\nconst __vize_native_key_0 = 1;"),
            base.clone(),
            513,
        ),
        (
            format!("{SCRIPT}\nlet undefined: number;"),
            base.clone(),
            512,
        ),
        (
            SCRIPT.to_owned(),
            format!("{base}{{{{ __vize_native_key_0 }}}}"),
            512,
        ),
        (
            SCRIPT.to_owned(),
            format!("{short}<video :srcObject.prop=\"null\" />{short}"),
            601,
        ),
        (
            SCRIPT.to_owned(),
            format!("{short}<template v-if=\"true\" unknown=\"x\" />{short}"),
            600,
        ),
        (
            SCRIPT.to_owned(),
            format!(r"{base}{{{{ __vize_native_ke\u0079_0 }}}}"),
            512,
        ),
        (
            SCRIPT.to_owned(),
            format!(r#"{base}<div :id="__vize_native_ke&#x79;_0" />"#),
            513,
        ),
        (
            format!("{SCRIPT}\nnamespace __vize_native_key_0 {{ export const value = 1; }}"),
            base.clone(),
            512,
        ),
        (
            format!("{SCRIPT}\nenum __vize_native_key_0 {{ Value }}"),
            base.clone(),
            512,
        ),
        (
            format!("{SCRIPT}\ntype __vize_native_key_0 = number;"),
            base.clone(),
            512,
        ),
    ] {
        let output = generate_template_with_script(&template, false, &script);
        assert_eq!(output.code.matches(OPEN).count(), 0);
        let native_names = output.code.matches("const __vize_native_key_").count();
        // The authored same-prefix binding remains in the setup scope too.
        assert_eq!(native_names, expected_names);
    }
}

#[test]
fn isolated_name_mappings_keep_unicode_offsets_and_later_expression_ranges() {
    let prefix = "<div class=\"🧪\" élément=\"x\" />\n".repeat(300);
    let template = format!("{prefix}<span :id=\"label\">{{{{ label }}}}</span>");
    let offset = 4096;
    let output = generate_template_at(&template, false, SCRIPT, offset);
    assert_eq!(output.code.matches(OPEN).count(), 3);
    let names = ["class", "élément", "id"];
    let mut expected: Vec<_> = names
        .iter()
        .flat_map(|name| {
            template.match_indices(*name).map(move |(start, _)| {
                (
                    (offset as usize + start)..(offset as usize + start + name.len()),
                    format!("\"{name}\""),
                )
            })
        })
        .collect();
    expected.sort_by_key(|(range, _)| range.start);
    let actual: Vec<_> = output
        .mapping
        .spans()
        .iter()
        .filter(|span| {
            matches!(
                &output.code[span.gen_range.clone()],
                "\"class\"" | "\"élément\"" | "\"id\""
            )
        })
        .map(|span| {
            (
                span.src_range.clone(),
                output.code[span.gen_range.clone()].to_owned(),
            )
        })
        .collect();
    assert_eq!(actual, expected, "complete UTF-8 native-name ranges");
    let expected_labels: Vec<_> = template
        .match_indices("label")
        .map(|(start, _)| (offset as usize + start)..(offset as usize + start + "label".len()))
        .collect();
    assert_eq!(
        mapped_template_labels(&output, offset),
        Some(expected_labels.clone()),
        "all later binding/interpolation ranges"
    );
    let refused_script = format!("{SCRIPT}\nconst __vize_native_key_refusal = 0;\n");
    let refused = generate_template_at(&template, false, &refused_script, offset);
    assert_eq!(refused.code.matches(OPEN).count(), 0);
    assert_eq!(
        mapped_template_labels(&refused, offset),
        Some(expected_labels),
        "the unchanged template's unsplit mapping contract"
    );
}

/// Bound native values are exact sub-spans of their whole-declaration row;
/// interpolations can be whole rows. Exercise the public sub-span-aware
/// diagnostic mapper for every retained value, including both endpoints.
fn mapped_template_labels(
    output: &VirtualTsOutput,
    offset: u32,
) -> Option<Vec<std::ops::Range<usize>>> {
    let mut labels: Vec<_> = output
        .mapping
        .spans()
        .iter()
        .flat_map(|span| {
            std::iter::once((span.gen_range.clone(), span.src_range.clone())).chain(
                span.sub_spans
                    .iter()
                    .map(|part| (part.gen_range.clone(), part.src_range.clone())),
            )
        })
        .filter(|(generated, source)| {
            source.start >= offset as usize && &output.code[generated.clone()] == "label"
        })
        .collect();
    labels.sort_by_key(|(_, source)| source.start);
    for (generated, source) in &labels {
        assert_eq!(
            output
                .mapping
                .diagnostic_range_to_authored(generated.start, generated.end),
            Some((source.start, source.end))
        );
        let owner = output.mapping.span_at_generated(generated.start)?;
        assert_eq!(
            crate::virtual_ts::mapping::map_generated_offset_to_source(owner, generated.start),
            source.start
        );
        assert_eq!(
            crate::virtual_ts::mapping::map_generated_end_offset_to_source(owner, generated.end),
            source.end
        );
    }
    Some(labels.into_iter().map(|(_, source)| source).collect())
}

#[test]
fn enabled_name_runs_do_not_move_dom_or_fragment_key_mappings() {
    for barrier in [
        "<video :srcObject.prop=\"null\" />",
        "<template v-if=\"true\" unknown=\"x\" />",
    ] {
        let template = format!("{}{barrier}{}", ELEMENT.repeat(512), ELEMENT.repeat(512));
        let output = generate_template(&template, false);
        assert_eq!(output.code.matches(OPEN).count(), 4);
        let actual: Vec<_> = output
            .mapping
            .spans()
            .iter()
            .filter(|span| {
                matches!(
                    &output.code[span.gen_range.clone()],
                    "\"class\"" | "\"srcObject\"" | "\"unknown\""
                )
            })
            .map(|span| {
                (
                    span.src_range.clone(),
                    output.code[span.gen_range.clone()].to_owned(),
                )
            })
            .collect();
        let mut expected: Vec<_> = ["class", "srcObject", "unknown"]
            .iter()
            .flat_map(|name| {
                template
                    .match_indices(name)
                    .map(move |(start, _)| (start..start + name.len(), format!("\"{name}\"")))
            })
            .collect();
        expected.sort_by_key(|(range, _)| range.start);
        assert_eq!(actual, expected, "complete normal and barrier key mappings");
    }
}
