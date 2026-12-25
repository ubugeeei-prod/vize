use std::path::PathBuf;

use super::{merge_materialized_file_changes, vue_virtual_document_uris};
use corsa::api::{DocumentIdentifier, FileChangeSummary, FileChanges};
use vize_shared_lib::cstr;

#[test]
fn merges_materialized_file_change_summaries() {
    let mut summary = FileChangeSummary::default();
    merge_materialized_file_changes(
        &mut summary,
        Some(FileChanges::Summary(FileChangeSummary {
            changed: vec![DocumentIdentifier::from("/workspace/a.ts")],
            created: vec![DocumentIdentifier::from("/workspace/b.ts")],
            deleted: Vec::new(),
        })),
    );
    merge_materialized_file_changes(
        &mut summary,
        Some(FileChanges::Summary(FileChangeSummary {
            changed: vec![DocumentIdentifier::from("/workspace/c.ts")],
            created: Vec::new(),
            deleted: vec![DocumentIdentifier::from("/workspace/d.ts")],
        })),
    );

    assert_eq!(summary.changed.len(), 2);
    assert_eq!(summary.created.len(), 1);
    assert_eq!(summary.deleted.len(), 1);
}

#[cfg(unix)]
#[test]
fn deleted_vue_sources_expand_to_deduplicated_overlay_uris() {
    let source = PathBuf::from("/workspace/Panel #1.vue");
    assert_eq!(
        vue_virtual_document_uris(&[
            source.clone(),
            source,
            PathBuf::from("/workspace/ordinary.ts"),
        ]),
        vec![
            cstr!("file:///workspace/Panel%20%231.vue.js"),
            cstr!("file:///workspace/Panel%20%231.vue.jsx"),
            cstr!("file:///workspace/Panel%20%231.vue.ts"),
            cstr!("file:///workspace/Panel%20%231.vue.tsx"),
        ]
    );
}

#[test]
fn deleted_vue_source_does_not_close_authored_js_twin() {
    let directory = tempfile::tempdir().unwrap();
    let source = directory.path().join("Panel.vue");
    let authored = directory.path().join("Panel.vue.js");
    std::fs::write(&authored, "export const real = true;").unwrap();
    let uris = vue_virtual_document_uris(&[source]);
    let expected = ["Panel.vue.jsx", "Panel.vue.ts", "Panel.vue.tsx"]
        .map(|name| crate::file_uri::path_to_file_uri(&directory.path().join(name)));
    assert_eq!(uris, expected);
}
