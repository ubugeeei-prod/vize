//! Real checker answers must survive both canonical template scope shapes.
#![expect(
    clippy::expect_used,
    clippy::panic,
    reason = "tests assert exact authored answers"
)]

use std::{fs, sync::Arc};

use tower_lsp::lsp_types::{GotoDefinitionResponse, Location, Range, Url};
use vize_canon::{CorsaBridge, CorsaBridgeConfig};

use crate::ide::{
    DeclarationService, IdeContext, ImplementationService, SignatureHelpService,
    TypeDefinitionService, offset_to_position,
};
use crate::server::ServerState;

const CHILD: &str = "<script setup lang=\"ts\">defineProps<{ label: string }>()</script><template><span>{{ label }}</span></template>";

fn location(uri: &Url, source: &str, start: usize, length: usize) -> Location {
    let (start_line, start_character) = offset_to_position(source, start);
    let (end_line, end_character) = offset_to_position(source, start + length);
    Location {
        uri: uri.clone(),
        range: Range::new(
            tower_lsp::lsp_types::Position::new(start_line, start_character),
            tower_lsp::lsp_types::Position::new(end_line, end_character),
        ),
    }
}

fn locations(response: Option<GotoDefinitionResponse>) -> Vec<Location> {
    match response {
        None => Vec::new(),
        Some(GotoDefinitionResponse::Scalar(location)) => vec![location],
        Some(GotoDefinitionResponse::Array(locations)) => locations,
        Some(GotoDefinitionResponse::Link(_)) => panic!("expected authored locations"),
    }
}

#[test]
fn captured_and_uncaptured_style_bind_queries_keep_exact_authored_answers() {
    crate::runtime::block_on(async {
        let Some(tsgo) = crate::test_support::tsgo() else {
            return;
        };
        for (name, binding, template, captured) in [
            ("plain", "", "<p>{{ width.px }}</p>", false),
            (
                "component-ref",
                "const child = useTemplateRef('child')",
                "<Child ref=\"child\" label=\"x\" />",
                true,
            ),
            ("inferred-slot", "", "<slot />", true),
        ] {
            let root = crate::test_support::tempdir().expect("physical test root");
            let src = root.path().join("src");
            fs::create_dir_all(&src).unwrap();
            fs::write(
                root.path().join("tsconfig.json"),
                r#"{"compilerOptions":{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","noEmit":true},"include":["src/**/*"]}"#,
            )
            .unwrap();
            let shape = "export interface Size { px: number }\n";
            fs::write(src.join("size.ts"), shape).unwrap();
            fs::write(src.join("Child.vue"), CHILD).unwrap();
            let source = vize_l0::cstr!(
                "<script setup lang=\"ts\">\nimport {{ useTemplateRef }} from 'vue'\nimport Child from './Child.vue'\nimport type {{ Size }} from './size'\nconst width: Size = {{ px: 10 }}\nfunction scale(value: Size, ratio: number): number {{ return value.px * ratio }}\n{binding}\n</script>\n<template>{template}</template>\n<style>\n.box {{ width: v-bind(width.px); height: v-bind('scale(width, 2)'); }}\n</style>\n"
            );
            fs::write(src.join("Box.vue"), source.as_str()).unwrap();
            let uri = Url::from_file_path(src.join("Box.vue")).unwrap();
            let state = ServerState::new();
            state.set_workspace_root(root.path().to_path_buf());
            state
                .documents
                .open(uri.clone(), source.to_string(), 1, "vue".to_owned());
            state.update_virtual_docs(&uri, &source);
            let bridge = Arc::new(CorsaBridge::with_config(CorsaBridgeConfig {
                corsa_path: Some(tsgo.clone()),
                working_dir: Some(root.path().to_path_buf()),
                timeout_ms: 30_000,
                ..Default::default()
            }));
            bridge.spawn().await.expect("real checker session");
            let offset = source.rfind("width.px").unwrap() + 2;
            let ctx = IdeContext::new(&state, &uri, offset).unwrap();
            let (projection, _, _) = super::StyleBindProjection::open(&ctx, &bridge)
                .await
                .unwrap_or_else(|| panic!("style projection for {name}"));
            assert_eq!(
                projection
                    .document
                    .virtual_result
                    .code
                    .contains("const __vize_template ="),
                captured,
                "{name} must exercise its intended template shape"
            );
            projection.close(&bridge).await;

            let expected = vec![location(
                &uri,
                &source,
                source.find("const width").unwrap() + "const ".len(),
                "width".len(),
            )];
            assert_eq!(
                locations(
                    DeclarationService::declaration_with_corsa(&ctx, Some(bridge.clone())).await
                ),
                expected,
                "declaration: {name}"
            );
            assert_eq!(
                locations(
                    ImplementationService::implementation_with_corsa(&ctx, Some(bridge.clone()))
                        .await
                ),
                expected,
                "implementation: {name}"
            );
            let shape_uri = Url::from_file_path(src.join("size.ts")).unwrap();
            assert_eq!(
                locations(
                    TypeDefinitionService::type_definition_with_corsa(&ctx, Some(bridge.clone()))
                        .await
                ),
                vec![location(&shape_uri, shape, "export interface ".len(), 4)],
                "type definition: {name}"
            );
            let call_offset = source.rfind("scale(width, ").unwrap() + "scale(width, ".len();
            let call = IdeContext::new(&state, &uri, call_offset).unwrap();
            let help = SignatureHelpService::signature_help_with_corsa(&call, Some(bridge.clone()))
                .await
                .unwrap_or_else(|| panic!("signature help: {name}"));
            assert_eq!(
                help.signatures
                    .iter()
                    .map(|signature| signature.label.as_str())
                    .collect::<Vec<_>>(),
                ["scale(value: Size, ratio: number): number"],
                "{name}"
            );
            assert_eq!(help.active_parameter, Some(1), "{name}");
            bridge.shutdown().await.expect("checker shutdown");
        }
    });
}
