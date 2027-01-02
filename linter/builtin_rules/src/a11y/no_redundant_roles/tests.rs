use super::NoRedundantRoles;
use vize_linter::Linter;
use vize_linter::RuleRegistry;

fn create_linter() -> Linter {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(NoRedundantRoles));
    Linter::with_registry(registry)
}

#[test]
fn test_valid_no_role() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<nav>Navigation</nav>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_valid_different_role() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<div role="navigation">Navigation</div>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_invalid_nav_navigation() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<nav aria-label="Primary" role="navigation">Navigation</nav>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 1);
    let unnamed = linter.lint_template(r#"<nav role="navigation">Navigation</nav>"#, "test.vue");
    assert_eq!(unnamed.warning_count, 0, "{:?}", unnamed.diagnostics);
}

#[test]
fn test_invalid_button_button() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<button role="button">Click</button>"#, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_invalid_main_main() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<main role="main">Content</main>"#, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn the_scope_decides_the_role_of_a_header_cell() {
    let linter = create_linter();
    for (attributes, expected) in [
        (r#"scope="row" role="columnheader""#, 0),
        (r#"scope="rowgroup" role="columnheader""#, 0),
        (r#":scope="scope" role="columnheader""#, 0),
        (r#"scope="row" role="rowheader""#, 1),
        (r#"scope="ROW" role="rowheader""#, 1),
        (r#"scope="col" role="columnheader""#, 1),
        (r#"role="columnheader""#, 1),
        (r#"scope="col" role="rowheader""#, 0),
        // A later object can replace the scope, an earlier one cannot.
        (r#"scope="row" v-bind="cell" role="rowheader""#, 0),
        (r#":scope="'row'" v-bind="cell" role="rowheader""#, 0),
        (r#"v-bind="cell" scope="row" role="rowheader""#, 1),
    ] {
        let source = vize_shared_lib::cstr!(
            "<template><table><tr><th {attributes}>a</th></tr></table></template>"
        );
        let result = linter.lint_sfc(&source, "test.vue");
        assert_eq!(result.warning_count, expected, "{attributes}");
    }
}

#[test]
fn test_valid_markerless_list_role_workaround() {
    let linter = create_linter();
    let result = linter.lint_sfc(
        r#"<template>
  <ul class="plain" role="list"><li>a</li></ul>
</template>
<style scoped>
.plain { list-style: none; }
</style>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_invalid_list_role_without_markerless_style() {
    let linter = create_linter();
    let result = linter.lint_sfc(
        r#"<template>
  <ul class="plain" role="list"><li>a</li></ul>
</template>
<style scoped>
.plain { list-style: disc; }
</style>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_valid_component_skipped() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<MyNav role="navigation">Navigation</MyNav>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_fix_removes_redundant_role_attribute() {
    let linter = create_linter();
    let source = r#"<nav aria-label="Primary" role="navigation">Navigation</nav>"#;
    let result = linter.lint_template(source, "test.vue");
    assert_eq!(result.warning_count, 1);
    let fixed = result.diagnostics[0]
        .fix
        .as_ref()
        .expect("redundant role emits an edit")
        .apply(source);
    assert_eq!(fixed, r#"<nav aria-label="Primary">Navigation</nav>"#);
    assert_eq!(linter.lint_template(&fixed, "test.vue").warning_count, 0);

    let with_class = r#"<button class="ok" role="button">Click</button>"#;
    let result = linter.lint_template(with_class, "test.vue");
    let fixed = result.diagnostics[0]
        .fix
        .as_ref()
        .expect("edit")
        .apply(with_class);
    assert_eq!(fixed, r#"<button class="ok">Click</button>"#);

    let first_only = r#"<button role="button" role="switch">Click</button>"#;
    let result = linter.lint_template(first_only, "test.vue");
    let fixed = result.diagnostics[0]
        .fix
        .as_ref()
        .expect("edit")
        .apply(first_only);
    assert_eq!(fixed, r#"<button role="switch">Click</button>"#);
    assert_eq!(linter.lint_template(&fixed, "test.vue").warning_count, 0);

    let sfc = "<template>\n  <main role=\"main\">Content</main>\n</template>\n";
    let result = linter.lint_sfc(sfc, "Page.vue");
    assert_eq!(result.warning_count, 1);
    let fixed = result.diagnostics[0]
        .fix
        .as_ref()
        .expect("sfc edit")
        .apply(sfc);
    assert_eq!(fixed, "<template>\n  <main>Content</main>\n</template>\n");

    let jsx = r#"const A = () => <nav aria-label="Primary" role="navigation" />;"#;
    let result = linter.lint_jsx(jsx, "test.jsx", vize_compiler_jsx::JsxLang::Jsx);
    assert_eq!(result.warning_count, 1);
    let fixed = result.diagnostics[0]
        .fix
        .as_ref()
        .expect("jsx edit")
        .apply(jsx);
    assert_eq!(fixed, r#"const A = () => <nav aria-label="Primary" />;"#);
    assert_eq!(
        linter
            .lint_jsx(&fixed, "test.jsx", vize_compiler_jsx::JsxLang::Jsx)
            .warning_count,
        0
    );
}

#[test]
fn third_party_implicit_roles_follow_html_aria() {
    let cases = [
        (r#"<nav role="navigation">x</nav>"#, 0),
        (r#"<section role="region">x</section>"#, 0),
        (
            r#"<select role="listbox" aria-label="s"><option>a</option></select>"#,
            0,
        ),
        (
            r#"<select role="combobox" aria-label="s"><option>a</option></select>"#,
            1,
        ),
        (
            r#"<select multiple role="listbox" aria-label="s"><option>a</option></select>"#,
            1,
        ),
        (
            r#"<select size="3" role="listbox" aria-label="s"><option>a</option></select>"#,
            1,
        ),
        // A bound href stays outside the implicit-role probe.
        (r#"<a :href="href" role="link">x</a>"#, 0),
        (r#"<img src="/a.png" alt="" role="presentation" />"#, 1),
        (r#"<img src="/a.png" alt="" role="img" />"#, 0),
        (
            r#"<input type="text" list="l" role="combobox" aria-label="i" />"#,
            1,
        ),
        (r#"<input :type="kind" role="textbox" aria-label="i" />"#, 0),
        (r#"<form role="form">x</form>"#, 0),
        (
            r#"<details><summary role="button">s</summary>x</details>"#,
            1,
        ),
        (r#"<div role="generic">x</div>"#, 1),
        (r#"<span role="generic">x</span>"#, 1),
        (r#"<p role="paragraph">x</p>"#, 1),
        // A string-literal bind renders as the static role.
        (r#"<button type="button" :role="'button'">x</button>"#, 1),
        (r#"<button type="button" :role="kind">x</button>"#, 0),
        (r#"<img src="/a.png" alt="" :role="'img'" />"#, 0),
    ];
    for (source, warnings) in cases {
        let result = create_linter().lint_template(source, "test.vue");
        assert_eq!(
            result.warning_count, warnings,
            "{source}: {:?}",
            result.diagnostics
        );
    }
}

#[test]
fn page_landmarks_are_not_redundant_in_sectioning_content() {
    let linter = create_linter();
    for (template, expected) in [
        (r#"<article><header role="banner">a</header></article>"#, 0),
        (
            r#"<main><div><footer role="contentinfo">a</footer></div></main>"#,
            0,
        ),
        (
            r#"<section><header :role="'banner'">a</header></section>"#,
            0,
        ),
        (r#"<header role="banner">a</header>"#, 1),
        (r#"<div><footer role="contentinfo">a</footer></div>"#, 1),
        // `is="vue:name"` renders a component, which may not be a section.
        (
            r#"<section is="vue:panel"><header role="banner">a</header></section>"#,
            1,
        ),
        (r#"<article><button role="button">a</button></article>"#, 1),
    ] {
        let sfc = vize_shared_lib::cstr!("<template>{template}</template>");
        let result = linter.lint_sfc(&sfc, "test.vue");
        assert_eq!(result.warning_count, expected, "{template}");
    }
}
