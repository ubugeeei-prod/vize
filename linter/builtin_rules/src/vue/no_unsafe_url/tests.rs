use super::NoUnsafeUrl;
use vize_linter::Linter;
use vize_linter::RuleRegistry;

fn create_linter() -> Linter {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(NoUnsafeUrl));
    Linter::with_registry(registry)
}

#[test]
fn test_valid_static_href() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<a href="/about">About</a>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_warns_static_javascript_src() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<iframe src="javascript:alert(1)"></iframe>"#, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_warns_static_obfuscated_javascript_href() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<a href="java&#x0A;script:alert(1)">Link</a>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_warns_static_vbscript_formaction() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<button formaction="vbscript:msgbox(1)">Submit</button>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_warns_static_executable_data_url() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<iframe src="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=="></iframe>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_allows_static_image_data_url() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<img src="data:image/png;base64,iVBORw0KGgo=">"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_allows_static_image_srcset() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<img srcset="/safe.png 1x, javascript:alert(1) 2x">"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_valid_router_link() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<router-link :to="{ name: 'profile' }">Profile</router-link>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_warns_dynamic_href() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<a :href="userUrl">Link</a>"#, "test.vue");
    assert_eq!(result.warning_count, 1);
    assert_eq!(
        result.diagnostics[0].message,
        "Dynamic :href binding may be vulnerable to XSS via javascript: protocol"
    );
}

#[test]
fn test_allows_sanitized_dynamic_href() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<a :href="safe(link)">Link</a>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_allows_named_url_sanitizer_call() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<a :href="urlSanitizers.safeUrl(userUrl)">Link</a>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_warns_unmarked_url_factory_call() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<a :href="getUrl(userUrl)">Link</a>"#, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_allows_dynamic_href_argument() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<a :[href]="userUrl">Link</a>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_allows_hash_template_href_binding() {
    let linter = create_linter();
    let result = linter.lint_template(r##"<a :href="`#${props.id}`">Link</a>"##, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_allows_hash_concat_href_binding() {
    let linter = create_linter();
    let result = linter.lint_template(r##"<a :href="'#' + props.id">Link</a>"##, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_warns_non_hash_template_href_binding() {
    let linter = create_linter();
    let result = linter.lint_template(r##"<a :href="`${scheme}:${path}`">Link</a>"##, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_hash_template_only_skips_href() {
    let linter = create_linter();
    let result = linter.lint_template(r##"<iframe :src="`#${props.id}`"></iframe>"##, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn only_links_with_an_open_protocol_are_reported() {
    let source = include_str!(
        "../../../../../tests/_fixtures/differential/linter/no-unsafe-url-fixed-prefixes/Case.vue.txt"
    );
    let result = create_linter().lint_sfc(source, "Case.vue");
    let reported: Vec<&str> = result
        .diagnostics
        .iter()
        .filter_map(|diagnostic| source.get(diagnostic.start as usize..diagnostic.end as usize))
        .collect();
    assert_eq!(
        reported,
        [
            r#":href="url""#,
            r#":href="`${url}/users`""#,
            r#":href="`java${url}`""#,
            r#":href="`javascript:${url}`""#,
            r#":href="'/users/' + id ? url : id""#,
            r#":src="`https://example.com/${id}`""#,
        ]
    );
}

#[test]
fn the_fixed_start_is_read_from_the_whole_expression() {
    let linter = create_linter();
    for (expression, expected) in [
        ("'/a'", 0),
        ("('/a/' + id) as string", 0),
        ("'/a/' + id + '/b'", 0),
        ("'#' + id /* section */", 0),
        ("safeUrl(url) /* checked */", 0),
        ("url /* '#' */", 1),
        ("'/a/' + id) + (url", 1),
        ("base + '/a'", 1),
        ("'/a' && url", 1),
        ("`/a` ? url : `/b`", 1),
        ("'#' + id ? url : id", 1),
        ("'java' + 'script:' + id", 1),
    ] {
        let sfc = format!(r#"<template><a :href="{expression}">Link</a></template>"#);
        let result = linter.lint_sfc(&sfc, "test.vue");
        assert_eq!(result.warning_count, expected, "{expression}");
    }
}

#[test]
fn a_base_href_only_accepts_a_fixed_fragment() {
    let linter = create_linter();
    for (source, expected) in [
        (r##"<base :href="`#${id}`" />"##, 0),
        (r#"<base :href="`//${host}/`" />"#, 1),
        (r#"<base :href="`https://${host}/`" />"#, 1),
    ] {
        let sfc = format!("<template>{source}</template>");
        let result = linter.lint_sfc(&sfc, "test.vue");
        assert_eq!(result.warning_count, expected, "{source}");
    }
}

#[test]
fn test_warns_dynamic_src() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<iframe :src="url"></iframe>"#, "test.vue");
    assert_eq!(result.warning_count, 1);
    assert_eq!(
        result.diagnostics[0].message,
        "Dynamic :src binding may be vulnerable to XSS via javascript: protocol"
    );
}

#[test]
fn test_only_reports_active_url_sinks() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<div><MediaPlayer :src="url" /><media-player :src="url" /><img :src="url" /><video :src="url" /><audio :src="url" /><source :src="url" /><a :href="url">link</a><iframe :src="url" /><form :action="url"><button :formaction="url">go</button></form><object :data="url" /><embed :src="url" /><script :src="url" /></div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 7);
}

#[test]
fn test_allows_static_unsafe_urls_in_image_and_component_props() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<div><img src="javascript:alert(1)" /><video src="javascript:alert(1)" /><MediaPlayer src="javascript:alert(1)" /></div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_warns_static_unsafe_urls_in_active_sinks() {
    let linter = create_linter();
    let result = linter.lint_template(
        r#"<div><a href="javascript:alert(1)">link</a><iframe src="javascript:alert(1)" /><form action="javascript:alert(1)" /><object data="data:text/html,<script>alert(1)</script>" /></div>"#,
        "test.vue",
    );
    assert_eq!(result.warning_count, 4);
}

#[test]
fn test_allows_slot_prop_bindings() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<slot name="item" :data="item" />"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_valid_class_binding() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<div :class="classes"></div>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_warns_dynamic_object_data() {
    // `data` is a URL attribute on <object>.
    let linter = create_linter();
    let result = linter.lint_template(r#"<object :data="url"></object>"#, "test.vue");
    assert_eq!(result.warning_count, 1);
}

#[test]
fn test_allows_dynamic_data_prop_on_plain_element() {
    // `data` is not a URL attribute on a <div>; it is a plain attribute.
    let linter = create_linter();
    let result = linter.lint_template(r#"<div :data="rows"></div>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_allows_dynamic_data_prop_on_component() {
    // `:data` on a custom component is an ordinary prop, not a URL.
    let linter = create_linter();
    let result = linter.lint_template(r#"<MyComponent :data="rows" />"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_allows_dynamic_action_prop_on_component() {
    // `:action` on a component is a prop; it is a URL only on <form>.
    let linter = create_linter();
    let result = linter.lint_template(r#"<MyForm :action="doThing" />"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}

#[test]
fn test_allows_dynamic_action_argument() {
    let linter = create_linter();
    let result = linter.lint_template(r#"<form :[action]="url"></form>"#, "test.vue");
    assert_eq!(result.warning_count, 0);
}
