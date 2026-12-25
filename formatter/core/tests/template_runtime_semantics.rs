#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::unwrap_used,
    reason = "tests assert by panicking and build fixtures with std strings"
)]
use vize_formatter::{EndOfLine, FormatOptions, format_template};

fn format(source: &str) -> String {
    format_template(source, &FormatOptions::default())
        .unwrap()
        .to_string()
}

fn assert_fixed_point(source: &str, expected: &str) {
    let first = format(source);
    assert_eq!(first.as_str(), expected);
    assert_eq!(
        format(&first),
        first,
        "fmt(fmt(source)) must equal fmt(source)"
    );
}

#[test]
fn closing_tag_names_keep_their_authored_case_and_long_spelling() {
    for source in [
        "<FooBAR>text</FooBAR>",
        "<ComponentNameBeyondInline>text</ComponentNameBeyondInline>",
        "<ComponentNameBeyondInline></ComponentNameBeyondInline>",
    ] {
        assert_fixed_point(source, source);
    }
}

#[test]
fn unquoted_attribute_values_keep_url_regex_and_division_slashes() {
    for (source, expected) in [
        ("<a href=/docs>hello</a>", r#"<a href="/docs">hello</a>"#),
        (
            "<a href=https://example.com/docs/api>hello</a>",
            r#"<a href="https://example.com/docs/api">hello</a>"#,
        ),
        (
            "<a href=/資料/案内>hello</a>",
            r#"<a href="/資料/案内">hello</a>"#,
        ),
        ("<img src=/icons/add.svg>", r#"<img src="/icons/add.svg">"#),
        (
            "<Comp :pattern=/a/.test(value) />",
            r#"<Comp :pattern="/a/.test(value)" />"#,
        ),
        (
            "<div :ratio=width/height></div>",
            r#"<div :ratio="width / height"></div>"#,
        ),
    ] {
        assert_fixed_point(source, expected);
    }
}

#[test]
fn unquoted_trailing_slash_and_separated_self_close_keep_distinct_boundaries() {
    for source in ["<a href=/docs/>hello</a>", "<a href=/docs/ >hello</a>"] {
        assert_fixed_point(source, r#"<a href="/docs/">hello</a>"#);
    }
    for source in ["<Comp path=/docs />", r#"<Comp path="/docs"/>"#] {
        assert_fixed_point(source, r#"<Comp path="/docs" />"#);
    }
    assert_fixed_point(
        "<img src=/icons/add.svg />",
        r#"<img src="/icons/add.svg" />"#,
    );
}

fn snapshot_bytes(name: &str, output: &str) {
    insta::with_settings!({prepend_module_to_snapshot => false}, {
        insta::assert_binary_snapshot!(name, output.as_bytes().to_vec());
    });
}

#[test]
fn text_and_interpolation_boundaries_do_not_gain_runtime_whitespace() {
    assert_fixed_point("<p>Hello</p>", "<p>Hello</p>");
    assert_fixed_point(
        "<p>Hello {{name}} world</p>",
        "<p>Hello {{ name }} world</p>",
    );
    assert_fixed_point(
        "<p> Hello {{name}} world </p>",
        "<p> Hello {{ name }} world </p>",
    );
    assert_fixed_point(
        "<div><span>Hello</span><strong>{{name}}</strong></div>",
        "<div><span>Hello</span><strong>{{ name }}</strong></div>",
    );

    assert_ne!(format("<p>Hello</p>"), format("<p> Hello </p>"));
    assert_ne!(
        format("<p>Hello {{name}}</p>"),
        format("<p>Hello{{name}}</p>")
    );
}

#[test]
fn runtime_bindings_and_custom_directives_remain_in_authored_order() {
    // Static argument names do not make binding expressions or custom
    // directive hooks independent. Preserve their authored evaluation order.
    let source = concat!(
        r#"<Widget :z="first()" :a="second()" "#,
        r#":getter="observed" :assigned="value = next" :updated="count++" "#,
        r#"v-model="model" @z="onZ()" @a="onA()" "#,
        r#"v-observe:z="third()" v-observe:a="fourth()" />"#,
    );
    let formatted = format(source);
    snapshot_bytes(
        "history_template_dynamic_attribute_barriers.txt",
        &formatted,
    );
    assert_eq!(format(&formatted), formatted);
    let bindings = [":z=", ":a=", ":getter=", ":assigned=", ":updated="];
    let binding_positions = bindings.map(|name| formatted.find(name).unwrap());
    assert!(binding_positions.windows(2).all(|pair| pair[0] < pair[1]));
    let custom_directives = ["v-observe:z=", "v-observe:a="];
    let custom_positions = custom_directives.map(|name| formatted.find(name).unwrap());
    assert!(custom_positions.windows(2).all(|pair| pair[0] < pair[1]));
}

#[test]
fn literal_attributes_sort_only_inside_safe_unique_runs() {
    assert_fixed_point(
        r#"<Widget :value="read()" class="box" id="root" :next="write()" />"#,
        r#"<Widget :value="read()" id="root" class="box" :next="write()" />"#,
    );
    assert_fixed_point(
        r#"<Widget class="first" class="second" :value="read()" />"#,
        r#"<Widget class="first" class="second" :value="read()" />"#,
    );
    assert_fixed_point(
        r#"<Widget title="{{ first() }}" id="root" />"#,
        r#"<Widget title="{{ first() }}" id="root" />"#,
    );
}

#[test]
fn dynamic_argument_bindings_keep_literal_collision_order() {
    assert_fixed_point(
        r#"<Widget :[name]="dynamic" id="literal" class="box" />"#,
        r#"<Widget :[name]="dynamic" id="literal" class="box" />"#,
    );
    assert_fixed_point(
        r#"<Widget v-bind:[name]="dynamic" id="literal" class="box" />"#,
        r#"<Widget :[name]="dynamic" id="literal" class="box" />"#,
    );
}

#[test]
fn comments_and_inline_sibling_whitespace_keep_their_boundaries() {
    assert_fixed_point(
        "<p>Hello<!-- keep -->{{name}}</p>",
        "<p>Hello<!-- keep -->{{ name }}</p>",
    );
    let adjacent = format("<div><i>A</i><i>B</i></div>");
    let separated = format("<div><i>A</i> <i>B</i></div>");
    assert_eq!(adjacent, "<div><i>A</i><i>B</i></div>");
    assert_eq!(separated, "<div><i>A</i> <i>B</i></div>");
    assert_ne!(adjacent, separated);
    assert_eq!(format(&separated), separated);
    for horizontal in ["\t", "   "] {
        assert_fixed_point(
            &format!("<div><i>A</i>{horizontal}<i>B</i></div>"),
            "<div><i>A</i> <i>B</i></div>",
        );
    }
    assert_fixed_point(
        "<p><span>A</span> <!-- keep --> <span>B</span></p>",
        "<p><span>A</span> <!-- keep --> <span>B</span></p>",
    );
    assert_fixed_point(
        "<div><i>A</i>\r<i>B</i></div>",
        "<div><i>A</i>\n  <i>B</i></div>",
    );
    // Vue's default whitespace condensation removes whitespace-only sibling
    // gaps containing either CR or LF. Rewriting the lone CR to the configured
    // layout newline therefore preserves runtime text instead of injecting it.
}

#[test]
fn configured_crlf_and_tabs_do_not_leak_into_adjacent_text() {
    let options = FormatOptions {
        end_of_line: EndOfLine::Crlf,
        use_tabs: true,
        ..FormatOptions::default()
    };
    let source = "<div>\r\n\t<span>Hello</span>\r\n</div>";
    let first = format_template(source, &options).unwrap();
    let second = format_template(&first, &options).unwrap();
    assert_eq!(first, second);
    assert_eq!(
        first.as_str(),
        "<div>\r\n\t<span>Hello</span>\r\n</div>",
        "configured CRLF and tabs must drive layout only, never adjacent text"
    );
}

#[test]
fn wrapped_interpolations_stay_adjacent_to_their_element_boundary() {
    let options = FormatOptions {
        print_width: 30,
        ..FormatOptions::default()
    };
    let source = "<p>{{ veryLongFunctionName(firstArgument, secondArgument) }}</p>";
    let first = format_template(source, &options).unwrap();
    snapshot_bytes("history_template_wrapped.txt", &first);
    let second = format_template(&first, &options).unwrap();
    assert_eq!(first, second);
    assert!(first.starts_with("<p>{{\n"), "{first}");
    assert!(first.ends_with("}}</p>"), "{first}");

    let compact = "<p>A{{ veryLongFunctionName(firstArgument, secondArgument) }}B</p>";
    let first = format_template(compact, &options).unwrap();
    snapshot_bytes("history_template_wrapped_compact.txt", &first);
    let second = format_template(&first, &options).unwrap();
    assert_eq!(first, second);
    assert!(first.starts_with("<p>A{{\n"), "{first}");
    assert!(first.ends_with("}}B</p>"), "{first}");

    let spaced = "<p>A {{ veryLongFunctionName(firstArgument, secondArgument) }} B</p>";
    let first = format_template(spaced, &options).unwrap();
    snapshot_bytes("history_template_wrapped_spaced.txt", &first);
    let second = format_template(&first, &options).unwrap();
    assert_eq!(first, second);
    assert!(first.starts_with("<p>A {{\n"), "{first}");
    assert!(first.ends_with("}} B</p>"), "{first}");

    let mixed = concat!(
        "<a>{{ result.fields ? result.fields[0]?.tableAlias ?? ",
        "result.fields[0]?.table : fallback }} ({{ result.rows.length }})</a>",
    );
    let first = format_template(mixed, &options).unwrap();
    snapshot_bytes("history_template_wrapped_mixed.txt", &first);
    let second = format_template(&first, &options).unwrap();
    assert_eq!(first, second);
    assert!(first.starts_with("<a>{{\n"), "{first}");
    assert!(
        first.ends_with("}} ({{ result.rows.length }})</a>"),
        "{first}"
    );

    let reversed = concat!(
        "<a>{{ result.rows.length }} ({{ result.fields ? ",
        "result.fields[0]?.tableAlias ?? result.fields[0]?.table : fallback }})</a>",
    );
    let first = format_template(reversed, &options).unwrap();
    snapshot_bytes("history_template_wrapped_reversed.txt", &first);
    let second = format_template(&first, &options).unwrap();
    assert_eq!(first, second);
    assert!(
        first.starts_with("<a>{{ result.rows.length }} ({{\n"),
        "{first}"
    );
    assert!(first.ends_with("}})</a>"), "{first}");
}
