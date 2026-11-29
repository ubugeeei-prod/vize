use super::generate_template_at;

const ELEMENT: &str = "<video :srcObject.prop=\"null\" />\n";
const OPEN: &str = "  void (() => {\n";

#[test]
fn literal_native_values_keep_every_value_mapping_across_chunks() {
    for (checks, chunks) in [(511, 0), (512, 2), (513, 3), (8192, 32)] {
        let template = ELEMENT.repeat(checks - 1) + "<video :srcObject.prop=\"0\" />\n";
        let output = generate_template_at(&template, true, "const ready = true;", 37);
        assert_eq!(output.code.matches(OPEN).count(), chunks);
        assert_eq!(
            output
                .code
                .matches("const __vize_native_prop_check_")
                .count(),
            checks
        );
        assert_eq!(
            output
                .code
                .matches("void __vize_native_prop_check_")
                .count(),
            if chunks == 0 { checks } else { 0 }
        );
        assert_eq!(
            output
                .code
                .lines()
                .filter(|line| line.trim_start().starts_with("__vize_native_prop_check_"))
                .count(),
            if chunks == 0 { 0 } else { checks }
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
        format!("{literal}<button @click=\"value = null\" />"),
        format!("{literal}<!-- __vize_native_prop_check_31 -->"),
        format!("{literal}<!-- \\u005f -->"),
        format!("{literal}<!-- &amp; -->"),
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
