//! CSS module names and classes are typed from the authored blocks, and
//! `strictCssModules` closes the class list.

use serde_json::json;

use super::{CompactString, check, host, project};

const APP: &str = "<script setup lang=\"ts\">
import { useCssModule } from \"vue\";
const style = useCssModule();
const named = useCssModule(\"tokens\");
style.root.length; style.missing;
named.active.length; named.missing;
useCssModule(\"nope\");
style.root.gone;
</script>
<template>
  <p>💥</p><div :class=\"$style.root\" /><div :class=\"$style.missing\" />
  <div :class=\"tokens.active\" /><div :class=\"tokens.missing\" />
</template>
<style module>
.root { color: red; }
</style>
<style module=\"tokens\">
.active { color: red; }
</style>
";

/// vue-tsc reports the unknown module name as TS2339; Vize types the accepted
/// names as a union, so the host reports the argument.
const UNKNOWN_NAME: &str = "src/App.vue(7,14): error TS2345: Argument of type '\"nope\"' is not assignable to parameter of type '\"tokens\"'.";
const WRONG_MEMBER: &str =
    "src/App.vue(8,12): error TS2339: Property 'gone' does not exist on type 'string'.";
const STRICT: [&str; 4] = [
    "src/App.vue(11,60): error TS2339: Property 'missing' does not exist on type '{ root: string; }'.",
    "src/App.vue(12,53): error TS2339: Property 'missing' does not exist on type '{ active: string; }'.",
    "src/App.vue(5,26): error TS2339: Property 'missing' does not exist on type '{ root: string; }'.",
    "src/App.vue(6,28): error TS2339: Property 'missing' does not exist on type '{ active: string; }'.",
];

#[test]
fn css_module_names_and_classes_keep_their_authored_contract() {
    let Some(tsgo) = host() else { return };
    let repaired = APP
        .replace(" style.missing;", "")
        .replace(" named.missing;", "")
        .replace("useCssModule(\"nope\");\nstyle.root.gone;\n", "")
        .replace("<div :class=\"$style.missing\" />", "")
        .replace("<div :class=\"tokens.missing\" />", "");
    let malformed = APP.strip_suffix("</style>\n").unwrap();
    for newline in ["\n", "\r\n"] {
        for strict in [false, true] {
            let run = |source: &str| {
                let project = project(
                    &[("src/App.vue", source)],
                    newline,
                    &json!({}),
                    &json!({ "strictCssModules": strict }),
                );
                check(&tsgo, project.path())
            };
            let mut expected = vec![UNKNOWN_NAME, WRONG_MEMBER];
            if strict {
                expected.extend(STRICT);
            }
            expected.sort_unstable();
            assert_eq!(run(APP), expected, "{newline:?} strict {strict}");
            // vue-tsc accepts the unterminated block.
            assert_eq!(
                run(malformed),
                [
                    "src/App.vue(17,1): error vize100001: Malformed <style> block: the closing tag is missing."
                ],
                "{newline:?} strict {strict}"
            );
            assert_eq!(
                run(&repaired),
                Vec::<CompactString>::new(),
                "{newline:?} strict {strict}"
            );
        }
    }
}
