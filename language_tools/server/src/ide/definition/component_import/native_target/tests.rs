use super::resolve_native_component_file;
use crate::{
    ide::{DefinitionService, HoverService, IdeContext},
    server::ServerState,
    test_support::native_component::Workspace,
};
use serde_json::json;
use std::sync::Arc;
use tower_lsp::lsp_types::Url;

const GENERIC_PROP_HOVER: &str = "**depth**\n\n_Component prop_\n\n```typescript\ndepth: number\n```\n\n**Requirement**\n\nRequired\n\n**Example**\n\n```vue\n<Child depth=\"...\" />\n<Child :depth=\"value\" />\n```\n\n**Docs**\n\n[Vue Component Props](https://vuejs.org/guide/components/props.html)";
const CONCRETE_PROP_HOVER: &str = "```typescript\n(property) depth: string\n```";

#[test]
fn native_selected_package_branch_supplies_tag_definition_and_generic_prop_hover() {
    crate::runtime::block_on(async {
        let Some(runtime) = crate::test_support::tsgo() else {
            return;
        };
        for (custom, selected, props, expected_prop) in [
            (
                false,
                "Level11",
                "{ depth: number; items?: readonly T[]; }",
                GENERIC_PROP_HOVER,
            ),
            (true, "Custom", "{ depth: string; }", CONCRETE_PROP_HOVER),
        ] {
            let workspace = Workspace::new(custom);
            let source = Workspace::source("Level11").replace("\n", "\r\n");
            let state = ServerState::new();
            workspace.open(&state, &source, 1);
            let bridge = workspace.bridge(runtime.clone()).await;
            let tag = IdeContext::new(&state, &workspace.uri, source.rfind("<Child").unwrap() + 2)
                .unwrap();
            // The synchronous resolver keeps failing closed on the retained
            // conditional and nonexistent legacy candidates.
            assert!(DefinitionService::definition(&tag).is_none());
            let expected = workspace.target(selected);
            assert_eq!(
                resolve_native_component_file(&tag, "Child", &bridge).await,
                Some(expected.clone())
            );
            let definition =
                DefinitionService::definition_with_corsa(&tag, Some(Arc::clone(&bridge)))
                    .await
                    .unwrap();
            assert_eq!(
                serde_json::to_value(definition).unwrap(),
                json!({
                    "uri": Url::from_file_path(expected).unwrap(),
                    "range": {"start":{"line":0,"character":0},"end":{"line":0,"character":0}}
                })
            );
            let hover = HoverService::hover_with_corsa(&tag, Some(Arc::clone(&bridge)))
                .await
                .unwrap();
            let expected_tag = vize_shared_lib::cstr!(
                "```typescript\nconst Child: VueComponent &\n{{\n  props: {props};\n}}\n```\n\nVue component: {selected}.vue"
            );
            assert_eq!(
                serde_json::to_value(hover).unwrap(),
                json!({
                    "contents":{"kind":"markdown","value":expected_tag.as_str()},
                    "range":{"start":{"line":4,"character":11},"end":{"line":4,"character":16}}
                })
            );
            let prop = IdeContext::new(&state, &workspace.uri, source.rfind(":depth").unwrap() + 3)
                .unwrap();
            let hover = HoverService::hover_with_corsa(&prop, Some(Arc::clone(&bridge)))
                .await
                .unwrap();
            assert_eq!(
                serde_json::to_value(hover).unwrap(),
                json!({
                    "contents":{"kind":"markdown","value":expected_prop},
                    "range":{"start":{"line":4,"character":18},"end":{"line":4,"character":23}}
                })
            );
            bridge.shutdown().await.unwrap();
        }
    });
}

#[test]
fn selected_barrels_never_follow_commented_reexports_for_component_contracts() {
    crate::runtime::block_on(async {
        let Some(runtime) = crate::test_support::tsgo() else {
            return;
        };
        for clause in ["Child", "{ Child }"] {
            let workspace = Workspace::new(false);
            let source = Workspace::source("Level11").replace(
                "import Child from '@scope/ui/Level11.vue';",
                vize_shared_lib::cstr!("import {clause} from '@scope/ui/Barrel';").as_str(),
            );
            let state = ServerState::new();
            workspace.open(&state, &source, 1);
            let bridge = workspace.bridge(runtime.clone()).await;
            let ctx = IdeContext::new(&state, &workspace.uri, source.rfind("<Child").unwrap() + 2)
                .unwrap();
            assert_eq!(super::super::resolve_component_file(&ctx, "Child"), None);
            let definition =
                crate::ide::definition::module_specifier::definition_at_offset_with_corsa(
                    &ctx,
                    &bridge,
                    source.find("@scope/ui/Barrel").unwrap() + 1,
                )
                .await
                .unwrap();
            let selected = workspace
                .directory
                .path()
                .join("node_modules/@scope/ui/src/Barrel.ts")
                .canonicalize()
                .unwrap();
            assert_eq!(
                serde_json::to_value(definition).unwrap(),
                json!({
                    "uri": Url::from_file_path(selected).unwrap(),
                    "range":{"start":{"line":0,"character":0},"end":{"line":0,"character":0}}
                })
            );
            assert_eq!(
                resolve_native_component_file(&ctx, "Child", &bridge).await,
                None
            );
            bridge.shutdown().await.unwrap();
        }
    });
}

#[test]
fn native_import_lookup_retains_the_request_snapshot_across_same_length_edits() {
    crate::runtime::block_on(async {
        let Some(runtime) = crate::test_support::tsgo() else {
            return;
        };
        let workspace = Workspace::new(false);
        let source = Workspace::source("Alpha");
        let changed = Workspace::source("Bravo");
        assert_eq!(source.len(), changed.len());
        let state = ServerState::new();
        workspace.open(&state, &source, 1);
        let bridge = workspace.bridge(runtime).await;
        let old =
            IdeContext::new(&state, &workspace.uri, source.rfind("<Child").unwrap() + 2).unwrap();
        assert_eq!(
            resolve_native_component_file(&old, "Child", &bridge).await,
            Some(workspace.target("Alpha"))
        );
        workspace.open(&state, &changed, 2);
        let captured = resolve_native_component_file(&old, "Child", &bridge).await;
        assert!(
            captured.is_none() || captured == Some(workspace.target("Alpha")),
            "{captured:?}"
        );
        let current =
            IdeContext::new(&state, &workspace.uri, changed.rfind("<Child").unwrap() + 2).unwrap();
        assert_eq!(
            resolve_native_component_file(&current, "Child", &bridge).await,
            Some(workspace.target("Bravo"))
        );
        bridge.shutdown().await.unwrap();
    });
}

#[test]
fn native_component_fallback_authenticates_the_original_value_binding_and_usage() {
    crate::runtime::block_on(async {
        let Some(runtime) = crate::test_support::tsgo() else {
            return;
        };
        let workspace = Workspace::new(false);
        let state = ServerState::new();
        let bridge = workspace.bridge(runtime).await;
        let sources = [
            (
                "import { default as Child } from '@scope/ui/Level11.vue';",
                "<Child :depth=\"1\" />",
                true,
            ),
            (
                "import Child from '@scope/ui/Level11.vue'; const choices = [Child];",
                "<section v-for=\"Child in choices\"><Child :depth=\"1\" /></section>",
                false,
            ),
            (
                "// import Child\nimport Actual from '@scope/ui/Level11.vue';",
                "<Child :depth=\"1\" />",
                false,
            ),
            (
                "import type Child from '@scope/ui/Level11.vue';",
                "<Child :depth=\"1\" />",
                false,
            ),
            (
                "import Child from '@scope/ui/Level11.vue';",
                "<Host v-slot=\"{ Child }\"><Child :depth=\"1\" /></Host>",
                false,
            ),
            (
                "import Child from '@scope/ui/Level11.vue';",
                "<Child v-slot=\"{ Child }\" :depth=\"1\"><span /></Child>",
                true,
            ),
        ];
        for (index, (script, template, expected)) in sources.into_iter().enumerate() {
            let source = vize_shared_lib::cstr!(
                "<script setup lang=\"ts\">\n{script}\n</script>\n<template>{template}</template>"
            );
            workspace.open(&state, &source, index as i32 + 1);
            let ctx = IdeContext::new(&state, &workspace.uri, source.rfind("<Child").unwrap() + 2)
                .unwrap();
            assert_eq!(
                resolve_native_component_file(&ctx, "Child", &bridge).await,
                expected.then(|| workspace.target("Level11")),
                "{script}\n{template}",
            );
        }
        bridge.shutdown().await.unwrap();
    });
}

#[test]
fn native_module_augmentation_keeps_every_selected_contract_owner() {
    crate::runtime::block_on(async {
        let Some(runtime) = crate::test_support::tsgo() else {
            return;
        };
        let workspace = Workspace::new(false);
        let augmentation = workspace.directory.path().join("src/augmentation.ts");
        std::fs::write(
            &augmentation,
            "import '@scope/ui/Level11.vue';\ndeclare module '@scope/ui/Level11.vue' { interface Marker { m: 1 } }\n",
        ).unwrap();
        let source = Workspace::source("Level11")
            .replace("import Child", "import './augmentation';\nimport Child");
        let state = ServerState::new();
        workspace.open(&state, &source, 1);
        let bridge = workspace.bridge(runtime).await;
        let ctx =
            IdeContext::new(&state, &workspace.uri, source.rfind("<Child").unwrap() + 2).unwrap();
        let definition = crate::ide::definition::module_specifier::definition_at_offset_with_corsa(
            &ctx,
            &bridge,
            source.find("@scope/ui/Level11.vue").unwrap() + 1,
        )
        .await
        .unwrap();
        assert_eq!(
            serde_json::to_value(definition).unwrap(),
            json!([
                {"uri": Url::from_file_path(workspace.target("Level11")).unwrap(),
                 "range":{"start":{"line":0,"character":0},"end":{"line":0,"character":0}}},
                {"uri": Url::from_file_path(augmentation.canonicalize().unwrap()).unwrap(),
                 "range":{"start":{"line":0,"character":0},"end":{"line":0,"character":0}}},
            ])
        );
        assert_eq!(
            resolve_native_component_file(&ctx, "Child", &bridge).await,
            None
        );
        bridge.shutdown().await.unwrap();
    });
}

#[test]
fn attribute_string_markup_does_not_become_a_native_component_request() {
    crate::runtime::block_on(async {
        let Some(runtime) = crate::test_support::tsgo() else {
            return;
        };
        let workspace = Workspace::new(false);
        let state = ServerState::new();
        let bridge = workspace.bridge(runtime).await;
        for (index, (template, token)) in [
            ("<Child :depth=\"1\" :title=\"'<Child/>'\" />", "<Child"),
            (
                "<Child :depth=\"1\" :title=\"'<Child depth=ghost/>'\" />",
                "depth=ghost",
            ),
            ("<Child depth=\"1\" title=\"<Child/>\" />", "<Child"),
            ("<Child :depth=\"1\"><!-- <Child/> --></Child>", "<Child"),
        ]
        .into_iter()
        .enumerate()
        {
            let source = Workspace::source("Level11").replace("<Child :depth=\"1\" />", template);
            workspace.open(&state, &source, index as i32 + 1);
            let ctx =
                IdeContext::new(&state, &workspace.uri, source.rfind(token).unwrap() + 2).unwrap();
            assert_eq!(
                resolve_native_component_file(&ctx, "Child", &bridge).await,
                None
            );
            assert_eq!(
                serde_json::to_value(
                    DefinitionService::definition_with_corsa(&ctx, Some(Arc::clone(&bridge))).await
                )
                .unwrap(),
                json!(null),
                "{template}",
            );
            assert_eq!(
                serde_json::to_value(
                    HoverService::hover_with_corsa(&ctx, Some(Arc::clone(&bridge))).await
                )
                .unwrap(),
                json!(null),
                "{template}",
            );
        }
        bridge.shutdown().await.unwrap();
    });
}

#[test]
fn a_multiline_setup_import_still_selects_its_native_package_branch() {
    crate::runtime::block_on(async {
        let Some(runtime) = crate::test_support::tsgo() else {
            return;
        };
        let workspace = Workspace::new(false);
        let source = Workspace::source("Level11").replace(
            "import Child from '@scope/ui/Level11.vue';",
            "import Child from\n  '@scope/ui/Level11.vue';",
        );
        let state = ServerState::new();
        workspace.open(&state, &source, 1);
        let bridge = workspace.bridge(runtime.clone()).await;
        let tag =
            IdeContext::new(&state, &workspace.uri, source.rfind("<Child").unwrap() + 2).unwrap();
        assert_eq!(
            resolve_native_component_file(&tag, "Child", &bridge).await,
            Some(workspace.target("Level11"))
        );
        bridge.shutdown().await.unwrap();
    });
}

#[test]
fn native_lowercase_setup_tag_uses_the_import_without_shadowing_platform_tags() {
    crate::runtime::block_on(async {
        let Some(runtime) = crate::test_support::tsgo() else {
            return;
        };
        for (local, component) in [
            ("demo_ListView", true),
            ("demoListView", true),
            ("demo", true),
            ("button", false),
            ("div", false),
        ] {
            let workspace = Workspace::new(false);
            let source = Workspace::source("Level11").replace("Child", local);
            let state = ServerState::new();
            workspace.open(&state, &source, 1);
            let bridge = workspace.bridge(runtime.clone()).await;
            let offset = source.rfind(local).unwrap() + 1;
            let ctx = IdeContext::new(&state, &workspace.uri, offset).unwrap();
            let found =
                DefinitionService::definition_with_corsa(&ctx, Some(Arc::clone(&bridge))).await;
            let expected = if component {
                json!({"uri": Url::from_file_path(workspace.target("Level11")).unwrap(),
                   "range":{"start":{"line":0,"character":0},"end":{"line":0,"character":0}}})
            } else {
                // The standard library position varies with the checker. Compare
                // the complete answer with a non-colliding import on this host.
                let control = source.replacen(local, "UnusedChild", 1);
                workspace.open(&state, &control, 2);
                let offset = control.rfind(local).unwrap() + 1;
                let plain = IdeContext::new(&state, &workspace.uri, offset).unwrap();
                let answer =
                    DefinitionService::definition_with_corsa(&plain, Some(Arc::clone(&bridge)))
                        .await
                        .expect("platform definition");
                serde_json::to_value(answer).unwrap()
            };
            bridge.shutdown().await.unwrap();
            assert_eq!(serde_json::to_value(found).unwrap(), expected, "{local}");
        }
    });
}
