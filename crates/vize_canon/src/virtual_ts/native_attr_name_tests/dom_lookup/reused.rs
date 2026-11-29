use super::super::generate_template_at;

#[test]
fn reused_dom_name_targets_keep_namespace_and_tag_boundaries() {
    let padding = format!("<!--{}-->", " ".repeat(65_536));
    let template = format!(
        "{padding}<video :srcObject.prop=\"null\" :width.prop=\"0\" /><svg><a :href.prop=\"null\" :id.prop=\"0\" /></svg><a :href.prop=\"null\" /><video :width.prop=\"0\" />"
    );
    let output = generate_template_at(&template, false, "const ready = true;", 0);
    let code = output.code;
    assert_eq!(code.matches("  let __vize_native_key_").count(), 3);
    assert_eq!(code.matches("// __vize_native_key_site_").count(), 3);
    assert_eq!(code.matches("  void __vize_native_key_").count(), 3);
    assert_eq!(
        code.matches("Partial<__vize_dom_name<HTMLElementTagNameMap, \"video\">>")
            .count(),
        1
    );
    assert_eq!(
        code.matches("Partial<__vize_dom_name<SVGElementTagNameMap, \"a\">>")
            .count(),
        1
    );
    assert_eq!(
        code.matches("Partial<__vize_dom_name<HTMLElementTagNameMap, \"a\">>")
            .count(),
        1
    );
    let ids = template
        .match_indices(".prop=")
        .map(|(end, _)| template.get(..end).unwrap().rfind(':').unwrap() + 1)
        .collect::<Vec<_>>();
    let writes = code
        .lines()
        .filter_map(|line| line.split_once("// __vize_native_key_site_").map(|_| line))
        .collect::<Vec<_>>();
    let expected = [
        format!(
            "  __vize_native_key_{} = {{ \"width\": undefined as never }}; // __vize_native_key_site_{}",
            ids[0], ids[1]
        ),
        format!(
            "  __vize_native_key_{} = {{ \"id\": undefined as never }}; // __vize_native_key_site_{}",
            ids[2], ids[3]
        ),
        format!(
            "  __vize_native_key_{} = {{ \"width\": undefined as never }}; // __vize_native_key_site_{}",
            ids[0], ids[5]
        ),
    ];
    assert_eq!(
        writes, expected,
        "every write keeps its original namespace/tag target"
    );
}

#[test]
fn reused_dom_names_refuse_private_reads_and_bindings() {
    let literal = "<video :srcObject.prop=\"null\" />\n".repeat(2048);
    for script in ["const __vize_native_key_8 = 0;", "const undefined = 1;"] {
        let output = generate_template_at(&literal, false, script, 0);
        assert_eq!(output.code.matches("  let __vize_native_key_").count(), 0);
        assert_eq!(
            output.code.matches("  const __vize_native_key_").count(),
            2048
        );
    }
    let template = format!("{literal}<!-- __vize_native_key_8 -->");
    let output = generate_template_at(&template, false, "const ready = true;", 0);
    assert_eq!(output.code.matches("  let __vize_native_key_").count(), 0);
    assert_eq!(
        output.code.matches("  const __vize_native_key_").count(),
        2048
    );
}
