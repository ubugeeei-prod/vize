use super::{block_on, new_project, occurrence, uri};
use crate::source_project::{SnapshotRefusal, SourceSnapshotCache};
use vize_ir_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};
use vize_shared_lib::config::{VueDialect, VueVersion};

fn options(version: VueVersion) -> DescriptorOptions {
    DescriptorOptions {
        version,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}

#[test]
fn snapshot_original_owner_resolves_the_authored_binding_used_by_the_host() {
    let source =
        "<script setup lang=ts>/*😀*/ const café=1;</script>\r\n<template>{{café}}</template>";
    let (state, project) = new_project(source);
    let snapshot = SourceSnapshotCache::default()
        .capture(&state.documents, &uri())
        .unwrap();
    let target = source.rfind("café").unwrap() as u32;
    let declaration = source.find("café").unwrap() as u32;
    let answer = snapshot.with_sfc_observation(
        options(VueVersion::V3),
        #[cfg(feature = "experimental-lexical-arrow-queries")]
        false,
        |observed| {
            assert_eq!(observed.l1ir().source(), snapshot.source());
            assert_eq!(observed.l1ir().options(), options(VueVersion::V3));
            let native = observed.admitted().unwrap();
            let binding = native.binding_at_offset(target).unwrap().unwrap();
            let actual = binding.declaration().unwrap();
            (actual.name.clone(), actual.span)
        },
    );
    assert_eq!(answer.0, "café");
    assert_eq!(
        answer.1,
        vize_shared_lib::Span::new(declaration, declaration + 5)
    );
    let (reference, _) = occurrence(source, "café", 1);
    let (_, expected) = occurrence(source, "café", 0);
    assert_eq!(
        block_on(project.definition(&uri(), reference)),
        Ok(Some(expected))
    );
    // The detached compatibility API still cannot manufacture a File from
    // identity alone, even though the real scoped producer succeeded above.
    assert_eq!(
        snapshot.native_file(&state.documents),
        Err(SnapshotRefusal::NativeFileUnavailable)
    );
}

#[test]
fn source_profile_refusals_and_stale_host_publication_stay_separate() {
    let source = "<script setup>const value=1;</script><template>{{value}}</template>";
    let (state, project) = new_project(source);
    let (query, _) = project.source.begin_query(&uri()).unwrap();
    let ready = block_on(query.run(|snapshot| async move {
        snapshot.with_sfc_observation(
            options(VueVersion::V2),
            #[cfg(feature = "experimental-lexical-arrow-queries")]
            false,
            |observed| {
                assert_eq!(observed.l1ir().options(), options(VueVersion::V2));
                assert!(observed.admitted().is_none());
                assert!(!observed.issues().is_empty());
                observed.issues().to_vec()
            },
        )
    }))
    .unwrap();
    state.documents.close(&uri());
    state.documents.open(uri(), source.into(), 1, "vue".into());
    assert_eq!(
        ready.publish(|issues| issues),
        Err(SnapshotRefusal::Superseded)
    );
}
