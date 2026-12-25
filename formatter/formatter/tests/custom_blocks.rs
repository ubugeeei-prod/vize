use vize_formatter::{FormatOptions, format_sfc};

#[test]
fn art_block_indents_variants_consistently() {
    let source = r#"<art>
<variant name="Primary" default>
    <DemoButton color="primary">Primary</DemoButton>
  </variant>
  <variant name="Secondary">
    <DemoButton color="secondary">Secondary</DemoButton>
  </variant>
</art>
"#;

    let options = FormatOptions::default();
    let first = format_sfc(source, &options).unwrap();
    let second = format_sfc(&first.code, &options).unwrap();

    assert_eq!(
        first.code.as_str(),
        r#"<art>
  <variant default name="Primary">
    <DemoButton color="primary">Primary</DemoButton>
  </variant>
  <variant name="Secondary">
    <DemoButton color="secondary">Secondary</DemoButton>
  </variant>
</art>
"#
    );
    assert_eq!(first.code, second.code);
}

#[test]
fn art_block_preserves_blank_lines_between_variants() {
    let source = r#"<art>
  <variant name="Primary" default>
    <DemoButton>Primary</DemoButton>
  </variant>

  <variant name="Secondary">
    <DemoButton color="secondary">Secondary</DemoButton>
  </variant>
</art>
"#;

    let options = FormatOptions::default();
    let first = format_sfc(source, &options).unwrap();
    let second = format_sfc(&first.code, &options).unwrap();

    assert_eq!(
        first.code.as_str(),
        r#"<art>
  <variant default name="Primary">
    <DemoButton>Primary</DemoButton>
  </variant>

  <variant name="Secondary">
    <DemoButton color="secondary">Secondary</DemoButton>
  </variant>
</art>
"#
    );
    assert_eq!(first.code, second.code);
}

#[test]
fn art_block_multiline_attribute_values_are_idempotent() {
    let source = r#"<art>
  <section>
    <div
      style="
        height: 100%;
        display: flex;
      "
    >
      hello
    </div>
  </section>
</art>
"#;

    let options = FormatOptions::default();
    let first = format_sfc(source, &options).unwrap();
    let second = format_sfc(&first.code, &options).unwrap();
    let third = format_sfc(&second.code, &options).unwrap();

    assert_eq!(
        first.code.as_str(),
        r#"<art>
  <section>
    <div
      style="
        height: 100%;
        display: flex;
      "
    >
      hello
    </div>
  </section>
</art>
"#
    );
    assert_eq!(first.code, second.code);
    assert_eq!(second.code, third.code);
}
