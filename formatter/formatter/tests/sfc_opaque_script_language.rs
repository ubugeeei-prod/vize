use vize_formatter::{FormatOptions, format_sfc};

fn assert_fixed_point(source: &str, expected: &str, options: &FormatOptions) {
    let first = format_sfc(source, options).unwrap();
    assert_eq!(first.code.as_str(), expected);
    let second = format_sfc(&first.code, options).unwrap();
    assert_eq!(
        (second.code.as_str(), second.changed),
        (first.code.as_str(), false)
    );
}

#[test]
fn coffee_strings_keep_their_authored_interpolation_semantics() {
    let source = "<script lang=\"coffee\">\nx = 'a #{b}'\n</script>\n";
    assert_fixed_point(source, source, &FormatOptions::default());
}

#[test]
fn unsupported_languages_are_not_formatted_as_typescript() {
    for source in [
        "<script lang=\"python\">\nx = 1\n</script>\n",
        "<script setup lang=\"custom\">\nx = 'keep quotes'\n</script>\n",
        "<script lang=\"coffee\">\nif ready\n  text = 'a #{b}'\n</script>\n",
    ] {
        assert_fixed_point(source, source, &FormatOptions::default());
    }
}

#[test]
fn unsupported_scripts_keep_relative_indentation_with_outer_indentation() {
    let options = FormatOptions {
        vue_indent_script_and_style: true,
        ..FormatOptions::default()
    };
    assert_fixed_point(
        "<script lang=\"coffee\">\nx = 'a #{b}'\n</script>\n",
        "<script lang=\"coffee\">\n  x = 'a #{b}'\n</script>\n",
        &options,
    );
    let indented = "<script lang=\"coffee\">\n  if ready\n    text = 'a #{b}'\n</script>\n";
    assert_fixed_point(indented, indented, &options);
}

#[test]
fn unsupported_script_indentation_does_not_interpret_javascript_literals() {
    let source = "<script lang=\"custom\">\nx = `\ninside\n`\ny = 1\n</script>\n";
    assert_fixed_point(source, source, &FormatOptions::default());
    assert_fixed_point(
        source,
        "<script lang=\"custom\">\n  x = `\n  inside\n  `\n  y = 1\n</script>\n",
        &FormatOptions {
            vue_indent_script_and_style: true,
            ..FormatOptions::default()
        },
    );
}

#[test]
fn supported_script_languages_still_use_the_script_formatter() {
    for (source, expected) in [
        (
            "<script>const x=1</script>",
            "<script>\nconst x = 1;\n</script>\n",
        ),
        (
            "<script lang=\"\">const x=1</script>",
            "<script lang=\"\">\nconst x = 1;\n</script>\n",
        ),
        (
            "<script lang=\"js\">const x=1</script>",
            "<script lang=\"js\">\nconst x = 1;\n</script>\n",
        ),
        (
            "<script lang=\"ts\">const x:number=1</script>",
            "<script lang=\"ts\">\nconst x: number = 1;\n</script>\n",
        ),
        (
            "<script lang=\"jsx\">const x=<div/></script>",
            "<script lang=\"jsx\">\nconst x = <div />;\n</script>\n",
        ),
        (
            "<script lang=\"tsx\">const x=<div/></script>",
            "<script lang=\"tsx\">\nconst x = <div />;\n</script>\n",
        ),
        (
            "<script lang=\"ts\">const identity=<T>(value:T):T=>value</script>",
            "<script lang=\"ts\">\nconst identity = <T>(value: T): T => value;\n</script>\n",
        ),
        (
            "<script lang=\"tsx\">const identity=<T,>(value:T):T=>value</script>",
            "<script lang=\"tsx\">\nconst identity = <T,>(value: T): T => value;\n</script>\n",
        ),
    ] {
        assert_fixed_point(source, expected, &FormatOptions::default());
    }
}
