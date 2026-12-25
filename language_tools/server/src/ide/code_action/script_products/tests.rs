use super::*;
use crate::server::ServerState;
use tower_lsp::lsp_types::{Position, Url};
use vize_ir_l1::{
    container::{Vue, vue::DescriptorOptions},
    markup::SurfaceParseOptions,
};
use vize_ir_l2::query::vue::{VueDemand, VueL2IrProducer};
use vize_shared_lib::{
    Allocator,
    config::{VueDialect, VueVersion},
};

mod corpus;
#[cfg(feature = "micro-profiling")]
mod profile;

fn produce<'a>(arena: &'a Allocator, source: &'a str) -> Option<VueL2Ir<'a>> {
    let original = Vue.observe_descriptor(
        arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    original
        .admitted()
        .ok()?
        .with_script_programs(arena, |programs| {
            VueL2IrProducer::from_script_programs(
                arena,
                programs,
                VueDemand {
                    setup: true,
                    ordinary: None,
                },
            )
            .ok()?
            .finish()
            .ok()
        })
}

fn compare(ctx: &IdeContext, owner: &VueL2Ir<'_>) {
    let (line, character) = crate::ide::offset_to_position(&ctx.content, ctx.offset);
    let at = Position::new(line, character);
    let range = Range::new(at, at);
    let old = CodeActionService::code_actions(ctx, range);
    let new = CodeActionService::code_actions_with_setup_products(ctx, range, owner).unwrap();
    assert_eq!(
        serde_json::to_value(&new).unwrap(),
        serde_json::to_value(&old).unwrap()
    );
}

#[test]
fn original_setup_products_keep_complete_action_packets() {
    let state = ServerState::new();
    let uri = Url::parse("file:///setup-actions/Counter.vue").unwrap();
    for source in [
        "<script setup>import {ref} from 'vue'; const base = ref({color:'red'}); const style = {...base.value}; base;</script><template><p :style='style'/></template>",
        "<!--雪🌱-->\r\n<script setup lang='ts'>import callback from './callback'; import {ref as make, computed, shallowRef, toRef, reactive, customRef, useTemplateRef} from 'vue'; const base = make(0); const double = computed(callback); const shallow = shallowRef(1); const object = reactive({n:1}); const view = toRef(object, 'n'); const custom = customRef(callback); const element = useTemplateRef('el'); [base, double, shallow, view, object, custom, element];</script>",
    ] {
        let ctx = IdeContext::testing(&state, &uri, 0, source.into());
        let arena = Allocator::default();
        let owner = produce(&arena, &ctx.content).unwrap();
        let products = SetupActionProducts::new(&ctx, &owner).unwrap();
        assert_eq!(products.is_reactive_ref("base"), Some(true));
        assert_eq!(products.is_reactive_ref("object"), Some(false));
        if products.declares("custom") == Some(true) {
            // Croquis encodes customRef as Ref and useTemplateRef as ShallowRef.
            assert_eq!(products.is_reactive_ref("custom"), Some(true));
            assert_eq!(products.is_reactive_ref("element"), Some(true));
        }
        let mut offsets: Vec<_> = owner
            .l2ir()
            .bindings()
            .filter_map(|b| b.declaration().map(|d| d.span.start as usize))
            .collect();
        offsets.extend(
            owner
                .l2ir()
                .references()
                .iter()
                .map(|r| r.span.start as usize),
        );
        offsets.extend(source.match_indices(".value").map(|(dot, _)| dot + 2));
        for offset in offsets {
            let at = IdeContext::with_content(&state, &uri, offset, ctx.content.clone());
            compare(&at, &owner);
        }
    }
}

#[test]
fn identical_foreign_sources_and_unqualified_declarations_refuse() {
    let state = ServerState::new();
    let uri = Url::parse("file:///setup-actions/Refusal.vue").unwrap();
    let source =
        "<script setup>import {ref} from 'vue'; const base=ref(0); const read=base;</script>";
    let ctx = IdeContext::testing(&state, &uri, 0, source.into());
    let arena = Allocator::default();
    let foreign = source.to_owned();
    let owner = produce(&arena, &foreign).unwrap();
    assert!(matches!(
        SetupActionProducts::new(&ctx, &owner),
        Err(SetupActionRefusal::SourceMismatch)
    ));
    for source in [
        "<script setup>import {ref} from 'vue'; let base=ref(0);</script>",
        "<script setup>const base=1; function inner(){const base=2; return base}</script>",
        "<script>const ordinary=1;</script><script setup>const base=1;</script>",
        "<script setup>import {defineProps} from 'vue'; const props=defineProps(['title']);</script>",
        "<script setup>import {ref} from './other'; const base=ref(0); base;</script>",
        "<script setup>import {ref} from 'vue'; const make=ref; const base=make(0); base;</script>",
    ] {
        let ctx = IdeContext::testing(&state, &uri, 0, source.into());
        let arena = Allocator::default();
        let owner = produce(&arena, &ctx.content).unwrap();
        assert!(SetupActionProducts::new(&ctx, &owner).is_err(), "{source}");
        // The ordinary action entry remains usable for every refused shape.
        let _ = CodeActionService::code_actions(&ctx, Range::default());
    }
}

#[test]
fn unsupported_callback_and_type_argument_programs_do_not_supply_action_facts() {
    let state = ServerState::new();
    let uri = Url::parse("file:///setup-actions/Incomplete.vue").unwrap();
    for source in [
        "<script setup>import {ref} from 'vue'; const base=ref<number>(0);</script>",
        "<script setup>import {computed} from 'vue'; const base=computed(() => 1);</script>",
    ] {
        let ctx = IdeContext::testing(&state, &uri, 0, source.into());
        let arena = Allocator::default();
        if let Some(owner) = produce(&arena, &ctx.content) {
            assert!(!owner.l2ir().is_complete());
            assert!(SetupActionProducts::new(&ctx, &owner).is_err(), "{source}");
        }
    }
}

#[test]
fn real_original_call_fixture_supplies_script_actions_without_template_admission() {
    let state = ServerState::new();
    let uri = Url::parse("file:///setup-actions/App.vue").unwrap();
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../cli/vize/tests/fixtures/lint-execution/App.vue"
    ));
    let offset = source.find("base.value").unwrap() + "base.va".len();
    let ctx = IdeContext::testing(&state, &uri, offset, source.into());
    let arena = Allocator::default();
    let owner = produce(&arena, &ctx.content).unwrap();
    assert_eq!(
        SetupActionProducts::new(&ctx, &owner)
            .unwrap()
            .is_reactive_ref("base"),
        Some(true)
    );
    compare(&ctx, &owner);
    let native_arena = Allocator::default();
    let native = vize_ir_l1_to_l2::native_file::lower_sfc_native(
        &native_arena,
        &ctx.content,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    assert!(
        native.admitted().is_none(),
        "script actions must not widen native File admission"
    );
    let (line, character) = crate::ide::offset_to_position(&ctx.content, offset);
    let at = Position::new(line, character);
    let range = Range::new(at, at);
    let actual = CodeActionService::code_actions_with_native_setup(&ctx, range, &native).unwrap();
    assert_eq!(
        serde_json::to_value(actual).unwrap(),
        serde_json::to_value(CodeActionService::code_actions(&ctx, range)).unwrap()
    );
}

#[test]
fn cursor_facts_outlive_query_storage_and_refuse_unrequested_names() {
    let state = ServerState::new();
    let uri = Url::parse("untitled:CursorFacts.vue").unwrap();
    let source = "<script setup>import {ref} from 'vue'; const base=ref(0); base.value;</script>";
    let offset = source.find("base.value").unwrap() + "base.va".len();
    let ctx = IdeContext::testing(&state, &uri, offset, source.into());
    let selected = {
        let arena = Allocator::default();
        let owner = produce(&arena, &ctx.content).unwrap();
        SetupActionProducts::new(&ctx, &owner)
            .unwrap()
            .cursor(super::super::ref_value::requested_ref_names(&ctx))
    };
    let products = SetupActionProducts::from_cursor(selected);
    assert_eq!(products.is_reactive_ref("base"), Some(true));
    assert_eq!(products.is_reactive_ref("value"), Some(false));
    assert_eq!(products.declares("value"), Some(false));
    assert_eq!(products.declares("base"), None);
    assert_eq!(products.is_reactive_ref("unrequested"), None);
    let (line, character) = crate::ide::offset_to_position(&ctx.content, offset);
    let at = Position::new(line, character);
    let range = Range::new(at, at);
    let actual = CodeActionService::collect_actions(
        &ctx,
        range,
        &[],
        #[cfg(feature = "native")]
        None,
        Some(&products),
    );
    assert_eq!(
        serde_json::to_value(actual).unwrap(),
        serde_json::to_value(CodeActionService::code_actions(&ctx, range)).unwrap()
    );
}

#[test]
fn no_cursor_query_keeps_the_ordinary_entry_available() {
    let state = ServerState::new();
    let uri = Url::parse("untitled:NoQuery.vue").unwrap();
    let source = "<script setup>import {ref} from 'vue'; const count=ref(0);</script>";
    let ctx = IdeContext::testing(&state, &uri, 0, source.into());
    let arena = Allocator::default();
    let owner = produce(&arena, &ctx.content).unwrap();
    assert_eq!(
        CodeActionService::code_actions_with_setup_products(&ctx, Range::default(), &owner)
            .unwrap_err(),
        SetupActionRefusal::NoQuery
    );
    let original = vize_ir_l1_to_l2::native_file::lower_sfc_native(
        &arena,
        &ctx.content,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    assert_eq!(
        CodeActionService::code_actions_with_native_setup(&ctx, Range::default(), &original)
            .unwrap_err(),
        SetupActionRefusal::NoQuery
    );
    let _ = CodeActionService::code_actions(&ctx, Range::default());
}

#[test]
fn native_declared_name_query_keeps_the_complete_real_auto_import_packet() {
    let directory = tempfile::tempdir().unwrap();
    std::fs::write(
        directory.path().join("BaseDialog.vue"),
        "<template><dialog/></template>",
    )
    .unwrap();
    let source = "<script setup lang='ts'>\nconst open=true\n</script>\n<template><BaseDialog v-if='open'/></template>";
    let path = directory.path().join("Page.vue");
    std::fs::write(&path, source).unwrap();
    let uri = Url::from_file_path(&path).unwrap();
    let state = ServerState::new();
    let offset = source.find("BaseDialog v-if").unwrap() + 4;
    let ctx = IdeContext::testing(&state, &uri, offset, source.into());
    let (line, character) = crate::ide::offset_to_position(&ctx.content, offset);
    let at = Position::new(line, character);
    let range = Range::new(at, at);
    let old = CodeActionService::code_actions(&ctx, range);
    let insert = Range::new(Position::new(1, 0), Position::new(1, 0));
    let expected = vec![CodeActionOrCommand::CodeAction(
        tower_lsp::lsp_types::CodeAction {
            title: "Auto-import `BaseDialog` from `./BaseDialog.vue`".into(),
            kind: Some(tower_lsp::lsp_types::CodeActionKind::QUICKFIX),
            edit: Some(tower_lsp::lsp_types::WorkspaceEdit {
                changes: Some(std::collections::HashMap::from([(
                    uri.clone(),
                    vec![tower_lsp::lsp_types::TextEdit {
                        range: insert,
                        new_text: "import BaseDialog from './BaseDialog.vue'\n".into(),
                    }],
                )])),
                ..Default::default()
            }),
            is_preferred: Some(true),
            ..Default::default()
        },
    )];
    assert_eq!(
        serde_json::to_value(&old).unwrap(),
        serde_json::to_value(&expected).unwrap()
    );
    let arena = Allocator::default();
    let original = vize_ir_l1_to_l2::native_file::lower_sfc_native(
        &arena,
        &ctx.content,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    let actual = CodeActionService::code_actions_with_native_setup(&ctx, range, &original).unwrap();
    assert_eq!(
        serde_json::to_value(actual).unwrap(),
        serde_json::to_value(old).unwrap()
    );
}
