use super::LandmarkRoles;
use vize_linter::Linter;
use vize_linter::RuleRegistry;

fn create_linter() -> Linter {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(LandmarkRoles));
    Linter::with_registry(registry)
}

#[test]
fn test_valid_single_main() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<main>content</main>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_valid_labeled_navs() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<nav aria-label="Primary">nav1</nav><nav aria-label="Footer">nav2</nav>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_valid_dynamically_labeled_navs() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<nav :aria-label="primaryLabel">nav1</nav><nav v-bind:aria-label="footerLabel">nav2</nav>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_valid_bound_literal_labeled_navs() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<nav :aria-label="'Primary'">nav1</nav><nav v-bind:aria-labelledby="'footer-heading'">nav2</nav>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_invalid_duplicate_bound_literal_labels() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<nav :aria-label="'Links'">nav1</nav><nav v-bind:aria-label="'Links'">nav2</nav>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 2);
}

#[test]
fn test_valid_single_nav() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<nav>navigation</nav>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_valid_different_landmarks() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<header>h</header><main>m</main><footer>f</footer>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_invalid_duplicate_main() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<main>first</main><main>second</main>"#, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_invalid_triple_main() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<main>1</main><main>2</main><main>3</main>"#, "test.vue");
    assert_eq!(result.warning_count, 2);
}

#[test]
fn test_invalid_unlabeled_navs() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<nav>nav1</nav><nav>nav2</nav>"#, "test.vue");
    // Both navs lack labels
    assert_eq!(result.warning_count, 2);
}

#[test]
fn test_invalid_one_unlabeled_nav() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<nav aria-label="Primary">nav1</nav><nav>nav2</nav>"#,
        "test.vue",
    );
    // Only the second nav lacks a label
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_invalid_role_main_duplicate() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<main>first</main><div role="main">second</div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn unnamed_sections_are_not_region_landmarks() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<main><section><h2>First</h2></section><section><h2>Second</h2></section></main>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn named_sections_are_region_landmarks() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<section title="News">A</section><section aria-label="News">B</section>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 2);
}

#[test]
fn header_and_footer_in_sectioning_content_are_not_landmarks() {
    let linter = create_linter();
    for (template, expected) in [
        (
            r##"<article><header>A</header><footer>a</footer></article><article><header>B</header><footer>b</footer></article>"##,
            0,
        ),
        (
            r##"<header>Page</header><main><section><div><header>Part</header></div></section></main><footer>Page</footer>"##,
            0,
        ),
        (
            r##"<div role="region" aria-label="News"><header>A</header></div><header>Page</header>"##,
            0,
        ),
        (
            r##"<aside><footer>a</footer></aside><nav><footer>b</footer></nav>"##,
            0,
        ),
        (r##"<header>A</header><header>B</header>"##, 2),
        (r##"<div><footer>A</footer></div><footer>B</footer>"##, 2),
        (
            r##"<article>A</article><header>A</header><header>B</header>"##,
            2,
        ),
        (
            r##"<article><div role="banner">A</div></article><header>B</header>"##,
            2,
        ),
        (
            r##"<article><header :role="'banner'">A</header></article><header>B</header>"##,
            2,
        ),
        (
            r##"<article><footer :role="'contentinfo'">A</footer></article><footer>B</footer>"##,
            2,
        ),
        (
            r##"<div :role="'region'"><header>A</header></div><header>B</header>"##,
            0,
        ),
        (
            r##"<main is="vue:Shell"><header>A</header></main><header>B</header>"##,
            2,
        ),
        (
            r##"<main><Teleport to="body"><header>A</header></Teleport></main><header>B</header>"##,
            2,
        ),
        (
            r##"<main><Teleport to="body"><article><header>A</header></article></Teleport><header>C</header></main><header>B</header>"##,
            0,
        ),
        (
            r##"<main><Teleport to="body" @disabled="true"><header>A</header></Teleport></main><header>B</header>"##,
            2,
        ),
        (
            r##"<main><Shell><header>A</header></Shell></main><header>B</header>"##,
            2,
        ),
        (
            r##"<main><Shell><p>S</p></Shell><header>A</header></main><header>B</header>"##,
            0,
        ),
        (
            r##"<main><Transition><header>A</header></Transition></main><header>B</header>"##,
            0,
        ),
        (
            r##"<main><Teleport to="body" :disabled="''"><header>A</header></Teleport></main><header>B</header>"##,
            0,
        ),
        (
            r##"<div role="region article"><header>A</header></div><header>B</header>"##,
            0,
        ),
        (
            r##"<div role="region article"><header :role="'banner region'">A</header></div><header>B</header>"##,
            2,
        ),
        (
            r##"<article><header :role="headingRole">A</header></article><header>B</header>"##,
            2,
        ),
        (
            r##"<article><header :role="'group'">A</header></article><header>B</header>"##,
            0,
        ),
        (
            r##"<div role="foo region"><header>A</header></div><header>B</header>"##,
            0,
        ),
        (
            r##"<div role="group region"><header>A</header></div><header>B</header>"##,
            2,
        ),
        (
            r##"<main><Teleport to="body" :disabled="true"><header>A</header></Teleport></main><header>B</header>"##,
            0,
        ),
        (
            r##"<main><Teleport to="body" disabled><header>A</header></Teleport></main><header>B</header>"##,
            0,
        ),
        (
            r##"<div :[role]="'region'"><header>A</header></div><header>B</header>"##,
            2,
        ),
        (
            r##"<main><Teleport to="body" :[disabled]="true"><header>A</header></Teleport></main><header>B</header>"##,
            2,
        ),
        (
            r##"<article><header :[role]="'banner'">A</header></article><header>B</header>"##,
            2,
        ),
        (
            r##"<template v-if="ok" role="region"><header>A</header></template><header>B</header>"##,
            2,
        ),
    ] {
        let source = vize_shared_lib::cstr!("<template>{template}</template>");
        let result = linter.lint_sfc(&source, "test.vue");
        assert_eq!(result.warning_count, expected, "{template}");
    }
}
