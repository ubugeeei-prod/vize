use super::generate_template_at;

mod reused;

#[test]
fn dom_names_share_one_lookup_and_retain_every_check_and_mapping() {
    for checks in [1, 512, 8192] {
        let template = "<video :srcObject.prop=\"null\" />\n".repeat(checks);
        let output = generate_template_at(&template, false, "const ready = true;", 37);
        assert_eq!(output.code.matches("type __vize_dom_name<").count(), 1);
        assert_eq!(
            output
                .code
                .matches("Partial<__vize_dom_name<HTMLElementTagNameMap, \"video\">>")
                .count(),
            if checks == 8192 { 1 } else { checks }
        );
        let actual = output
            .mapping
            .spans()
            .iter()
            .filter_map(|span| {
                (output.code.get(span.gen_range.clone()) == Some("\"srcObject\""))
                    .then_some(span.src_range.clone())
            })
            .collect::<Vec<_>>();
        let expected = template
            .match_indices("srcObject")
            .map(|(at, _)| 37 + at..37 + at + 9)
            .collect::<Vec<_>>();
        assert_eq!(actual, expected, "complete name diagnostic anchors");
        let expected = template
            .match_indices("srcObject")
            .map(|(at, _)| at.to_string())
            .collect::<Vec<_>>();
        let actual = output
            .code
            .lines()
            .filter_map(|line| {
                line.strip_prefix("  const __vize_native_key_")
                    .or_else(|| line.strip_prefix("  let __vize_native_key_"))
                    .map(|tail| tail.split(':').next().unwrap())
            })
            .collect::<Vec<_>>();
        assert_eq!(
            actual,
            if checks == 8192 {
                &expected[..1]
            } else {
                &expected[..]
            },
            "complete typed declaration sequence"
        );
        let reads = output
            .code
            .lines()
            .filter_map(|line| line.strip_prefix("  void __vize_native_key_"))
            .map(|tail| tail.strip_suffix(';').unwrap())
            .collect::<Vec<_>>();
        assert_eq!(
            reads,
            if checks == 8192 {
                &expected[..1]
            } else {
                &expected[..]
            }
        );
        if checks == 8192 {
            let writes = output
                .code
                .lines()
                .filter_map(|line| line.strip_prefix("  __vize_native_key_"))
                .collect::<Vec<_>>();
            let expected_write =
                format!("{} = {{ \"srcObject\": undefined as never }};", expected[0]);
            let expected_writes = vec![expected_write; checks - 1];
            assert_eq!(
                writes, expected_writes,
                "complete constrained write sequence"
            );
        }
    }
}

#[test]
fn dom_name_lookup_keeps_authored_bindings_and_ambiguous_text_inline() {
    for script in [
        "type __vize_dom_name = never;",
        "interface __vize_dom_name { x: string }",
        "const __vize_dom_name = 1;",
        "type \\u005f_vize_dom_name = never;",
    ] {
        let output = generate_template_at("<video :srcObject.prop=\"null\" />", false, script, 0);
        assert_eq!(output.code.matches("type __vize_dom_name<").count(), 0);
        assert_eq!(
            output
                .code
                .matches("Partial<(HTMLElementTagNameMap extends { \"video\": infer __E }")
                .count(),
            1
        );
    }
    for suffix in [
        "<!-- __vize_dom_name -->",
        "<!-- \\u005f -->",
        "<!-- &amp; -->",
    ] {
        let template = format!("<video :srcObject.prop=\"null\" />{suffix}");
        let output = generate_template_at(&template, false, "const ready = true;", 0);
        assert_eq!(output.code.matches("type __vize_dom_name<").count(), 0);
    }
    let output = generate_template_at("<video :width=\"0\" />", false, "const ready = true;", 0);
    assert_eq!(output.code.matches("type __vize_dom_name<").count(), 0);
}
