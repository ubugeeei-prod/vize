//! `type/no-deprecated` on names whose tags sit elsewhere: destructured and
//! inherited members, overloads, re-exports. Names the document itself settles
//! are not asked about, and none of these may be mistaken for one.
use super::super::{corsa_available, lint_sfc_with_corsa};
use crate::{LintPreset, Linter};
use std::path::Path;

const RULE: &str = "type/no-deprecated";

const LEGACY: &str = r#"/** @deprecated use next */
export const oldValue = 1;
/** @deprecated */
export function oldCall(): number { return 1; }
export interface Api {
  /** @deprecated use fresh */
  old: number;
  fresh: number;
  /** @deprecated */
  run(): void;
}
export declare const api: Api;
export declare function overloaded(value: string): string;
/** @deprecated number form */
export declare function overloaded(value: number): number;
export declare class Base {
  /** @deprecated */
  inherited: number;
}
"#;

const BARREL: &str = r#"export { oldValue as renamed, oldCall as again } from './legacy';
/** @deprecated through here */
export { api as viaTag } from './legacy';
export { fine } from './fine';
"#;

/// Line and column of each report, in order.
fn reported(component: &str) -> Vec<(usize, usize)> {
    let workspace = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/vize-tests");
    std::fs::create_dir_all(&workspace).expect("test workspace");
    let project = tempfile::Builder::new()
        .prefix("deprecated-names-")
        .tempdir_in(workspace)
        .expect("temporary project");
    let source_dir = project.path().join("src");
    std::fs::create_dir_all(&source_dir).expect("source directory");
    let write = |path: &str, text: &str| {
        std::fs::write(project.path().join(path), text).expect("project file");
    };
    write(
        "package.json",
        r#"{"name":"deprecated-names","private":true}"#,
    );
    write(
        "tsconfig.json",
        r#"{"compilerOptions":{"module":"ESNext","moduleResolution":"Bundler","strict":true,"target":"ESNext","noEmit":true},"include":["src/**/*.ts","src/**/*.vue"]}"#,
    );
    write("src/legacy.ts", LEGACY);
    write("src/fine.ts", "export const fine = 1;\n");
    write("src/barrel.ts", BARREL);
    write("src/Names.vue", component);
    let path = source_dir.join("Names.vue");
    let linter =
        Linter::with_preset(LintPreset::Opinionated).with_enabled_rules(Some(vec![RULE.into()]));
    let result = lint_sfc_with_corsa(&linter, component, path.to_str().expect("UTF-8 path"));
    let mut found = result
        .diagnostics
        .iter()
        .filter(|diagnostic| diagnostic.rule_name == RULE)
        .map(|diagnostic| {
            let before = &component[..diagnostic.start as usize];
            let line_start = before.rfind('\n').map_or(0, |newline| newline + 1);
            (
                before.matches('\n').count() + 1,
                before.len() - line_start + 1,
            )
        })
        .collect::<Vec<_>>();
    found.sort_unstable();
    found
}

#[test]
fn members_and_overloads_keep_their_tags_through_local_names() {
    if !corsa_available() {
        return;
    }
    let component = r#"<script setup lang="ts">
import { api, oldValue, oldCall, overloaded, Base } from "./legacy";
const { old, fresh, run: execute } = api;
const { old: alias = 2 } = api;
const [first] = [api.old];
let copy = old;
copy = alias + fresh + first;
execute();
function local(old: number) { return old + copy; }
class Derived extends Base {
  constructor(inherited: number) { super(); this.inherited = inherited; }
}
const box = { old, fresh };
void [local(oldValue), oldCall(), overloaded(1), overloaded("a"), Derived, box.old];
</script>
"#;
    assert_eq!(
        reported(component),
        [
            (3, 9),
            (3, 21),
            (4, 9),
            (5, 22),
            (8, 1),
            (11, 50),
            (14, 13),
            (14, 24),
            (14, 35)
        ]
    );
}

#[test]
fn re_exports_and_namespaces_reach_the_deprecated_target() {
    if !corsa_available() {
        return;
    }
    let component = r#"<script setup lang="ts">
import { renamed, again, viaTag, fine } from "./barrel";
import * as all from "./legacy";
import { missing } from "./nowhere";
const plain = renamed + again() + fine;
void [plain, viaTag, viaTag.fresh, all.oldValue, all.oldCall(), missing];
</script>
"#;
    assert_eq!(reported(component), [(5, 15), (5, 25), (6, 40), (6, 54)]);
}

#[test]
fn a_tag_in_the_document_marks_its_own_names() {
    if !corsa_available() {
        return;
    }
    let component = r#"<script setup lang="ts">
/** @deprecated use kept */
const gone = 1;
/** @deprecated */
function dropped() { return gone; }
const kept = gone + 1;
function outer() { /** @deprecated inner */ const nested = 1; return nested + kept; }
void [dropped(), outer()];
</script>
<template><p>{{ gone }} {{ kept }} {{ dropped() }}</p></template>
"#;
    assert_eq!(reported(component), [(5, 29), (6, 14), (8, 7)]);
}
