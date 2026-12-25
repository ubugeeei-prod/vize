#![expect(
    clippy::disallowed_types,
    clippy::unwrap_used,
    reason = "tests assert by panicking and build fixtures with std strings"
)]
use vize_formatter::{FormatOptions, format_sfc};

fn assert_fixed_point(source: &str, options: &FormatOptions) -> String {
    let first = format_sfc(source, options).unwrap().code;
    let second = format_sfc(&first, options).unwrap().code;
    assert_eq!(
        first, second,
        "non-HTML template formatting must be a fixed point"
    );
    first.into()
}

fn snapshot_bytes(name: &str, output: &str) {
    insta::with_settings!({prepend_module_to_snapshot => false}, {
        insta::assert_binary_snapshot!(name, output.as_bytes().to_vec());
    });
}

#[test]
fn pug_keeps_relative_program_indentation_and_verbatim_content() {
    let source = r#"<template lang="pug">
main
  //- formatter must not parse this as HTML
  button(@click="save" :title="'quoted value'") Save
    span {{ message }}
  :plain
    a  b
  | tail  text
</template>
"#;
    let output = assert_fixed_point(source, &FormatOptions::default());
    snapshot_bytes("history_sfc_pug.txt", &output);
    assert!(output.contains(
        r#"<template lang="pug">
  main
    //- formatter must not parse this as HTML
    button(@click="save" :title="'quoted value'") Save
      span {{ message }}
    :plain
      a  b
    | tail  text
</template>"#
    ));
}

#[test]
fn every_non_html_language_uses_the_opaque_strategy() {
    let source = "<template lang=\"haml\">\n%main\n  %span= message\n</template>\n";
    let output = assert_fixed_point(source, &FormatOptions::default());
    snapshot_bytes("history_sfc_haml.txt", &output);
    assert!(output.contains("  %main\n    %span= message\n"));
}

#[test]
fn markdown_keeps_frontmatter_and_inert_code_payload_byte_identical() {
    let payload = "\r\n---\r\ntitle: \"{{ frontmatter.title }}\"  \r\n---\r\n\r\n# Hello  {{ title }}\r\n\r\n```vue\r\n<template>\r\n  <MyCard :title=\"title\">{{ mustStayInert }}</MyCard>\r\n</template>\r\n```\r\n";
    let source = format!(
        "<template lang=\"md\">{payload}</template>\n<script setup>const title='authored'</script>\n"
    );
    let output = assert_fixed_point(&source, &FormatOptions::default());
    let output_payload = output
        .split_once("<template lang=\"md\">")
        .and_then(|(_, tail)| tail.rsplit_once("</template>").map(|(body, _)| body))
        .expect("formatted Markdown template body");

    assert_eq!(output_payload.as_bytes(), payload.as_bytes());
    assert!(output.contains("<script setup>\nconst title = \"authored\";\n</script>"));
}

#[test]
fn jade_alias_preserves_pug_content() {
    let source = "<template lang=\"jade\">\nmain\n  button(@click=\"save\") Save\n</template>\n";
    let output = assert_fixed_point(source, &FormatOptions::default());
    assert!(output.contains(
        "<template lang=\"jade\">\n  main\n    button(@click=\"save\") Save\n</template>"
    ));
}

#[test]
fn explicit_html_still_uses_the_native_template_formatter() {
    let source = "<template lang=\"html\"><div   :title=\"message\">{{message}}</div></template>\n";
    let output = assert_fixed_point(source, &FormatOptions::default());
    snapshot_bytes("history_sfc_explicit_html.txt", &output);
    assert!(output.contains("<div :title=\"message\">"), "{output}");
    assert!(output.contains("{{ message }}"), "{output}");
    assert!(!output.contains("<div   :title"), "{output}");
}

#[test]
fn opaque_templates_honor_crlf_and_tab_outer_indentation() {
    let options = FormatOptions {
        use_tabs: true,
        end_of_line: vize_formatter::EndOfLine::Crlf,
        ..FormatOptions::default()
    };
    let source = "<template lang=\"pug\">\r\n  main\r\n    span text\r\n\r\n</template>\r\n";
    let output = assert_fixed_point(source, &options);
    snapshot_bytes("history_sfc_opaque_crlf_tabs.txt", &output);
    assert!(output.contains("<template lang=\"pug\">\r\n\tmain\r\n\t  span text\r\n</template>"));
    assert!(!output.replace("\r\n", "").contains('\n'));
}

#[test]
fn opaque_template_src_and_empty_blocks_keep_their_identity() {
    let options = FormatOptions::default();
    for (name, source) in [
        (
            "history_sfc_opaque_src.txt",
            "<template lang=\"pug\" src=\"./App.pug\"></template>\n",
        ),
        (
            "history_sfc_opaque_empty.txt",
            "<template lang=\"pug\">\n\n</template>\n",
        ),
    ] {
        let output = assert_fixed_point(source, &options);
        snapshot_bytes(name, &output);
        assert!(output.contains("<template lang=\"pug\""));
    }
    let external = assert_fixed_point(
        "<template lang=\"pug\" src=\"./App.pug\"></template>\n",
        &options,
    );
    assert!(external.contains("src=\"./App.pug\""));
}
