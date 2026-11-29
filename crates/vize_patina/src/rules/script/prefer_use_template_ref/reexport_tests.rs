//! `ref` / `shallowRef` imported from a module other than Vue's.

use std::path::Path;

use crate::linter::Linter;

const RULE: &str = "script/prefer-use-template-ref";

mod value_guards;

/// The `(rule, start)` of every finding for `sfc` linted as `dir/name`.
fn findings(dir: &Path, name: &str, sfc: &str) -> Vec<(&'static str, u32)> {
    let filename = dir.join(name);
    Linter::new()
        .with_enabled_rules(Some(vec![RULE.into()]))
        .lint_sfc(sfc, filename.to_str().expect("utf-8 temp path"))
        .diagnostics
        .iter()
        .map(|diagnostic| (diagnostic.rule_name, diagnostic.start))
        .collect()
}

fn at(sfc: &str, call: &str) -> Vec<(&'static str, u32)> {
    vec![(RULE, sfc.find(call).expect("call") as u32)]
}

fn project(files: &[(&str, &str)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().expect("temp dir");
    for (path, source) in files {
        let path = dir.path().join(path);
        std::fs::create_dir_all(path.parent().expect("parent")).expect("dir");
        std::fs::write(path, source).expect("write");
    }
    dir
}

#[test]
fn follows_a_tsconfig_alias_to_a_module_that_re_exports_its_vue_import() {
    let dir = project(&[
        (
            "tsconfig.json",
            include_str!(
                "../../../../../../tests/_fixtures/differential/linter/prefer-use-template-ref-identity/tsconfig.json.txt"
            ),
        ),
        (
            "common/vueTools.ts",
            include_str!(
                "../../../../../../tests/_fixtures/differential/linter/prefer-use-template-ref-identity/vueTools.ts.txt"
            ),
        ),
    ]);
    let sfc = include_str!(
        "../../../../../../tests/_fixtures/differential/linter/prefer-use-template-ref-identity/AliasedReexport.vue.txt"
    );
    assert_eq!(
        findings(dir.path(), "List.vue", sfc),
        at(sfc, "ref<HTMLElement")
    );
}

#[test]
fn follows_named_star_and_namespace_re_export_chains() {
    let dir = project(&[
        (
            "utils/index.ts",
            "export * from './vue'\nexport * from './math'\n",
        ),
        (
            "utils/math.ts",
            "export const sum = (a: number, b: number) => a + b\n",
        ),
        (
            "utils/vue.ts",
            "export { ref as makeRef, shallowRef } from 'vue'\n",
        ),
    ]);
    let sfc = "<script setup lang=\"ts\">\nimport { makeRef } from './utils'\nimport * as tools from './utils/vue'\nconst root = makeRef(null)\nconst panel = tools.shallowRef(null)\n</script>\n<template><div ref=\"root\"><div ref=\"panel\" /></div></template>\n";
    let root = sfc.find("makeRef(null)").expect("root") as u32;
    let panel = sfc.find("tools.shallowRef(null)").expect("panel") as u32;
    assert_eq!(
        findings(dir.path(), "Chain.vue", sfc),
        vec![(RULE, root), (RULE, panel)]
    );
}

#[test]
fn the_run_scoped_view_resolves_the_same_chain() {
    let dir = project(&[("vue-tools.ts", "export * from 'vue'\n")]);
    let sfc = "<script setup lang=\"ts\">\nimport { ref } from './vue-tools'\nconst root = ref(null)\n</script>\n<template><div ref=\"root\" /></template>\n";
    let filename = dir.path().join("Run.vue");
    let result = Linter::new()
        .with_enabled_rules(Some(vec![RULE.into()]))
        .with_run_scoped_type_sources()
        .lint_sfc(sfc, filename.to_str().expect("utf-8 temp path"));
    assert_eq!(
        result
            .diagnostics
            .iter()
            .map(|diagnostic| (diagnostic.rule_name, diagnostic.start))
            .collect::<Vec<_>>(),
        at(sfc, "ref(null)")
    );
}

#[test]
fn packages_that_re_export_vue_runtime_provide_its_factories() {
    let dir = value_guards::runtime_package_project();
    let termui = include_str!(
        "../../../../../../tests/_fixtures/differential/linter/prefer-use-template-ref-identity/PackageReexport.vue.txt"
    );
    assert_eq!(
        findings(dir.path(), "Termui.vue", termui),
        at(termui, "shallowRef(null)")
    );
    let sfc = "<script setup lang=\"ts\">\nimport { ref } from '@vue/runtime-core'\nconst box = ref(null)\n</script>\n<template><Box ref=\"box\" /></template>\n";
    assert_eq!(findings(dir.path(), "Box.vue", sfc), at(sfc, "ref(null)"));
}

#[test]
fn a_module_that_defines_or_cannot_prove_the_factory_is_not_vue() {
    let dir = project(&[
        (
            "own.ts",
            "export function ref<T>(value: T) { return { value } }\n",
        ),
        (
            "local.ts",
            "function shallowRef() {}\nexport { shallowRef }\n",
        ),
        ("a.ts", "export const ref = () => null\n"),
        ("ambiguous.ts", "export * from './a'\nexport * from 'vue'\n"),
        ("unresolved.ts", "export * from './missing'\n"),
        (
            "shadowed.ts",
            "export * from 'vue'\nexport const ref = () => null\n",
        ),
    ]);
    for import in [
        "import { ref } from './own'",
        "import { shallowRef as ref } from './local'",
        "import { ref } from './ambiguous'",
        "import { ref } from './unresolved'",
        "import { ref } from './shadowed'",
        "import { ref } from './missing'",
        "import { ref } from 'not-installed'",
        "import ref from './own'",
    ] {
        let sfc = format!(
            "<script setup lang=\"ts\">\n{import}\nconst root = ref(null)\n</script>\n<template><div ref=\"root\" /></template>\n"
        );
        assert_eq!(findings(dir.path(), "Own.vue", &sfc), vec![], "{import}");
    }
}

#[test]
fn each_module_is_parsed_once_per_run() {
    let dir = project(&[
        ("composables/vue.ts", "export * from './reactivity'\n"),
        (
            "composables/reactivity.ts",
            "export { ref, shallowRef } from 'vue'\n",
        ),
    ]);
    let linter = Linter::new()
        .with_enabled_rules(Some(vec![RULE.into()]))
        .with_run_scoped_type_sources();
    let mut reports = Vec::new();
    for (name, callee) in [("A.vue", "ref"), ("B.vue", "shallowRef"), ("C.vue", "ref")] {
        let sfc = format!(
            "<script setup lang=\"ts\">\nimport {{ {callee} }} from './composables/vue'\nconst root = {callee}(null)\n</script>\n<template><div ref=\"root\" /></template>\n"
        );
        let filename = dir.path().join(name);
        reports.push(
            linter
                .lint_sfc(&sfc, filename.to_str().expect("utf-8 temp path"))
                .diagnostics
                .len(),
        );
    }
    assert_eq!(reports, vec![1, 1, 1]);
    let parses = linter
        .run_type_sources()
        .expect("run-scoped sources")
        .reexports
        .parses();
    assert_eq!(parses, 2);
}

#[test]
fn concurrent_files_share_one_parse_per_module() {
    let dir = project(&[
        ("composables/vue.ts", "export * from './reactivity'\n"),
        ("composables/reactivity.ts", "export { ref } from 'vue'\n"),
    ]);
    let linter = Linter::new()
        .with_enabled_rules(Some(vec![RULE.into()]))
        .with_run_scoped_type_sources();
    let sfc = "<script setup lang=\"ts\">\nimport { ref } from './composables/vue'\nconst root = ref(null)\n</script>\n<template><div ref=\"root\" /></template>\n";
    let reports: Vec<usize> = std::thread::scope(|scope| {
        let workers: Vec<_> = (0..8)
            .map(|index| {
                let linter = &linter;
                let filename = dir.path().join(format!("Worker{index}.vue"));
                scope.spawn(move || {
                    linter
                        .lint_sfc(sfc, filename.to_str().expect("utf-8 temp path"))
                        .diagnostics
                        .len()
                })
            })
            .collect();
        workers
            .into_iter()
            .map(|worker| worker.join().expect("worker"))
            .collect()
    });
    assert_eq!(reports, vec![1; 8]);
    let parses = linter
        .run_type_sources()
        .expect("run-scoped sources")
        .reexports
        .parses();
    assert_eq!(parses, 2);
}

#[test]
fn local_setup_bindings_do_not_borrow_an_imports_factory_identity() {
    let dir = project(&[("tools.ts", "export { ref as makeRef } from 'vue'\n")]);
    for sfc in [
        include_str!(
            "../../../../../../tests/_fixtures/differential/linter/prefer-use-template-ref-identity/ShadowedFactory.vue.txt"
        ),
        include_str!(
            "../../../../../../tests/_fixtures/differential/linter/prefer-use-template-ref-identity/ShadowedNamespace.vue.txt"
        ),
    ] {
        assert_eq!(
            findings(dir.path(), "Shadow.vue", sfc),
            at(sfc, "realRef(null)")
        );
    }
}

#[test]
fn cyclic_stars_keep_searching_without_hiding_an_unambiguous_factory() {
    let dir = project(&[
        ("a.ts", "export * from './b'\nexport * from 'vue'\n"),
        ("b.ts", "export * from './a'\n"),
        ("empty-a.ts", "export * from './empty-b'\n"),
        ("empty-b.ts", "export * from './empty-a'\n"),
    ]);
    for (module, expected) in [("a", true), ("empty-a", false)] {
        let sfc = format!(
            "<script setup lang=\"ts\">\nimport {{ ref }} from './{module}'\nconst root = ref(null)\n</script>\n<template><div ref=\"root\" /></template>\n"
        );
        let expected = if expected {
            at(&sfc, "ref(null)")
        } else {
            vec![]
        };
        assert_eq!(findings(dir.path(), "Cycle.vue", &sfc), expected);
    }
}

#[test]
fn a_verified_missing_vue_export_allows_an_alias_but_a_competing_export_does_not() {
    let dir = project(&[
        ("node_modules/vue/package.json", r#"{"main":"./index.js"}"#),
        (
            "node_modules/vue/index.js",
            "export const ref = () => null\nexport const computed = () => null\n",
        ),
        (
            "aliases.ts",
            "export { ref as makeRef, ref as computed } from 'vue'\n",
        ),
        (
            "barrel.ts",
            "export * from 'vue'\nexport * from './aliases'\n",
        ),
    ]);
    let sfc = "<script setup lang=\"ts\">\nimport { makeRef, computed } from './barrel'\nconst root = makeRef(null)\nconst other = computed(null)\n</script>\n<template><div ref=\"root\" /><div ref=\"other\" /></template>\n";
    assert_eq!(
        findings(dir.path(), "Aliases.vue", sfc),
        at(sfc, "makeRef(null)")
    );
}

#[test]
fn runtime_implementations_win_over_declaration_counterparts() {
    let dir = project(&[
        ("wrapper.js", "export const makeRef = () => null\n"),
        ("wrapper.d.ts", "export { ref as makeRef } from 'vue'\n"),
        ("factory.js", "export { ref as makeRef } from 'vue'\n"),
        ("factory.d.ts", "export declare const makeRef: () => null\n"),
    ]);
    for extension in ["", ".js"] {
        let sfc = format!(
            "<script setup lang=\"ts\">\nimport {{ makeRef as wrapper }} from './wrapper{extension}'\nimport {{ makeRef }} from './factory{extension}'\nconst root = wrapper(null)\nconst real = makeRef(null)\n</script>\n<template><div ref=\"root\" /><div ref=\"real\" /></template>\n"
        );
        assert_eq!(
            findings(dir.path(), "Values.vue", &sfc),
            at(&sfc, "makeRef(null)")
        );
    }
}

#[test]
fn packages_follow_runtime_exports_and_nested_dependency_hops() {
    let dir = project(&[
        (
            "node_modules/a/package.json",
            r#"{"exports":{"types":"./types.d.ts","import":"./index.js"}}"#,
        ),
        (
            "node_modules/a/types.d.ts",
            "export declare const makeRef: () => null\n",
        ),
        (
            "node_modules/a/index.js",
            "export { ref as makeRef } from 'b'\n",
        ),
        (
            "node_modules/a/node_modules/b/package.json",
            r#"{"main":"./index.js"}"#,
        ),
        (
            "node_modules/a/node_modules/b/index.js",
            "export { ref } from 'vue'\n",
        ),
        (
            "node_modules/blocked/package.json",
            r#"{"exports":{".":null}}"#,
        ),
        (
            "node_modules/blocked/index.js",
            "export { ref as makeRef } from 'vue'\n",
        ),
        (
            "node_modules/environment/package.json",
            r#"{"exports":{"browser":"./wrapper.js","import":"./factory.js"}}"#,
        ),
        (
            "node_modules/environment/wrapper.js",
            "export const makeRef = () => null\n",
        ),
        (
            "node_modules/environment/factory.js",
            "export { ref as makeRef } from 'vue'\n",
        ),
    ]);
    let sfc = "<script setup lang=\"ts\">\nimport { makeRef } from 'a'\nimport { makeRef as blocked } from 'blocked'\nimport { makeRef as environment } from 'environment'\nconst root = makeRef(null)\nconst other = blocked(null)\nconst env = environment(null)\n</script>\n<template><div ref=\"root\" /><div ref=\"other\" /><div ref=\"env\" /></template>\n";
    assert_eq!(
        findings(dir.path(), "Packages.vue", sfc),
        at(sfc, "makeRef(null)")
    );
}

#[test]
fn explicit_default_and_namespace_values_do_not_disappear_into_star_aliases() {
    let dir = project(&[
        ("local.ts", "export default function wrapper() {}\n"),
        (
            "forward.ts",
            "export { default as makeRef } from './local'\n",
        ),
        ("vue.ts", "export { ref as makeRef } from 'vue'\n"),
        (
            "ambiguous.ts",
            "export * from './forward'\nexport * from './vue'\n",
        ),
        (
            "namespace.ts",
            "export * as makeRef from './local'\nexport * from './vue'\n",
        ),
        (
            "namespace-other.ts",
            "export * as tools from './local'\nexport * from './vue'\n",
        ),
        (
            "default-other.ts",
            "export default function wrapper() {}\nexport * from './vue'\n",
        ),
    ]);
    for (module, reports) in [
        ("ambiguous", false),
        ("namespace", false),
        ("namespace-other", true),
        ("default-other", true),
    ] {
        let sfc = format!(
            "<script setup lang=\"ts\">\nimport {{ makeRef }} from './{module}'\nconst root = makeRef(null)\n</script>\n<template><div ref=\"root\" /></template>\n"
        );
        let expected = if reports {
            at(&sfc, "makeRef(null)")
        } else {
            vec![]
        };
        assert_eq!(
            findings(dir.path(), "Explicit.vue", &sfc),
            expected,
            "{module}"
        );
    }
}

#[test]
fn unmodeled_commonjs_exports_are_not_proof_of_a_missing_star_binding() {
    let dir = project(&[
        ("local.cjs", "exports.makeRef = () => ({})\n"),
        ("local.cts", "exports.makeRef = () => ({})\n"),
        (
            "node_modules/local/package.json",
            r#"{"main":"./index.js"}"#,
        ),
        (
            "node_modules/local/index.js",
            "exports.makeRef = () => ({})\n",
        ),
        ("empty.mjs", "// An actual ESM module with no exports.\n"),
        ("empty.js", "export {}\n"),
        ("vue.ts", "export { ref as makeRef } from 'vue'\n"),
    ]);
    for (specifier, reports) in [
        ("./local.cjs", false),
        ("./local.cts", false),
        ("local", false),
        ("./empty.mjs", true),
        ("./empty.js", true),
    ] {
        std::fs::write(
            dir.path().join("barrel.ts"),
            format!("export * from '{specifier}'\nexport * from './vue'\n"),
        )
        .expect("barrel");
        let sfc = "<script setup lang=\"ts\">\nimport { makeRef } from './barrel'\nconst root = makeRef(null)\n</script>\n<template><div ref=\"root\" /></template>\n";
        let expected = if reports {
            at(sfc, "makeRef(null)")
        } else {
            vec![]
        };
        assert_eq!(
            findings(dir.path(), "Cjs.vue", sfc),
            expected,
            "{specifier}"
        );
    }
}

#[test]
fn divergent_legacy_package_entries_cannot_borrow_the_other_hosts_vue_identity() {
    let dir = project(&[
        (
            "node_modules/split/package.json",
            r#"{"module":"./factory.mjs","main":"./wrapper.cjs"}"#,
        ),
        (
            "node_modules/split/factory.mjs",
            "export { ref as makeRef } from 'vue'\n",
        ),
        (
            "node_modules/split/wrapper.cjs",
            "exports.makeRef = () => ({})\n",
        ),
        (
            "node_modules/same/package.json",
            r#"{"module":"./factory.mjs","main":"./factory.mjs"}"#,
        ),
        (
            "node_modules/same/factory.mjs",
            "export { ref as makeRef } from 'vue'\n",
        ),
    ]);
    for (module, reports) in [("split", false), ("same", true)] {
        let sfc = format!(
            "<script setup lang=\"ts\">\nimport {{ makeRef }} from '{module}'\nconst root = makeRef(null)\n</script>\n<template><div ref=\"root\" /></template>\n"
        );
        let expected = if reports {
            at(&sfc, "makeRef(null)")
        } else {
            vec![]
        };
        assert_eq!(
            findings(dir.path(), "Legacy.vue", &sfc),
            expected,
            "{module}"
        );
    }
}
