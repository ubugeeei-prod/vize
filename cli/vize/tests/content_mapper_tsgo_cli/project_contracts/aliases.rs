//! Path, re-export and template aliases resolve through the opened project.

use serde_json::json;

use super::{CompactString, check, host, project};

const CHILD: &str = "<script setup lang=\"ts\">\ndefineProps<{ count: number }>();\n</script>\n<template><span>{{ count }}</span></template>\n";
const INDEX: &str = "export { default as Kid } from \"@/ui/Child.vue\";\n";

const BROKEN: &str = "<script setup lang=\"ts\">
import Direct from \"@/ui/Child.vue\";
import { Kid, Kid as Renamed } from \"~ui\";
import Missing from \"@/ui/Missing.vue\";
import Outside from \"elsewhere/Child.vue\";
</script>
<template>
  <Direct :count=\"1\" /><Direct :count=\"'a'\" />
  <Kid :count=\"'b'\" />
  <Renamed :count=\"'c'\" />
  <renamed :count=\"'d'\" />
  <Missing :count=\"'e'\" /><Outside />
</template>
";
const BROKEN_LINES: [&str; 6] = [
    "src/App.vue(10,13): error TS2322: Type 'string' is not assignable to type 'number'.",
    "src/App.vue(11,13): error TS2322: Type 'string' is not assignable to type 'number'.",
    "src/App.vue(4,21): error TS2307: Cannot find module '@/ui/Missing.vue' or its corresponding type declarations.",
    "src/App.vue(5,21): error TS2307: Cannot find module 'elsewhere/Child.vue' or its corresponding type declarations.",
    "src/App.vue(8,33): error TS2322: Type 'string' is not assignable to type 'number'.",
    "src/App.vue(9,9): error TS2322: Type 'string' is not assignable to type 'number'.",
];

#[test]
fn path_import_and_template_aliases_resolve_through_the_project() {
    let Some(tsgo) = host() else { return };
    let paths = json!({ "paths": { "@/*": ["./src/*"], "~ui": ["./src/ui/index.ts"] } });
    let malformed = BROKEN.replace("{ Kid, Kid as Renamed }", "{ Kid as }");
    let repaired = BROKEN
        .replace("@/ui/Missing.vue", "@/ui/Child.vue")
        .replace("elsewhere/Child.vue", "~ui")
        .replace("import Outside", "import { Kid as Outside }")
        .replace("<Outside />", "<Outside :count=\"2\" />");
    let repaired = ["'a'", "'b'", "'c'", "'d'", "'e'"]
        .iter()
        .fold(repaired, |source, value| source.replace(value, "1"));
    for newline in ["\n", "\r\n"] {
        let run = |app: &str| {
            let project = project(
                &[
                    ("src/ui/Child.vue", CHILD),
                    ("src/ui/index.ts", INDEX),
                    ("src/App.vue", app),
                ],
                newline,
                &paths,
                &json!({}),
            );
            check(&tsgo, project.path())
        };
        assert_eq!(run(BROKEN), BROKEN_LINES, "{newline:?}");
        assert_eq!(
            run(&malformed),
            ["src/App.vue(3,17): error TS1003: Identifier expected."],
            "{newline:?}"
        );
        assert_eq!(run(&repaired), Vec::<CompactString>::new(), "{newline:?}");
    }

    // Without the mapping every aliased import is unresolved, so the resolved
    // types above came from the project options.
    let unmapped = project(
        &[
            ("src/ui/Child.vue", CHILD),
            (
                "src/ui/index.ts",
                "export { default as Kid } from \"./Child.vue\";\n",
            ),
            ("src/App.vue", &repaired),
        ],
        "\n",
        &json!({}),
        &json!({}),
    );
    assert_eq!(
        check(&tsgo, unmapped.path()),
        [
            "src/App.vue(2,20): error TS2307: Cannot find module '@/ui/Child.vue' or its corresponding type declarations.",
            "src/App.vue(3,37): error TS2307: Cannot find module '~ui' or its corresponding type declarations.",
            "src/App.vue(4,21): error TS2307: Cannot find module '@/ui/Child.vue' or its corresponding type declarations.",
            "src/App.vue(5,32): error TS2307: Cannot find module '~ui' or its corresponding type declarations.",
        ]
    );
}
