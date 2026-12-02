use super::{AdmittedJavaScriptContext, NativeScriptContextError as Error};
use crate::native_file::lower_sfc_native;
use vize_l0::{
    Allocator,
    config::{VueDialect, VueVersion},
};
use vize_l1::{
    container::vue::{DescriptorOptions, ScriptRole},
    markup::SurfaceParseOptions,
};

fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}

#[test]
fn setup_context_borrows_the_actual_nonzero_file_unit_and_original_jsdoc() {
    let source = "<!--🧪--><script>const outside=1;</script><script setup>/** @type {never[]} */ const rows=[];</script><template>{{ rows }}</template>";
    let arena = Allocator::default();
    let owner = lower_sfc_native(&arena, source, options());
    let context = AdmittedJavaScriptContext::from_observation(&owner).unwrap();
    let setup = owner
        .scripts()
        .iter()
        .find(|script| script.role() == ScriptRole::Setup)
        .unwrap();
    let file = owner.file().unwrap();
    let unit = file
        .l2ir()
        .units()
        .iter()
        .find(|unit| unit.id == file.setup().unwrap().unit())
        .unwrap();
    assert!(core::ptr::eq(context.observation(), &owner));
    assert!(core::ptr::eq(context.original(), setup.syntax().unwrap()));
    assert!(core::ptr::eq(context.unit_record(), unit));
    assert_eq!(context.container_index(), 1);
    assert_eq!(context.unit_record().id.index(), 1);
    assert_eq!(context.source().block.span(), setup.block().span());
    assert!(core::ptr::eq(context.source().block.root_source(), source));
    assert_eq!(context.original().comments().count(), 1);
    assert_eq!(context.original().diagnostics().count(), 0);
    let mut names = ["rows"].into_iter();
    context.visit_bindings(|binding| {
        assert_eq!(Some(binding.name), names.next());
        assert_eq!(binding.span.slice(source), binding.name);
    });
    assert_eq!(names.next(), None);
}

#[test]
fn shared_source_bytes_do_not_merge_distinct_original_observations() {
    let source = "<script setup>const rows=[];</script><template>{{ rows }}</template>";
    let arena = Allocator::default();
    let first = lower_sfc_native(&arena, source, options());
    let second = lower_sfc_native(&arena, source, options());
    let a = AdmittedJavaScriptContext::from_observation(&first).unwrap();
    let b = AdmittedJavaScriptContext::from_observation(&second).unwrap();
    assert!(!core::ptr::eq(a.observation(), b.observation()));
    assert!(!core::ptr::eq(a.original(), b.original()));
    assert!(!core::ptr::eq(a.unit_record(), b.unit_record()));
    assert!(core::ptr::eq(
        a.source().block.root_source(),
        b.source().block.root_source()
    ));
}

#[test]
fn typescript_setup_is_not_reclassified_as_javascript() {
    let source = "<script setup lang='ts'>const rows:string='value';</script><template>{{ rows }}</template>";
    let arena = Allocator::default();
    let owner = lower_sfc_native(&arena, source, options());
    assert!(owner.admitted().is_some());
    assert_eq!(
        AdmittedJavaScriptContext::from_observation(&owner).err(),
        Some(Error::NonJavaScript)
    );
    assert!(
        owner.scripts()[0]
            .syntax()
            .unwrap()
            .source_type()
            .is_typescript()
    );
}

#[test]
fn ordinary_only_file_does_not_invent_a_setup_context() {
    let source = "<script>const value=1;</script><template>{{ 1 }}</template>";
    let arena = Allocator::default();
    let owner = lower_sfc_native(&arena, source, options());
    assert!(owner.admitted().is_some());
    assert_eq!(
        AdmittedJavaScriptContext::from_observation(&owner).err(),
        Some(Error::MissingSetup)
    );
    assert_eq!(owner.scripts().len(), 1);
    assert_eq!(owner.scripts()[0].role(), ScriptRole::Ordinary);
}

#[test]
fn empty_or_invalid_whole_owners_keep_their_actual_refusals() {
    let arena = Allocator::default();
    for source in [
        "<script setup></script><template></template>",
        "<script setup>const value=;</script><template></template>",
    ] {
        let owner = lower_sfc_native(&arena, source, options());
        assert_eq!(
            AdmittedJavaScriptContext::from_observation(&owner).err(),
            Some(Error::WholeSourceNotAdmitted)
        );
        assert!(owner.admitted().is_none());
        assert_eq!(owner.l1ir().source(), source);
    }
}

#[test]
fn script_calls_keep_the_file_refusal_distinct_from_original_parser_admission() {
    use vize_l1::embed::authored_program::declarations::AdmittedScriptDeclarations;
    let arena = Allocator::default();
    for (source, names) in [
        (
            "<script setup>import {ref} from 'vue'; const rows=ref([]);</script><template>{{ rows }}</template>",
            ["ref", "rows"],
        ),
        (
            "<script setup>/** @returns {never[]} */ function factory(){return [];} const rows=factory();</script><template>{{ rows }}</template>",
            ["factory", "rows"],
        ),
    ] {
        let owner = lower_sfc_native(&arena, source, options());
        assert_eq!(
            AdmittedJavaScriptContext::from_observation(&owner).err(),
            Some(Error::WholeSourceNotAdmitted)
        );
        let selected = &owner.scripts()[0];
        let original = selected.syntax().unwrap();
        let syntax_only = AdmittedScriptDeclarations::new(original, selected.block()).unwrap();
        assert!(core::ptr::eq(syntax_only.original(), original));
        let mut expected = names.into_iter();
        syntax_only.visit(|binding| assert_eq!(Some(binding.name), expected.next()));
        assert_eq!(expected.next(), None);
        assert!(owner.admitted().is_none());
    }
}
