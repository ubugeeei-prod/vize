use super::{SCRIPT, generate_template, generate_template_with_script};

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
    for (script, template) in [
        (
            format!("{SCRIPT}\nconst __vize_native_key_0 = 1;"),
            base.clone(),
        ),
        (format!("{SCRIPT}\nlet undefined: number;"), base.clone()),
        (
            SCRIPT.to_owned(),
            format!("{base}{{{{ __vize_native_key_0 }}}}"),
        ),
        (
            SCRIPT.to_owned(),
            format!("{short}<video :srcObject.prop=\"null\" />{short}"),
        ),
        (
            SCRIPT.to_owned(),
            format!("{short}<template v-if=\"true\" unknown=\"x\" />{short}"),
        ),
    ] {
        let output = generate_template_with_script(&template, false, &script);
        assert_eq!(output.code.matches(OPEN).count(), 0);
        let native_names = output.code.matches("const __vize_native_key_").count();
        // The authored same-prefix binding remains in the setup scope too.
        assert_eq!(
            native_names,
            if script.contains("const __vize_native_key_") {
                513
            } else if template.contains("srcObject") {
                601
            } else if template.contains("<template") {
                600
            } else {
                512
            }
        );
    }
}
