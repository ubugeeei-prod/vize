//! Related information names the authored file and range it belongs to: the
//! same SFC, another SFC or a TypeScript module, never a generated position.

use std::path::Path;

use serde_json::json;

use super::{CompactString, check, host, project};
use crate::content_mapper_tsgo_cli::{output_text, run_tsgo};

const CHILD: &str = "<script setup lang=\"ts\">
/* 💥 */ defineProps<{ count: number }>();
</script>
<template><span>{{ count }}</span></template>
";
const TAKE: &str = "export function take(value: number, other: string): void {}\n";
const PARENT: &str = "<script setup lang=\"ts\">
import Child from \"./Child.vue\";
import { take } from \"./take\";
const box: { size: number } = { size: \"x\" };
</script>
<template>
  <p>💥 {{ take(box.size) }}</p>
  <Child :count=\"'x'\" />
  <Child />
</template>
";

/// `file:line:column` of a related location, then its message without the
/// type it displays.
const RELATED: [&str; 4] = [
    "src/Child.vue:2:24 - 'count' is declared here.",
    "src/Child.vue:2:24 - The expected type comes from property 'count' which is declared here",
    "src/Parent.vue:4:14 - The expected type comes from property 'size' which is declared here",
    "src/take.ts:1:37 - An argument for 'other' was not provided.",
];
/// Every primary and related location, each with its code or `related`.
const LOCATIONS: [&str; 8] = [
    "src/Child.vue:2:24 related",
    "src/Child.vue:2:24 related",
    "src/Parent.vue:4:14 related",
    "src/Parent.vue:4:33 TS2322",
    "src/Parent.vue:7:12 TS2554",
    "src/Parent.vue:8:11 TS2322",
    "src/Parent.vue:9:4 TS2345",
    "src/take.ts:1:37 related",
];

/// The pretty report without terminal colors.
fn pretty(tsgo: &Path, project: &Path) -> CompactString {
    let output = run_tsgo(
        tsgo,
        project,
        &[
            "--runExternalCode",
            "--noEmit",
            "-p",
            "tsconfig.json",
            "--pretty",
            "true",
        ],
    );
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
    let text = std::str::from_utf8(&output.stdout).unwrap();
    let mut plain = CompactString::default();
    let mut rest = text;
    while let Some((before, after)) = rest.split_once("\u{1b}[") {
        plain.push_str(before);
        rest = after.split_once('m').unwrap().1;
    }
    plain.push_str(rest);
    plain
}

/// `file:line:column - message` heads of the report, indented when related.
fn heads(report: &str) -> Vec<(bool, &str, &str)> {
    report
        .lines()
        .filter_map(|line| {
            let related = line.starts_with("  src/");
            (related || line.starts_with("src/"))
                .then(|| line.trim_start().split_once(" - "))
                .flatten()
                .map(|(location, message)| (related, location, message))
        })
        .collect()
}

#[test]
fn related_information_names_authored_files_and_ranges() {
    let Some(tsgo) = host() else { return };
    let repaired = PARENT
        .replace("size: \"x\"", "size: 1")
        .replace("take(box.size)", "take(box.size, 'y')")
        .replace(
            "<Child :count=\"'x'\" />\n  <Child />",
            "<Child :count=\"1\" />",
        );
    let malformed = PARENT.replace("const box:", "const = 1; const box:");
    for newline in ["\n", "\r\n"] {
        let setup = |parent: &str| {
            project(
                &[
                    ("src/Child.vue", CHILD),
                    ("src/take.ts", TAKE),
                    ("src/Parent.vue", parent),
                ],
                newline,
                &json!({}),
                &json!({}),
            )
        };
        let broken = setup(PARENT);
        let report = pretty(&tsgo, broken.path());
        let report = report.replace('\\', "/");
        let heads = heads(&report);
        let mut related = heads
            .iter()
            .filter(|(related, ..)| *related)
            .map(|(_, location, message)| {
                let message = message.split(" on type ").next().unwrap();
                vize_shared_lib::cstr!("{location} - {message}")
            })
            .collect::<Vec<_>>();
        related.sort();
        assert_eq!(related, RELATED, "{newline:?}\n{report}");
        let mut locations = heads
            .iter()
            .map(|(related, location, message)| {
                let code = message
                    .strip_prefix("error ")
                    .and_then(|message| message.split_once(':'))
                    .map_or("related", |(code, _)| code);
                assert_eq!(*related, code == "related", "{report}");
                vize_shared_lib::cstr!("{location} {code}")
            })
            .collect::<Vec<_>>();
        locations.sort();
        assert_eq!(locations, LOCATIONS, "{newline:?}\n{report}");
        // Every location is shown with its authored source line.
        for line in [
            "4 const box: { size: number } = { size: \"x\" };",
            "1 export function take(value: number, other: string): void {}",
            "2 /* 💥 */ defineProps<{ count: number }>();",
            "8   <Child :count=\"'x'\" />",
        ] {
            assert!(
                report.lines().any(|shown| shown.trim() == line),
                "{newline:?} {line}\n{report}"
            );
        }

        assert_eq!(
            check(&tsgo, setup(&malformed).path()),
            [
                "src/Parent.vue(4,7): error TS1134: Variable declaration expected.",
                "src/Parent.vue(4,9): error TS1134: Variable declaration expected.",
            ],
            "{newline:?}"
        );
        assert_eq!(
            check(&tsgo, setup(&repaired).path()),
            Vec::<CompactString>::new(),
            "{newline:?}"
        );
    }
}
