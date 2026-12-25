use super::{default_import, default_import_offset};
use crate::{ide::IdeContext, server::ServerState};
use tower_lsp::lsp_types::Url;

const IMPORT: &str = "import Child from '@scope/ui/Level11.vue';";

fn admitted(script: &str, template: &str, tag: &str) -> (Option<usize>, usize) {
    let source = vize_shared_lib::cstr!(
        "<script setup lang=\"ts\">\n{script}\n</script>\n<template>{template}</template>"
    );
    let state = ServerState::new();
    let uri = Url::parse("file:///native-binding-proof/App.vue").unwrap();
    let needle = vize_shared_lib::cstr!("<{tag}");
    let cursor = source.rfind(needle.as_str()).unwrap() + 1;
    let expected = source.find("@scope/ui/Level11.vue").unwrap();
    let ctx = IdeContext::testing(&state, &uri, cursor, source.into());
    (default_import_offset(&ctx, tag), expected)
}

#[test]
fn ordinary_default_alias_and_kebab_imports_keep_original_specifier_offsets() {
    for (script, tag) in [
        (IMPORT, "Child"),
        (
            "import 'side-effect';\nimport Child from '@scope/ui/Level11.vue';",
            "Child",
        ),
        (
            "import { default as Child } from '@scope/ui/Level11.vue';",
            "Child",
        ),
        (
            "// import Fake from './Other.vue';\nimport Child from '@scope/ui/Level11.vue';",
            "Child",
        ),
        (
            "const unicode = '雪🌸';\r\nimport Child from '@scope/ui/Level11.vue';",
            "Child",
        ),
        (
            "import ChildCard from '@scope/ui/Level11.vue';",
            "child-card",
        ),
    ] {
        let template = vize_shared_lib::cstr!("<{tag} :depth=\"1\" />");
        let (actual, expected) = admitted(script, &template, tag);
        assert_eq!(actual, Some(expected), "{script}");
    }
}

#[test]
fn multiline_and_commented_imports_return_the_parsed_specifier() {
    for script in [
        "import Child from\n  '@scope/ui/Level11.vue';",
        "import Child from /* ui */ '@scope/ui/Level11.vue';",
    ] {
        let source = vize_shared_lib::cstr!(
            "<script setup lang=\"ts\">\n{script}\n</script>\n<template><Child :depth=\"1\" /></template>"
        );
        let state = ServerState::new();
        let uri = Url::parse("file:///native-binding-proof/App.vue").unwrap();
        let cursor = source.rfind("<Child").unwrap() + 1;
        let expected = source.find("@scope/ui/Level11.vue").unwrap();
        let ctx = IdeContext::testing(&state, &uri, cursor, source.into());
        assert_eq!(
            default_import(&ctx, "Child"),
            Some((expected, "@scope/ui/Level11.vue".to_string())),
            "{script}"
        );
    }
}

#[test]
fn exact_usage_scope_keeps_unrelated_loops_siblings_and_own_slot_bindings() {
    for template in [
        "<section v-for=\"row in []\"><Child :depth=\"1\" /></section>",
        "<section v-for=\"child in []\"><Child :depth=\"1\" /></section>",
        "<section v-for=\"Child in []\"><Child /></section><Child :depth=\"1\" />",
        "<Child v-slot=\"{ Child }\" :depth=\"1\"><span /></Child>",
        "<section v-for=\"{ Child: row } in []\"><Child :depth=\"1\" /></section>",
    ] {
        let (actual, expected) = admitted(IMPORT, template, "Child");
        assert_eq!(actual, Some(expected), "{template}");
    }
}

#[test]
fn matching_template_declarations_keep_their_own_component_identity() {
    for template in [
        "<section v-for=\"Child in []\"><Child :depth=\"1\" /></section>",
        "<Child v-for=\"Child in []\" :depth=\"1\" />",
        "<section v-for=\"{ item: Child } in []\"><Child :depth=\"1\" /></section>",
        "<Host v-slot=\"{ Child }\"><Child :depth=\"1\" /></Host>",
    ] {
        assert_eq!(admitted(IMPORT, template, "Child").0, None, "{template}");
    }
}

#[test]
fn comments_strings_type_only_and_unrelated_imports_never_authenticate_a_tag() {
    for script in [
        "// import Child\nimport Actual from '@scope/ui/Level11.vue';",
        "const decoy = \"import Child from '@scope/ui/Level11.vue'\";",
        "import type Child from '@scope/ui/Level11.vue';",
        "import { type default as Child } from '@scope/ui/Level11.vue';",
        "import * as Child from '@scope/ui/Level11.vue';",
        "import { Child } from '@scope/ui/Level11.vue';",
        "import child from '@scope/ui/Level11.vue'; const Child = {};",
        "import Child from '@scope/ui/Level11.vue'; const Child = {};",
        "const Child = {}; import Child from '@scope/ui/Level11.vue';",
        "import Child from '@scope/ui/Level11.vue'; const broken = ;",
    ] {
        assert_eq!(
            admitted(script, "<Child :depth=\"1\" />", "Child").0,
            None,
            "{script}"
        );
    }
}

#[test]
fn builtin_components_keep_their_runtime_identity() {
    for tag in [
        "Transition",
        "KeepAlive",
        "Teleport",
        "Suspense",
        "Component",
    ] {
        let script = vize_shared_lib::cstr!("import {tag} from '@scope/ui/Level11.vue';");
        let template = vize_shared_lib::cstr!("<{tag} :depth=\"1\" />");
        assert_eq!(admitted(&script, &template, tag).0, None, "{tag}");
    }
}

#[test]
fn plain_module_imports_and_options_registrations_use_the_existing_routes() {
    let source = "<script lang=\"ts\">\nimport Child from '@scope/ui/Level11.vue';\nexport default { components: { Child } };\n</script>\n<template><Child :depth=\"1\" /></template>";
    let state = ServerState::new();
    let uri = Url::parse("file:///native-binding-proof/App.vue").unwrap();
    let cursor = source.rfind("<Child").unwrap() + 1;
    let ctx = IdeContext::testing(&state, &uri, cursor, source.into());
    assert_eq!(default_import_offset(&ctx, "Child"), None);
}

#[test]
fn derived_pug_scopes_authenticate_only_the_mapped_component_use() {
    for (template, expected) in [
        ("section(v-for=\"row in []\")\n  Child(:depth=\"1\")", true),
        (
            "section(v-for=\"Child in []\")\n  Child(:depth=\"1\")",
            false,
        ),
        ("Host(v-slot=\"{ Child }\")\n  Child(:depth=\"1\")", false),
    ] {
        let source = vize_shared_lib::cstr!(
            "<script setup lang=\"ts\">\n{IMPORT}\n</script>\n<template lang=\"pug\">\n{template}\n</template>"
        );
        let state = ServerState::new();
        let uri = Url::parse("file:///native-binding-proof/App.vue").unwrap();
        let cursor = source.rfind("Child(:depth").unwrap() + 1;
        let offset = source.find("@scope/ui/Level11.vue").unwrap();
        let ctx = IdeContext::testing(&state, &uri, cursor, source.into());
        assert_eq!(
            default_import_offset(&ctx, "Child"),
            expected.then_some(offset),
            "{template}"
        );
    }
}

#[test]
fn patterned_arm_component_alias_blocks_the_unrelated_script_import() {
    let project = crate::test_support::tempdir().unwrap();
    std::fs::write(
        project.path().join("vite.config.mjs"),
        r#"export default { vue: { experimentals: { patternedTemplate: true } } };"#,
    )
    .unwrap();
    let state = ServerState::new();
    state.load_workspace_config(project.path());
    let uri = Url::from_file_path(project.path().join("App.vue")).unwrap();
    let source = vize_shared_lib::cstr!(
        "<script setup lang=\"ts\">\n{IMPORT}\nconst subject = {{ component: Child }};\n</script>\n<template v-match=\"subject\"><section v-when=\"{{ component: const Child }}\"><Child :depth=\"1\" /></section></template>"
    );
    let cursor = source.rfind("<Child").unwrap() + 1;
    let ctx = IdeContext::testing(&state, &uri, cursor, source.into());
    let (croquis, _) = crate::ide::template_scope::analyze(&ctx).unwrap();
    assert!(
        croquis.pattern_diagnostics.is_empty(),
        "{:?}",
        croquis.pattern_diagnostics
    );
    assert_eq!(default_import_offset(&ctx, "Child"), None);
}

#[test]
fn art_variant_component_scopes_do_not_inherit_a_siblings_loop_alias() {
    for (template, expected) in [
        ("<section v-for=\"Child in []\"><Child /></section>", false),
        ("<Child :depth=\"1\" />", true),
    ] {
        let source = vize_shared_lib::cstr!(
            "<script setup lang=\"ts\">\n{IMPORT}\n</script>\n<art title=\"Scope\" component=\"./Child.vue\"><variant name=\"First\" default><section v-for=\"Child in []\"><Child /></section></variant><variant name=\"Second\">{template}</variant></art>"
        );
        let state = ServerState::new();
        let uri = Url::parse("file:///native-binding-proof/Scope.art.vue").unwrap();
        let cursor = source.rfind("<Child").unwrap() + 1;
        let offset = source.find("@scope/ui/Level11.vue").unwrap();
        let ctx = IdeContext::testing(&state, &uri, cursor, source.into());
        assert_eq!(
            default_import_offset(&ctx, "Child"),
            expected.then_some(offset),
            "{template}"
        );
    }
}

#[test]
fn attribute_values_cannot_impersonate_parsed_component_tags_or_props() {
    for (template, needle) in [
        ("<Child depth=\"1\" title=\"<Child/>\" />", "<Child"),
        ("<Child :depth=\"1\" :title=\"'<Child/>'\" />", "<Child"),
        (
            "<Child depth=\"1\" title=\"<Child depth=ghost/>\" />",
            "depth=ghost",
        ),
        (
            "<Child :depth=\"1\" :title=\"'<Child depth=ghost/>'\" />",
            "depth=ghost",
        ),
        ("<Child :depth=\"1\" :title=\"'ChildText'\" />", "ChildText"),
        (
            "<Child :depth=\"1\"><Child :depth=\"2\" :title=\"'<Child/>'\" /></Child>",
            "<Child",
        ),
        ("<Child :depth=\"1\"><!-- <Child/> --></Child>", "<Child"),
        ("<Child :depth=\"1\"></Child>", "</Child"),
    ] {
        let source = vize_shared_lib::cstr!(
            "<script setup lang=\"ts\">\n{IMPORT}\n</script>\n<template>{template}</template>"
        );
        let state = ServerState::new();
        let uri = Url::parse("file:///native-binding-proof/App.vue").unwrap();
        let cursor = source.rfind(needle).unwrap() + 1;
        let ctx = IdeContext::testing(&state, &uri, cursor, source.into());
        assert_eq!(default_import_offset(&ctx, "Child"), None, "{template}");
    }
}

#[test]
fn genuine_tag_and_prop_tokens_survive_neighboring_attribute_strings() {
    let template = "<Child :depth=\"1\" :title=\"'<Child/>'\" />";
    for needle in ["<Child", ":depth"] {
        let source = vize_shared_lib::cstr!(
            "<script setup lang=\"ts\">\n{IMPORT}\n</script>\n<template>{template}</template>"
        );
        let state = ServerState::new();
        let uri = Url::parse("file:///native-binding-proof/App.vue").unwrap();
        let cursor = source.find(needle).unwrap() + 1;
        let expected = source.find("@scope/ui/Level11.vue").unwrap();
        let ctx = IdeContext::testing(&state, &uri, cursor, source.into());
        assert_eq!(
            default_import_offset(&ctx, "Child"),
            Some(expected),
            "{needle}"
        );
    }
}

#[test]
fn pug_attribute_values_cannot_impersonate_component_tokens() {
    for (template, needle, expected) in [
        ("Child(:depth=\"1\" :title=\"'<Child/>'\")", "<Child", false),
        (
            "Child(depth=\"1\" title=\"<Child depth=ghost/>\")",
            "depth=ghost",
            false,
        ),
        (
            "Child(:depth=\"1\" :title=\"'<Child depth=ghost/>'\")",
            "depth=ghost",
            false,
        ),
        ("Child(:depth=\"1\")", "\nChild", true),
        ("Child(:depth=\"1\")", ":depth", true),
    ] {
        let source = vize_shared_lib::cstr!(
            "<script setup lang=\"ts\">\n{IMPORT}\n</script>\n<template lang=\"pug\">\n{template}\n</template>"
        );
        let state = ServerState::new();
        let uri = Url::parse("file:///native-binding-proof/App.vue").unwrap();
        let cursor = source.rfind(needle).unwrap() + 1;
        let offset = source.find("@scope/ui/Level11.vue").unwrap();
        let ctx = IdeContext::testing(&state, &uri, cursor, source.into());
        assert_eq!(
            default_import_offset(&ctx, "Child"),
            expected.then_some(offset),
            "{template} {needle}"
        );
    }
}
