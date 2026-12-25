use crate::compile_script::typescript::transform_tsx_to_automatic_js;

#[test]
fn test_transform_tsx_to_automatic_js_imports_runtime_and_lowers_children() {
    let result = transform_tsx_to_automatic_js(
        "const view = (label: string) => <section class=\"card\">{label}<b /></section>;",
        "@example/plugin-ui",
    );
    assert_eq!(
        result.as_str(),
        r#"import { jsx as _jsx, jsxs as _jsxs } from "@example/plugin-ui/jsx-runtime";
const view = (label) => /* @__PURE__ */ _jsxs("section", {
  class: "card",
  children: [label, /* @__PURE__ */ _jsx("b", {})]
});
"#
    );
}

#[test]
fn test_transform_tsx_to_automatic_js_lowers_namespaced_element_names() {
    let result = transform_tsx_to_automatic_js("const view = <svg:path />;", "@example/plugin-ui");
    assert_eq!(
        result.as_str(),
        r#"import { jsx as _jsx } from "@example/plugin-ui/jsx-runtime";
const view = /* @__PURE__ */ _jsx("svg:path", {});
"#
    );
}

#[test]
fn test_transform_tsx_to_automatic_js_imports_create_element_for_key_after_spread() {
    let result = transform_tsx_to_automatic_js(
        "const view = <section {...props} key=\"x\" />;",
        "@example/plugin-ui",
    );
    assert_eq!(
        result.as_str(),
        r#"import { createElement as _createElement } from "@example/plugin-ui";
const view = /* @__PURE__ */ _createElement("section", {
  ...props,
  key: "x"
});
"#
    );
}

#[test]
fn test_transform_tsx_to_automatic_js_preserves_the_explicit_runtime_over_pragmas() {
    let result = transform_tsx_to_automatic_js(
        "/** @jsxRuntime classic @jsxImportSource other-runtime */\nconst view = <section />;",
        "@example/plugin-ui",
    );
    assert_eq!(
        result.as_str(),
        r#"import { jsx as _jsx } from "@example/plugin-ui/jsx-runtime";
/** @jsxRuntime classic @jsxImportSource other-runtime */
const view = /* @__PURE__ */ _jsx("section", {});
"#
    );
}

#[test]
fn test_transform_tsx_to_automatic_js_preserves_legal_headers_that_mention_jsx_pragmas() {
    let result = transform_tsx_to_automatic_js(
        "/*! @license Example. Documentation mentions `@jsxImportSource`. */\nconst view = <section />;",
        "@example/plugin-ui",
    );
    assert_eq!(
        result.as_str(),
        r#"import { jsx as _jsx } from "@example/plugin-ui/jsx-runtime";
/*! @license Example. Documentation mentions `@jsxImportSource`. */
const view = /* @__PURE__ */ _jsx("section", {});
"#
    );
}

#[test]
fn test_transform_tsx_to_automatic_js_preserves_legal_headers_with_jsx_pragmas() {
    let result = transform_tsx_to_automatic_js(
        "/*! @license Example. @jsxImportSource other-runtime */\nconst view = <section />;",
        "@example/plugin-ui",
    );
    assert_eq!(
        result.as_str(),
        r#"import { jsx as _jsx } from "@example/plugin-ui/jsx-runtime";
/*! @license Example. @jsxImportSource other-runtime */
const view = /* @__PURE__ */ _jsx("section", {});
"#
    );
}

#[test]
fn test_transform_tsx_to_automatic_js_preserves_comments_that_only_mention_jsx_pragmas() {
    let result = transform_tsx_to_automatic_js(
        "/** Documentation mentions `@jsxImportSource` in prose. */\nconst view = <section />;",
        "@example/plugin-ui",
    );
    assert_eq!(
        result.as_str(),
        r#"import { jsx as _jsx } from "@example/plugin-ui/jsx-runtime";
/** Documentation mentions `@jsxImportSource` in prose. */
const view = /* @__PURE__ */ _jsx("section", {});
"#
    );
}
