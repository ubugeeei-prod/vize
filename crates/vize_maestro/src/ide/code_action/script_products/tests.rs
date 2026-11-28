use super::*;
use crate::server::ServerState;
use tower_lsp::lsp_types::{Position, Url};
use vize_l0::{
    Allocator,
    config::{VueDialect, VueVersion},
};
use vize_l1::{
    container::{Vue, vue::DescriptorOptions},
    markup::SurfaceParseOptions,
};
use vize_l2::query::vue::{VueDemand, VueL2IrProducer};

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
        "<script setup>import {ref} from 'vue'; const base = ref({color:'red'}); const style = {...base.value}; const read = base;</script><template><p :style='style'/></template>",
        "<!--雪🌱-->\r\n<script setup lang='ts'>import {ref as make, computed, shallowRef, toRef, reactive, customRef} from 'vue'; const base = make(0); const double = computed(() => base.value*2); const shallow = shallowRef(1); const object = reactive({n:1}); const view = toRef(object, 'n'); const custom = customRef(() => ({get:()=>1,set:()=>{}})); const reads = [base, double, shallow, view, object, custom];</script>",
    ] {
        let ctx = IdeContext::testing(&state, &uri, 0, source.into());
        let arena = Allocator::default();
        let owner = produce(&arena, &ctx.content).unwrap();
        let products = SetupActionProducts::new(&ctx, &owner).unwrap();
        assert!(products.is_reactive_ref("base"));
        assert!(!products.is_reactive_ref("object") && !products.is_reactive_ref("custom"));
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
fn real_original_call_fixture_supplies_script_actions_without_template_admission() {
    let state = ServerState::new();
    let uri = Url::parse("file:///setup-actions/App.vue").unwrap();
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../vize/tests/fixtures/lint-execution/App.vue"
    ));
    let offset = source.find("base.value").unwrap() + "base.va".len();
    let ctx = IdeContext::testing(&state, &uri, offset, source.into());
    let arena = Allocator::default();
    let owner = produce(&arena, &ctx.content).unwrap();
    assert!(
        SetupActionProducts::new(&ctx, &owner)
            .unwrap()
            .is_reactive_ref("base")
    );
    compare(&ctx, &owner);
}
