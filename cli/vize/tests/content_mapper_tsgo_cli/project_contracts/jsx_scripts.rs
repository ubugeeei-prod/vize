//! `lang="tsx"` and `lang="jsx"` script blocks keep their own JSX diagnostics
//! and the template's. An unchecked `jsx` script stays unchecked.

use serde_json::json;
use vize_shared_lib::cstr;

use super::{CompactString, check, host, project};

const CHILD: &str = "<script setup lang=\"ts\">\ndefineProps<{ count: number }>();\n</script>\n<template><span>{{ count }}</span></template>\n";

fn component(
    lang: &str,
    value: &str,
    href: &str,
    declaration: &str,
    member: &str,
) -> CompactString {
    cstr!(
        "<script setup lang=\"{lang}\">\nimport Child from \"./Child.vue\";\nconst view = <Child count={{{value}}} />;\nconst link = <a title=\"💥\" href={{{href}}} />;\n{declaration}\nlabel.{member};\n</script>\n<template>\n  <Child :count=\"{value}\" />\n  <component :is=\"view\" /><component :is=\"link\" />\n  {{{{ label.{member} }}}}\n</template>\n"
    )
}

/// The diagnostics of one broken component, in sorted order.
fn broken(lang: &str) -> Vec<CompactString> {
    [
        "(11,12): error TS2339: Property 'nope' does not exist on type '\"a\"'.",
        "(3,21): error TS2322: Type 'string' is not assignable to type 'number'.",
        "(4,28): error TS2322: Type 'number' is not assignable to type 'string'.",
        "(6,7): error TS2339: Property 'nope' does not exist on type '\"a\"'.",
        "(9,11): error TS2322: Type 'string' is not assignable to type 'number'.",
    ]
    .iter()
    .map(|line| cstr!("src/{lang}.vue{line}"))
    .collect()
}

#[test]
fn jsx_and_tsx_scripts_keep_script_and_template_diagnostics() {
    let Some(tsgo) = host() else { return };
    let label = "const label = \"a\";";
    for newline in ["\n", "\r\n"] {
        for check_js in [true, false] {
            let options = json!({ "allowJs": true, "checkJs": check_js, "jsx": "preserve", "jsxImportSource": "vue" });
            let run = |value: &str, href: &str, declaration: &str, member: &str| {
                let tsx = component("tsx", value, href, declaration, member);
                let jsx = component("jsx", value, href, declaration, member);
                let project = project(
                    &[
                        ("src/Child.vue", CHILD),
                        ("src/tsx.vue", &tsx),
                        ("src/jsx.vue", &jsx),
                    ],
                    newline,
                    &options,
                    &json!({}),
                );
                check(&tsgo, project.path())
            };
            let context = cstr!("{newline:?} checkJs {check_js}");

            let mut expected = broken("tsx");
            if check_js {
                expected.extend(broken("jsx"));
            }
            expected.sort();
            assert_eq!(run("'x'", "1", label, "nope"), expected, "{context}");

            // A syntax error is reported in every script, checked or not, and
            // stops the semantic pass of the program.
            let mut malformed = Vec::new();
            for lang in ["jsx", "tsx"] {
                for column in [7, 9] {
                    malformed.push(cstr!(
                        "src/{lang}.vue(5,{column}): error TS1134: Variable declaration expected."
                    ));
                }
            }
            assert_eq!(
                run("'x'", "1", "const = 1; const label = \"a\";", "nope"),
                malformed,
                "{context}"
            );

            assert_eq!(
                run("1", "'/'", label, "length"),
                Vec::<CompactString>::new(),
                "{context}"
            );
        }
    }
}
