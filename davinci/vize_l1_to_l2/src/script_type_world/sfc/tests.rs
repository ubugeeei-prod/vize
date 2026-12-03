use super::{OriginalSfcTypeModule, SfcTypeModuleError};
use crate::native_file::lower_sfc_native;
use alloc::{format, sync::Arc};
use vize_l0::{
    Allocator,
    config::{VueDialect, VueVersion},
};
use vize_l1::{
    container::vue::{DescriptorOptions, ScriptRole},
    markup::SurfaceParseOptions,
};
use vize_l2::analysis::type_world::TypeModule;

fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}
fn assert_rows(actual: &TypeModule, expected: &TypeModule) {
    assert_eq!(actual.declarations, expected.declarations);
    assert_eq!(
        actual.unsupported_declarations,
        expected.unsupported_declarations
    );
    assert_eq!(actual.unsupported_contracts, expected.unsupported_contracts);
    assert_eq!(actual.imports, expected.imports);
    assert_eq!(actual.exports, expected.exports);
    assert_eq!(actual.star_exports, expected.star_exports);
    assert_eq!(actual.direct_imports, expected.direct_imports);
    assert_eq!(actual.complete, expected.complete);
}

#[test]
fn selected_original_roles_feed_one_module_in_ordinary_then_setup_order() {
    let ordinary = "import type { X as Foreign } from './a'; export interface Shared { first: string } type Base = { base: string }";
    let setup = "import type { X as Foreign } from './b'; export interface Shared { second: number } export type Props = Base & { title: Foreign }";
    // Physical order differs deliberately from upstream's ordinary/setup role order.
    let source = format!(
        "<!--🧪-->\r\n<script setup lang='ts'>{setup}</script>\r\n<script lang='ts'>{ordinary}</script><template><div /></template>"
    );
    let arena = Allocator::new();
    let owner = lower_sfc_native(&arena, &source, options());
    let module = OriginalSfcTypeModule::observe(&owner).unwrap();
    assert!(core::ptr::eq(module.owner(), &owner));
    let [normal, setup_block] = module.blocks() else {
        panic!("two selected original blocks")
    };
    assert_eq!(
        [normal.role(), setup_block.role()],
        [ScriptRole::Ordinary, ScriptRole::Setup]
    );
    assert!(setup_block.block().span().end < normal.block().span().start);
    assert_eq!(normal.block().source(), ordinary);
    assert_eq!(setup_block.block().source(), setup);
    for block in module.blocks() {
        let actual = owner
            .scripts()
            .iter()
            .find(|script| script.container_index() == block.container_index())
            .unwrap();
        assert!(core::ptr::eq(block.original(), actual.syntax().unwrap()));
        assert_eq!(block.requested_profile(), block.original().source_type());
        assert_eq!(
            block.resolved_profile(),
            block.original().program().unwrap().source_type
        );
        assert!(core::ptr::eq(block.block().root_source(), source.as_str()));
        for declaration in block.declarations() {
            assert_eq!(
                block.text(declaration.span),
                Some(declaration.span.slice(&source))
            );
        }
    }
    let rows = module.compatibility_rows();
    assert!(rows.complete);
    assert_eq!(rows.imports["Foreign"].target.specifier, "./b");
    assert_eq!(
        rows.unsupported_contracts["Shared"],
        [
            "interface Shared { first: string }",
            "interface Shared { second: number }"
        ]
    );
    // This compatibility route still concatenates/reparses. It is an
    // orchestration contrast, not an independent oracle for moved helpers.
    let legacy = vize_atelier_sfc::script::ScriptCompileContext::new(setup)
        .resolve_type_world("/__vize_type_sfc_tests__/Component.vue", Some(ordinary));
    assert_rows(&rows, legacy.modules.get(&legacy.root_module).unwrap());
}

#[test]
fn original_type_module_does_not_admit_a_semantically_refused_call_body() {
    let source = "<script setup lang='ts'>interface Props { value: string } const state = ref([]);</script><template><div /></template>";
    let arena = Allocator::new();
    let owner = lower_sfc_native(&arena, source, options());
    assert!(owner.admitted().is_none());
    let module = OriginalSfcTypeModule::observe(&owner).unwrap();
    assert!(owner.admitted().is_none());
    assert!(owner.scripts()[0].unit().is_none());
    assert_eq!(module.blocks()[0].declarations()[0].name, "Props");
    assert_eq!(
        module.blocks()[0].text(module.blocks()[0].declarations()[0].body.span),
        Some("{ value: string }")
    );
}

#[test]
fn shared_compatibility_rows_cannot_replace_original_role_facts_after_cow() {
    let source = "<script setup lang='ts'>interface Props { value: string }</script>";
    let arena = Allocator::new();
    let owner = lower_sfc_native(&arena, source, options());
    let module = OriginalSfcTypeModule::observe(&owner).unwrap();
    let mut public = module.compatibility_rows();
    let retained = module.compatibility_rows();
    assert!(Arc::ptr_eq(&public, &retained));
    Arc::make_mut(&mut public).declarations.remove("Props");
    assert!(!public.declarations.contains_key("Props"));
    assert!(retained.declarations.contains_key("Props"));
    assert!(
        module
            .compatibility_rows()
            .declarations
            .contains_key("Props")
    );
    assert_eq!(module.blocks()[0].declarations()[0].name, "Props");
}

#[test]
fn external_selected_script_cannot_be_replaced_with_an_empty_type_module() {
    let source = "<script setup lang='ts' src='./external.ts'></script>";
    let arena = Allocator::new();
    let owner = lower_sfc_native(&arena, source, options());
    assert!(owner.l1ir().admitted().is_err());
    assert_eq!(
        OriginalSfcTypeModule::observe(&owner).err(),
        Some(SfcTypeModuleError::Descriptor)
    );
}
