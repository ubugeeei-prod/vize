use super::generate_template_at;

const ELEMENT: &str = "<video :srcObject.prop=\"null\" />\n";
const OPEN: &str = "  void (() => {\n";

#[test]
fn literal_native_values_keep_every_value_mapping_across_chunks() {
    for (checks, chunks) in [(511, 0), (512, 8), (513, 9), (8192, 128)] {
        let template = ELEMENT.repeat(checks - 1) + "<video :srcObject.prop=\"0\" />\n";
        let output = generate_template_at(&template, true, "const ready = true;", 37);
        assert_eq!(output.code.matches(OPEN).count(), chunks);
        assert_eq!(
            output
                .code
                .matches("const __vize_native_prop_check_")
                .count(),
            if chunks == 0 { checks } else { 0 }
        );
        assert_eq!(
            output.code.matches("let __vize_native_prop_check_").count(),
            chunks
        );
        assert_eq!(
            output
                .code
                .matches("void __vize_native_prop_check_")
                .count(),
            if chunks == 0 { checks } else { 0 }
        );
        let actual = output
            .mapping
            .spans()
            .iter()
            .flat_map(|mapping| &mapping.sub_spans)
            .filter_map(|mapping| {
                let value = output.code.get(mapping.gen_range.clone())?;
                matches!(value, "null" | "0").then_some((mapping.src_range.clone(), value))
            })
            .collect::<Vec<_>>();
        let mut expected = template
            .match_indices("null")
            .map(|(at, _)| (37 + at..37 + at + 4, "null"))
            .collect::<Vec<_>>();
        let at = template.rfind('0').unwrap();
        expected.push((37 + at..37 + at + 1, "0"));
        assert_eq!(actual, expected, "complete authored value sequence");
        let assignments = output
            .code
            .lines()
            .map(str::trim)
            .filter(|line| line.contains("__vize_native_prop_check_") && line.contains(" = ("))
            .collect::<Vec<_>>();
        let expected_assignments = expected.iter().enumerate().map(|(index, (range, value))| {
            if chunks == 0 || index % 64 == 0 {
                let keyword = if chunks == 0 { "const" } else { "let" };
                format!("{keyword} __vize_native_prop_check_{}: $DomElementProp<HTMLElementTagNameMap, \"video\", \"srcObject\"> = ({value});", range.start - 37)
            } else {
                let first = expected[index / 64 * 64].0.start - 37;
                format!("__vize_native_prop_check_{first} = ({value});")
            }
        }).collect::<Vec<_>>();
        assert_eq!(
            assignments, expected_assignments,
            "every exact typed target and assignment"
        );
        let name_owners = output
            .mapping
            .spans()
            .iter()
            .flat_map(|span| &span.sub_spans)
            .filter_map(|span| {
                output
                    .code
                    .get(span.gen_range.clone())
                    .filter(|text| text.starts_with("__vize_native_prop_check_"))
                    .map(|_| span.src_range.clone())
            })
            .collect::<Vec<_>>();
        let expected_names = template
            .match_indices("srcObject")
            .map(|(at, _)| 37 + at..37 + at + 9)
            .collect::<Vec<_>>();
        assert_eq!(
            name_owners, expected_names,
            "every declaration/write owns its authored key"
        );
        let reads = output
            .code
            .lines()
            .filter(|line| line.ends_with("; // VBind"))
            .filter_map(|line| line.trim_start().strip_prefix("__vize_native_prop_check_"))
            .collect::<Vec<_>>();
        let expected_reads = if chunks == 0 {
            Vec::new()
        } else {
            expected
                .iter()
                .step_by(64)
                .map(|(range, _)| format!("{}; // VBind", range.start - 37))
                .collect()
        };
        assert_eq!(reads, expected_reads, "complete read-marker sequence");
    }
}

#[test]
fn native_literal_isolation_retains_dynamic_and_ambiguous_scopes() {
    let literal = ELEMENT.repeat(512);
    for (case, template) in [
        format!("{literal}<video :srcObject.prop=\"value\" />"),
        format!("{literal}<video :srcObject.prop=\"undefined\" />"),
        format!("{literal}<video :srcObject.prop=\"(value = null)\" />"),
        format!("{literal}<video :srcObject.prop=\"getValue()\" />"),
        format!("{literal}<video :srcObject.prop=\"null as MediaProvider\" />"),
        format!("{literal}{{{{ value }}}}"),
        format!("{literal}<!-- __vize_native_prop_check_31 -->"),
        format!("{literal}<!-- \\u005f -->"),
        format!("{literal}<!-- &amp; -->"),
        format!("<section v-if=\"value\">{literal}</section>"),
    ]
    .into_iter()
    .enumerate()
    {
        let output = generate_template_at(&template, true, "let value = null;", 0);
        assert_eq!(output.code.matches(OPEN).count(), 0, "mixed scope {case}");
        assert_eq!(
            output
                .code
                .matches("const __vize_native_prop_check_")
                .count(),
            template.matches(":srcObject.prop=").count()
        );
    }
}

#[test]
fn independent_literal_checks_keep_event_callback_scopes_separate() {
    let literal = ELEMENT.repeat(512);
    let template = format!("{literal}<button @click=\"value = null\" />");
    let output = generate_template_at(&template, true, "let value = null;", 0);
    // Eight native-check bodies and the pre-existing event callback body.
    assert_eq!(output.code.matches(OPEN).count(), 9);
    let actual = output
        .mapping
        .spans()
        .iter()
        .flat_map(|span| &span.sub_spans)
        .filter_map(|span| {
            (output.code.get(span.gen_range.clone()) == Some("null"))
                .then_some(span.src_range.clone())
        })
        .collect::<Vec<_>>();
    let expected = literal
        .match_indices("null")
        .map(|(at, _)| at..at + 4)
        .collect::<Vec<_>>();
    assert_eq!(actual, expected, "every independent literal stays mapped");
}

#[test]
fn literal_reuse_keeps_each_namespace_tag_and_property_target() {
    let cases = [
        (
            "<video :width.prop=\"1\" />\n",
            "HTMLElementTagNameMap",
            "video",
            "width",
            "1",
        ),
        (
            "<video :height.prop=\"1\" />\n",
            "HTMLElementTagNameMap",
            "video",
            "height",
            "1",
        ),
        (
            "<audio :volume.prop=\"1\" />\n",
            "HTMLElementTagNameMap",
            "audio",
            "volume",
            "1",
        ),
        (
            "<svg><a :href.prop=\"null\" /></svg>\n",
            "SVGElementTagNameMap",
            "a",
            "href",
            "null",
        ),
        (
            "<a :href.prop=\"null\" />\n",
            "HTMLElementTagNameMap",
            "a",
            "href",
            "null",
        ),
    ];
    let mut template = std::string::String::new();
    let mut entries = Vec::new();
    for index in 0..512 {
        let (text, map, tag, prop, value) = cases[index % cases.len()];
        let at = template.len() + text.find('"').unwrap() + 1;
        entries.push((at, map, tag, prop, value));
        template.push_str(text);
    }
    let output = generate_template_at(&template, true, "const ready = true;", 0);
    let actual = output
        .code
        .lines()
        .map(str::trim)
        .filter(|line| line.contains("__vize_native_prop_check_") && line.contains(" = ("))
        .collect::<Vec<_>>();
    let mut expected = Vec::new();
    for chunk in entries.chunks(64) {
        let mut previous = std::collections::BTreeMap::new();
        for &(at, map, tag, prop, value) in chunk {
            if let Some(id) = previous.get(&(map, tag, prop)) {
                expected.push(format!("__vize_native_prop_check_{id} = ({value});"));
            } else {
                previous.insert((map, tag, prop), at);
                expected.push(format!("let __vize_native_prop_check_{at}: $DomElementProp<{map}, \"{tag}\", \"{prop}\"> = ({value});"));
            }
        }
    }
    assert_eq!(
        actual, expected,
        "complete target sequence across chunk boundaries"
    );
}
