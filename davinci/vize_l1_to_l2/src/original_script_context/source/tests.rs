use super::{OriginalJavaScriptSetup, OriginalJavaScriptSetupError as Error};
use crate::{
    native_file::lower_sfc_native,
    original_script_context::{AdmittedJavaScriptContext, NativeScriptContextError},
};
use vize_l0::{
    Allocator,
    config::{VueDialect, VueVersion},
};
use vize_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};

fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}

#[test]
fn original_ref_and_jsdoc_factory_sources_keep_the_file_refusal_without_reparsing() {
    let arena = Allocator::default();
    for (source, names, comments) in [
        (
            "<script setup>import {ref} from 'vue'; const rows=ref([]);</script><template>{{ rows }}</template>",
            ["ref", "rows"],
            0,
        ),
        (
            "<script setup>/** @returns {never[]} */ function factory(){return [];} const rows=factory();</script><template>{{ rows }}</template>",
            ["factory", "rows"],
            1,
        ),
    ] {
        let owner = lower_sfc_native(&arena, source, options());
        assert_eq!(
            AdmittedJavaScriptContext::from_observation(&owner).err(),
            Some(NativeScriptContextError::WholeSourceNotAdmitted)
        );
        let context = OriginalJavaScriptSetup::from_observation(&owner).unwrap();
        let actual = &owner.scripts()[0];
        assert!(context.belongs_to(&owner));
        assert!(core::ptr::eq(context.original(), actual.syntax().unwrap()));
        assert_eq!(context.source().block.span(), actual.block().span());
        assert!(core::ptr::eq(
            context.source().block.source(),
            actual.block().source()
        ));
        assert_eq!(context.original().comments().count(), comments);
        let mut expected = names.into_iter();
        context.visit_bindings(|binding| assert_eq!(Some(binding.name), expected.next()));
        assert_eq!(expected.next(), None);
        assert_eq!(
            AdmittedJavaScriptContext::from_observation(&owner).err(),
            Some(NativeScriptContextError::WholeSourceNotAdmitted)
        );
    }
}

#[test]
fn shared_input_bytes_remain_attached_to_their_actual_observation() {
    let source = "<script setup>const rows=[];</script><template>{{ rows }}</template>";
    let arena = Allocator::default();
    let first = lower_sfc_native(&arena, source, options());
    let second = lower_sfc_native(&arena, source, options());
    let context = OriginalJavaScriptSetup::from_observation(&first).unwrap();
    assert!(context.belongs_to(&first));
    assert!(!context.belongs_to(&second));
    assert!(!core::ptr::eq(
        context.original(),
        second.scripts()[0].syntax().unwrap()
    ));
}

#[test]
fn typed_missing_and_empty_setup_sources_are_explicit_refusals() {
    let arena = Allocator::default();
    for (source, error) in [
        (
            "<script setup lang='ts'>const rows:never[]=[];</script><template>{{ rows }}</template>",
            Error::NonJavaScript,
        ),
        (
            "<script>const value=1;</script><template>{{ 1 }}</template>",
            Error::MissingSetup,
        ),
        (
            "<script setup></script><template></template>",
            Error::EmptySetup,
        ),
        (
            "<script setup>const rows=[];</script><template/>",
            Error::DescriptorNotAdmitted,
        ),
    ] {
        let owner = lower_sfc_native(&arena, source, options());
        assert_eq!(
            OriginalJavaScriptSetup::from_observation(&owner).err(),
            Some(error)
        );
        assert_eq!(owner.l1ir().source(), source);
    }
}

#[test]
fn syntax_recovery_cannot_mint_a_source_context() {
    let source = "<script setup>const earlier=1; const later=;</script><template></template>";
    let arena = Allocator::default();
    let owner = lower_sfc_native(&arena, source, options());
    assert_eq!(
        OriginalJavaScriptSetup::from_observation(&owner).err(),
        Some(Error::Declaration(
            vize_l1::embed::authored_program::declarations::AdmittedDeclarationError::Hole(
                vize_l1::embed::syntax::EmbedHole::Syntax
            )
        ))
    );
    assert_eq!(owner.l1ir().source(), source);
}
