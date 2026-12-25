use std::sync::{Arc, Barrier};

use super::{ClosureIdentity, SharedDependencyPaths, with_batch_dependency_names};
use crate::script::context::batch_epoch::NO_EPOCH;
use crate::script::context::external_types::{modules::ModuleGraph, walk::RequestedExports};

fn cycle() -> (tempfile::TempDir, ModuleGraph, Arc<super::TypeClosure>) {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("a.ts"),
        "export * from './b'; export interface A { a: string }",
    )
    .unwrap();
    std::fs::write(
        dir.path().join("b.ts"),
        "export * from './a'; export interface B { b: number }",
    )
    .unwrap();
    let graph = ModuleGraph::new(NO_EPOCH);
    let id = graph
        .resolve(&dir.path().join("component.vue"), "./a", None)
        .unwrap();
    let closure = graph.closure(id, &RequestedExports::All, None).unwrap();
    (dir, graph, closure)
}

#[test]
fn simultaneous_callers_share_complete_names_and_keep_no_graph_alive() {
    let (_dir, graph, closure) = cycle();
    let expected: Vec<_> = closure
        .files
        .iter()
        .map(|id| graph.module(*id).unwrap().key.clone())
        .collect();
    assert_eq!(expected.len(), 2);
    let closure_lifetime = Arc::downgrade(&closure);
    let paths = with_batch_dependency_names(16, |names| {
        let start = Barrier::new(16);
        let paths = std::thread::scope(|scope| {
            let workers: Vec<_> = (0..16)
                .map(|_| {
                    let start = &start;
                    let graph = &graph;
                    let closure = &closure;
                    scope.spawn(move || {
                        start.wait();
                        names.module_names(graph, closure)
                    })
                })
                .collect();
            workers
                .into_iter()
                .map(|worker| worker.join().unwrap())
                .collect::<Vec<_>>()
        });
        for result in &paths {
            assert_eq!(result.as_ref(), &expected);
            assert!(Arc::ptr_eq(result, &paths[0]));
        }
        paths
    });
    drop(closure);
    drop(graph);
    assert!(closure_lifetime.upgrade().is_none());
    assert_eq!(paths[0].as_ref(), &expected);
}

#[test]
fn admission_and_dropped_or_panicking_producers_preserve_every_name() {
    let (_dir, graph, closure) = cycle();
    let expected = with_batch_dependency_names(0, |names| names.module_names(&graph, &closure));
    with_batch_dependency_names(1, |names| {
        let produced = names.module_names(&graph, &closure);
        assert_eq!(produced, expected);
        let lifetime = Arc::downgrade(&produced);
        drop(produced);
        assert!(
            lifetime.upgrade().is_none(),
            "the call context must not retain failed rows"
        );
        let entry = {
            let entries = names.entries.lock().unwrap();
            Arc::clone(
                entries
                    .get(&ClosureIdentity(Arc::downgrade(&closure)))
                    .unwrap(),
            )
        };
        let panic = std::thread::spawn(move || {
            let _producer = entry.lock().unwrap();
            panic!("producer failed before publishing names");
        });
        assert!(panic.join().is_err());
        let retried = names.module_names(&graph, &closure);
        assert_eq!(retried, expected);
        assert!(Arc::ptr_eq(&retried, &names.module_names(&graph, &closure)));
    });
}

#[test]
fn distinct_graphs_and_unretained_closures_cannot_alias_by_path_or_allocation() {
    let (_dir, graph, closure) = cycle();
    let (_other_dir, other_graph, other_closure) = cycle();
    with_batch_dependency_names(1, |names| {
        let first = names.module_names(&graph, &closure);
        let other = names.module_names(&other_graph, &other_closure);
        assert_ne!(first, other);
        assert_eq!(names.entries.lock().unwrap().len(), 1);
        let other_again = names.module_names(&other_graph, &other_closure);
        assert_eq!(other, other_again);
        assert!(
            !Arc::ptr_eq(&other, &other_again),
            "admission only controls sharing"
        );
    });
}

#[test]
fn shared_and_independent_inputs_form_the_original_sorted_distinct_union() {
    let chunk = Arc::new(vec!["/a.ts".into(), "/c.ts".into(), "/z.ts".into()]);
    let mut paths = SharedDependencyPaths::default();
    paths.push_chunk(Arc::clone(&chunk));
    paths.push_chunk(chunk);
    paths.push_chunk(Arc::new(vec!["/b.ts".into(), "/c.ts".into()]));
    paths.extend_owned(vec!["/z.ts".into(), "/config.json".into(), "/a.ts".into()]);
    assert_eq!(paths.chunks.len(), 2);
    let expected = ["/a.ts", "/b.ts", "/c.ts", "/config.json", "/z.ts"];
    assert_eq!(paths.iter().collect::<Vec<_>>(), expected);
    assert_eq!(
        paths
            .clone()
            .into_owned()
            .iter()
            .map(AsRef::as_ref)
            .collect::<Vec<&str>>(),
        expected
    );
    let mut combined = SharedDependencyPaths::default();
    combined.extend(paths);
    combined.extend_owned(vec!["/b.ts".into()]);
    assert_eq!(combined.iter().collect::<Vec<_>>(), expected);
}
