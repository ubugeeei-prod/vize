#![expect(clippy::unwrap_used, reason = "tests assert by panicking")]

use std::fs;

use tower_lsp::lsp_types::Url;

use super::{CompletionService, component_props_tests::resolve_tsgo_binary};
use crate::{ide::IdeContext, server::ServerState};

const ORIGIN_PARENT: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/completion-global-origins-14471/Parent.vue.txt"
));
const ORIGIN_CHILD: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/completion-global-origins-14471/Child.vue.txt"
));
const FOREIGN_GLOBAL: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/completion-global-origins-14471/foreign.d.ts.txt"
));
const FOREIGN_MODULE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/completion-global-origins-14471/foreign.ts.txt"
));

/// Verify the script member route against a generated Vue 3 component that
/// also contributes an authored value member.
#[test]
fn imported_component_member_completion_hides_generated_contract_fields() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        let source = r#"<script setup lang="ts">
import Child from './Child.vue'
const AuthoredChild = Object.assign(Child, { authoredMember: true as const })
AuthoredChild.
</script>
"#;
        let (raw_labels, labels) = component_member_completion_labels(
            corsa_path,
            r#"<script setup lang="ts">
defineProps<{ someMessage: string }>()
</script>
"#,
            source,
            "AuthoredChild.",
            MemberCompletionRoute::Script,
            false,
            &[],
        )
        .await;

        assert_eq!(
            raw_labels
                .iter()
                .filter(|label| label.as_str() == "__vizeComponentMarker")
                .count(),
            1,
            "the checker response must prove that this is a generated component: {raw_labels:?}"
        );
        assert_eq!(
            labels
                .iter()
                .filter(|label| label.as_str() == "authoredMember")
                .map(String::as_str)
                .collect::<Vec<_>>(),
            ["authoredMember"],
            "the authored component value member must survive: {labels:?}"
        );
        assert_eq!(
            generated_member_labels(&labels),
            Vec::<&str>::new(),
            "generated component contract members leaked: {labels:?}"
        );
    });
}

/// Verify that template member access passes through the same canonical
/// visibility filter as script member access.
#[test]
fn template_component_member_completion_hides_generated_contract_fields() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        let source = r#"<script setup lang="ts">
import Child from './Child.vue'
const AuthoredChild = Object.assign(Child, { authoredMember: true as const })
</script>
<template>{{ AuthoredChild. }}</template>
"#;
        let (raw_labels, labels) = component_member_completion_labels(
            corsa_path,
            r#"<script setup lang="ts">
defineProps<{ someMessage: string }>()
</script>
"#,
            source,
            "AuthoredChild.",
            MemberCompletionRoute::Template,
            false,
            &[],
        )
        .await;

        assert_eq!(
            raw_labels
                .iter()
                .filter(|label| label.as_str() == "__vizeComponentMarker")
                .count(),
            1,
            "the raw template response must contain the generated marker: {raw_labels:?}"
        );
        assert!(
            !labels.is_empty(),
            "the template route must return checker items: {labels:?}"
        );
        assert_eq!(
            labels
                .iter()
                .filter(|label| label.as_str() == "authoredMember")
                .map(String::as_str)
                .collect::<Vec<_>>(),
            ["authoredMember"],
            "the authored template component member must survive: {labels:?}"
        );
        assert_eq!(
            generated_member_labels(&labels),
            Vec::<&str>::new(),
            "generated component contract members leaked in a template: {labels:?}"
        );
    });
}

/// Verify that a Vue 2 emit-only contract is filtered even though it carries
/// no Vue 3 component marker and declares no slots.
#[test]
fn legacy_component_member_completion_hides_unmarked_generated_contract_fields() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        let source = r#"<script setup lang="ts">
import Child from './Child.vue'
Child.
</script>
"#;
        let (raw_labels, labels) = component_member_completion_labels(
            corsa_path,
            r#"<script setup lang="ts">
defineEmits<{ save: [id: number] }>()
</script>
"#,
            source,
            "Child.",
            MemberCompletionRoute::Script,
            true,
            &[],
        )
        .await;

        assert_eq!(
            raw_labels
                .iter()
                .filter(|label| label.as_str() == "__vizeComponentMarker")
                .count(),
            0,
            "the legacy control must remain unmarked: {raw_labels:?}"
        );
        assert_eq!(
            raw_labels
                .iter()
                .filter(|label| { label.strip_suffix('?').unwrap_or(label) == "__vizeEmitProps" })
                .count(),
            1,
            "the legacy checker response must carry generated emit props: {raw_labels:?}"
        );
        assert_eq!(
            generated_member_labels(&labels),
            Vec::<&str>::new(),
            "generated legacy component contract members leaked: {labels:?}"
        );
    });
}

/// Ambient helpers belong to the generated preamble, while foreign globals
/// and the closest authored declarations keep their native completion identity.
#[test]
fn script_completion_hides_owned_globals_and_preserves_authored_shadowing() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        let foreign = [
            ("foreign.d.ts", FOREIGN_GLOBAL),
            ("foreign.ts", FOREIGN_MODULE),
        ];
        for (body, cursor, expected) in [
            ("const value = 1;\nval", "val", vec!["__vizeForeignGlobal"]),
            (
                "const __vizeDirective = 1;\n__vizeDirective",
                "__vizeDirective",
                vec!["__vizeDirective", "__vizeForeignGlobal"],
            ),
            (
                "import { __vizeDirective } from './foreign';\n__vizeDirective",
                "__vizeDirective",
                vec!["__vizeDirective", "__vizeForeignGlobal"],
            ),
            (
                "function nested() { const __vizeDirective = 1; }\nconst value = 1;\nval",
                "val",
                vec!["__vizeForeignGlobal"],
            ),
        ] {
            let source = ORIGIN_PARENT.replace("const value = 1;\nval", body);
            let (raw, labels) = component_member_completion_labels(
                corsa_path.clone(),
                ORIGIN_CHILD,
                &source,
                cursor,
                MemberCompletionRoute::Script,
                false,
                &foreign,
            )
            .await;
            assert!(
                raw.iter().any(|name| name == "__vizeForeignGlobal"),
                "the foreign global must be present in the real checker response: {raw:?}"
            );
            let mut actual = generated_member_labels(&labels);
            actual.sort_unstable();
            assert_eq!(actual, expected, "authored script: {source}");
        }
    });
}

/// The non-file fallback must use the same owned global catalog while mapped
/// local/imported shadows and unrelated ambient globals keep their identity.
#[test]
fn non_file_script_completion_preserves_authored_and_foreign_origins() {
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        let foreign = [
            ("foreign.d.ts", FOREIGN_GLOBAL),
            ("foreign.ts", FOREIGN_MODULE),
        ];
        for setup in [true, false] {
            for (body, cursor, expected) in [
                ("const value = 1;\nval", "val", vec!["__vizeForeignGlobal"]),
                (
                    "const __vizeDirective = 1;\n__vizeDirective",
                    "__vizeDirective",
                    vec!["__vizeDirective", "__vizeForeignGlobal"],
                ),
                (
                    "import { __vizeDirective } from './foreign';\n__vizeDirective",
                    "__vizeDirective",
                    vec!["__vizeDirective", "__vizeForeignGlobal"],
                ),
                (
                    "function nested() { const __vizeDirective = 1; __vizeDirective }",
                    "__vizeDirective",
                    vec!["__vizeDirective", "__vizeForeignGlobal"],
                ),
                (
                    "function nested() { const __vizeDirective = 1; }\nconst value = 1;\nval",
                    "val",
                    vec!["__vizeForeignGlobal"],
                ),
            ] {
                let mut source = ORIGIN_PARENT.replace("const value = 1;\nval", body);
                if !setup {
                    source = source.replace("<script setup", "<script");
                }
                let (raw, labels) = component_member_completion_labels(
                    corsa_path.clone(),
                    ORIGIN_CHILD,
                    &source,
                    cursor,
                    MemberCompletionRoute::NonFileScript,
                    false,
                    &foreign,
                )
                .await;
                assert!(
                    raw.iter()
                        .any(|name| name == "__vizeComponentGlobalHtmlAttrs"),
                    "owned global absent from checker: {raw:?}"
                );
                assert!(
                    raw.iter().any(|name| name == "__vizeForeignGlobal"),
                    "foreign global absent from checker: {raw:?}"
                );
                let mut actual = generated_member_labels(&labels);
                actual.sort_unstable();
                assert_eq!(actual, expected, "non-file authored script: {source}");
            }
        }
    });
}

/// Check the pinned unshadowed and authored-shadow inputs with the actual
/// checker on both canonical and standalone script routes.
#[test]
fn functional_slot_helper_visibility_keeps_authored_origins() {
    macro_rules! fixture {
        ($name:literal) => {
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/lsp/completion-global-augmentations-14499/",
                $name
            ))
        };
    }
    crate::runtime::block_on(async {
        let Some(corsa_path) = resolve_tsgo_binary() else {
            return;
        };
        let foreign = [
            ("foreign.d.ts", fixture!("foreign.d.ts.txt")),
            ("foreign.ts", fixture!("foreign.ts.txt")),
        ];
        for (source, cursor, expected) in [
            (
                fixture!("Parent.vue.txt"),
                "val",
                vec!["__vizeForeignGlobal"],
            ),
            (
                fixture!("LocalShadow.vue.txt"),
                "__vizeFunctionalSlots",
                vec!["__vizeForeignGlobal", "__vizeFunctionalSlots"],
            ),
            (
                fixture!("ImportShadow.vue.txt"),
                "__vizeFunctionalSlots",
                vec!["__vizeForeignGlobal", "__vizeFunctionalSlots"],
            ),
        ] {
            for setup in [true, false] {
                let source = if setup {
                    source.to_string()
                } else {
                    source.replace("<script setup", "<script")
                };
                for route in [
                    MemberCompletionRoute::Script,
                    MemberCompletionRoute::NonFileScript,
                ] {
                    let (raw, labels) = component_member_completion_labels(
                        corsa_path.clone(),
                        fixture!("Child.vue.txt"),
                        &source,
                        cursor,
                        route,
                        false,
                        &foreign,
                    )
                    .await;
                    assert!(raw.iter().any(|name| name == "__vizeFunctionalSlots"));
                    assert!(raw.iter().any(|name| name == "__vizeForeignGlobal"));
                    let mut actual = generated_member_labels(&labels);
                    actual.sort_unstable();
                    assert_eq!(actual, expected, "authored script: {source}");
                }
            }
        }
    });
}

#[derive(Clone, Copy)]
enum MemberCompletionRoute {
    Script,
    Template,
    NonFileScript,
}

/// Run one checker-backed component member request and return the raw checker
/// labels beside the labels produced by the selected Maestro route.
async fn component_member_completion_labels(
    corsa_path: std::path::PathBuf,
    child_source: &str,
    parent_source: &str,
    cursor_needle: &str,
    route: MemberCompletionRoute,
    legacy_vue2: bool,
    extra_sources: &[(&str, &str)],
) -> (Vec<String>, Vec<String>) {
    let dir = crate::test_support::tempdir().unwrap();
    let src = dir.path().join("src");
    fs::create_dir_all(&src).unwrap();
    fs::write(
        dir.path().join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "noEmit": true
  },
  "include": ["src/**/*"]
}"#,
    )
    .unwrap();
    fs::write(
        src.join("vue.d.ts"),
        r#"declare module "vue" {
  export type DefineComponent<P = any, _B = any, _D = any> = { new(): { $props: P } };
  export interface Ref<T = unknown> { value: T }
  export interface ShallowRef<T = unknown> extends Ref<T> {}
}
"#,
    )
    .unwrap();
    fs::write(src.join("Child.vue"), child_source).unwrap();
    for (name, content) in extra_sources {
        fs::write(src.join(name), content).unwrap();
    }
    // The non-canonical route opens a standalone checker document. Give that
    // document explicit ambient inputs instead of assuming canonical project
    // preparation has already loaded the generated and foreign globals.
    let ambient_parent;
    let ambient_globals = vize_l0::cstr!(
        "/// <reference path=\"./foreign.d.ts\" />\n{}",
        vize_canon::virtual_ts::SHARED_PREAMBLE_DTS
    );
    let parent_source = if matches!(route, MemberCompletionRoute::NonFileScript) {
        fs::write(
            src.join("visibility-globals.d.ts"),
            ambient_globals.as_bytes(),
        )
        .unwrap();
        let script = parent_source.find("<script").unwrap();
        let body = script + parent_source[script..].find('>').unwrap() + 1;
        ambient_parent = vize_l0::cstr!(
            "{}\n/// <reference path=\"./visibility-globals.d.ts\" />\n{}",
            &parent_source[..body],
            &parent_source[body..],
        );
        ambient_parent.as_str()
    } else {
        parent_source
    };
    let parent_path = src.join("Parent.vue");
    fs::write(&parent_path, parent_source).unwrap();

    let file_uri = Url::from_file_path(&parent_path).unwrap();
    let uri = if matches!(route, MemberCompletionRoute::NonFileScript) {
        Url::parse(&vize_l0::cstr!("untitled://workspace{}", file_uri.path())).unwrap()
    } else {
        file_uri
    };
    let state = ServerState::new();
    state.set_workspace_root(dir.path().to_path_buf());
    state.set_legacy_vue2_for_test(legacy_vue2);
    assert_eq!(
        state.legacy_vue2_enabled(),
        legacy_vue2,
        "the checker-backed control must use its requested Vue dialect"
    );
    state
        .documents
        .open(uri.clone(), parent_source.to_string(), 1, "vue".to_string());
    state.update_virtual_docs(&uri, parent_source);

    let bridge = std::sync::Arc::new(vize_canon::CorsaBridge::with_config(
        vize_canon::CorsaBridgeConfig {
            corsa_path: Some(corsa_path),
            working_dir: Some(dir.path().to_path_buf()),
            timeout_ms: 30_000,
            ..Default::default()
        },
    ));
    bridge.spawn().await.unwrap();
    if matches!(route, MemberCompletionRoute::NonFileScript) {
        let mut ambient = extra_sources
            .iter()
            .map(|(name, content)| (src.join(name).to_string_lossy().into_owned(), *content))
            .collect::<Vec<_>>();
        ambient.push((
            src.join("visibility-globals.d.ts")
                .to_string_lossy()
                .into_owned(),
            ambient_globals.as_str(),
        ));
        let inputs = ambient
            .iter()
            .map(|(name, content)| (name.as_str(), *content))
            .collect::<Vec<_>>();
        bridge.open_virtual_documents_batch(&inputs).await.unwrap();
    }

    let offset = parent_source.rfind(cursor_needle).unwrap() + cursor_needle.len();
    let ctx = IdeContext::new(&state, &uri, offset).unwrap();
    let (request_uri, line, character) = if matches!(route, MemberCompletionRoute::NonFileScript) {
        assert!(
            crate::ide::corsa_support::open_canonical_virtual_document(&ctx, &bridge)
                .await
                .is_none(),
            "the control must exercise the non-canonical checker fallback"
        );
        let setup = matches!(
            ctx.block_type,
            Some(crate::virtual_code::BlockType::ScriptSetup)
        );
        let docs = ctx.virtual_docs.as_ref().unwrap();
        let doc = if setup {
            &docs.script_setup
        } else {
            &docs.script
        }
        .as_ref()
        .unwrap();
        let offset =
            crate::ide::hover::HoverService::sfc_to_virtual_ts_script_offset(&ctx, offset).unwrap();
        let (line, character) = crate::ide::offset_to_position(&doc.content, offset);
        let request_path = crate::ide::corsa_support::script_request_path(&uri, setup);
        let request_uri = bridge
            .open_or_update_virtual_document(&request_path, &doc.content)
            .await
            .unwrap();
        (request_uri, line, character)
    } else {
        let document = crate::ide::corsa_support::open_canonical_virtual_document(&ctx, &bridge)
            .await
            .unwrap();
        let (line, character) =
            crate::ide::corsa_support::canonical_source_offset_to_position(&document, ctx.offset)
                .unwrap();
        (document.request_uri, line, character)
    };
    let raw_labels =
        CompletionService::request_resolvable(&ctx, &bridge, &request_uri, line, character)
            .await
            .into_iter()
            .map(|item| item.label)
            .collect::<Vec<_>>();
    let labels = match route {
        MemberCompletionRoute::Script => CompletionService::request_canonical(&ctx, &bridge)
            .await
            .unwrap(),
        MemberCompletionRoute::Template => {
            super::service_corsa_template::complete(&ctx, &bridge).await
        }
        MemberCompletionRoute::NonFileScript => {
            match CompletionService::complete_with_corsa(&ctx, Some(bridge.clone()))
                .await
                .unwrap()
            {
                tower_lsp::lsp_types::CompletionResponse::Array(items) => items,
                tower_lsp::lsp_types::CompletionResponse::List(list) => list.items,
            }
        }
    }
    .into_iter()
    .map(|item| item.label)
    .collect::<Vec<_>>();
    let _ = bridge.shutdown().await;

    (raw_labels, labels)
}

/// Select generated private labels outside assertion macros so Davinci's
/// assertions remain exact full-vector comparisons.
fn generated_member_labels(labels: &[String]) -> Vec<&str> {
    labels
        .iter()
        .map(String::as_str)
        .filter(|label| label.starts_with("__vize"))
        .collect()
}
