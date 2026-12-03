//! Genuine linked owners are available without enabling the full SFC File worker.
use super::{NativeNavigationProject, SourceQueryProject};
use crate::{runtime::block_on, server::ServerState};
use std::sync::{Arc, atomic::Ordering};
use tower_lsp::lsp_types::{LinkedEditingRanges, Position, Range, Url};

#[test]
fn linked_default_provider_reuses_original_owners_and_retires_at_real_host_boundary() {
    let uri = Url::parse("file:///App.vue").unwrap();
    let state = Arc::new(ServerState::new());
    state.documents.open(
        uri.clone(),
        "<template><p></p></template>".into(),
        1,
        "vue".into(),
    );
    let project = NativeNavigationProject::new(SourceQueryProject::new_server(Arc::clone(&state)));
    let expected = Some(LinkedEditingRanges {
        ranges: vec![
            Range::new(Position::new(0, 11), Position::new(0, 12)),
            Range::new(Position::new(0, 15), Position::new(0, 16)),
        ],
        word_pattern: None,
    });
    assert_eq!(
        block_on(project.linked_editing(&uri, Position::new(0, 11))),
        Ok(expected.clone())
    );
    let worker = Arc::clone(
        project
            .names_workers
            .lock()
            .get(&uri)
            .unwrap()
            .result
            .as_ref()
            .unwrap(),
    );
    let original = block_on(worker.names_inspect()).unwrap();
    assert_eq!(original.productions, 1);
    assert_ne!(original.descriptor, 0);
    assert_ne!(original.selected, 0);
    assert_ne!(original.component, 0);
    assert_eq!(
        block_on(project.linked_editing(&uri, Position::new(0, 16))),
        Ok(expected)
    );
    assert_eq!(block_on(worker.names_inspect()).unwrap(), original);
    assert!(project.workers.lock().is_empty());
    assert!(project.selected_workers.lock().is_empty());
    state.documents.close(&uri);
    project.notify_host_change(&uri);
    worker.wait_exit();
    assert!(project.names_workers.lock().is_empty());
    assert_eq!(project.live.load(Ordering::Acquire), 0);
}
