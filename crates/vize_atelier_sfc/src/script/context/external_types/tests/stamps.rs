//! A type module whose stamp was settled when it was read is reused without
//! opening it again, and every kind of change to it is read again.

use std::path::Path;
use std::time::Duration;

use super::super::summary_cache::{load, load_settled};
use super::super::work::take;
use super::temp_project_dir;

/// The settle margin these tests treat as passed: a file written before the
/// read counts as settled, as one written two seconds earlier would.
const PASSED: Duration = Duration::ZERO;

/// How many files `run` read from disk, and what it returned.
fn loaded(run: impl FnOnce() -> bool) -> (usize, bool) {
    take();
    let found = run();
    (take().source_reads, found)
}

fn declares(path: &Path, name: &str, margin: Duration) -> bool {
    load_settled(path, margin).is_some_and(|summary| {
        summary
            .interfaces
            .iter()
            .any(|(declared, _)| declared.as_str() == name)
    })
}

/// Let the file system clock move past the last write, so the next write
/// gets a later time even where timestamps are coarse.
fn next_tick() {
    std::thread::sleep(Duration::from_millis(30));
}

#[test]
fn a_settled_module_is_reused_without_a_read() {
    let project = temp_project_dir("stamp-settled");
    std::fs::create_dir_all(&project).unwrap();
    let module = project.join("types.ts");
    std::fs::write(&module, "export interface Alpha { a: string }\n").unwrap();

    assert_eq!(loaded(|| declares(&module, "Alpha", PASSED)), (1, true));
    let (reads, found) = loaded(|| declares(&module, "Alpha", PASSED));
    assert!(found);
    // A platform without change times reads every time.
    if super::super::super::file_stamp::FileStamp::probe(&module).is_some() {
        assert_eq!(reads, 0, "an unchanged settled module is not read again");
    }
    let _ = std::fs::remove_dir_all(project);
}

#[test]
fn a_same_length_edit_inside_the_settle_window_is_read_again() {
    let project = temp_project_dir("stamp-window");
    std::fs::create_dir_all(&project).unwrap();
    let module = project.join("types.ts");
    std::fs::write(&module, "export interface Alpha { a: string }\n").unwrap();

    // Written just now: with the real margin nothing is settled, so no stamp is kept.
    assert!(load(&module).is_some());
    std::fs::write(&module, "export interface Bravo { a: string }\n").unwrap();
    let (reads, found) = loaded(|| declares(&module, "Bravo", Duration::from_secs(2)));
    assert_eq!((reads, found), (1, true));
    let _ = std::fs::remove_dir_all(project);
}

#[test]
fn a_same_length_edit_after_the_settle_window_is_read_again() {
    let project = temp_project_dir("stamp-after-window");
    std::fs::create_dir_all(&project).unwrap();
    let module = project.join("types.ts");
    std::fs::write(&module, "export interface Alpha { a: string }\n").unwrap();
    assert!(declares(&module, "Alpha", PASSED));
    assert!(declares(&module, "Alpha", PASSED));

    next_tick();
    std::fs::write(&module, "export interface Bravo { a: string }\n").unwrap();
    assert_eq!(loaded(|| declares(&module, "Bravo", PASSED)), (1, true));
    let _ = std::fs::remove_dir_all(project);
}

#[test]
fn a_module_replaced_by_a_rename_is_read_again() {
    let project = temp_project_dir("stamp-rename");
    std::fs::create_dir_all(&project).unwrap();
    let module = project.join("types.ts");
    std::fs::write(&module, "export interface Alpha { a: string }\n").unwrap();
    assert!(declares(&module, "Alpha", PASSED));
    assert!(declares(&module, "Alpha", PASSED));

    // An atomic save: a new file with the same length takes the path.
    next_tick();
    let replacement = project.join("types.ts.tmp");
    std::fs::write(&replacement, "export interface Bravo { a: string }\n").unwrap();
    std::fs::rename(&replacement, &module).unwrap();
    assert_eq!(loaded(|| declares(&module, "Bravo", PASSED)), (1, true));
    let _ = std::fs::remove_dir_all(project);
}

#[test]
fn a_generated_module_rewritten_without_a_watcher_event_is_read_again() {
    // Nuxt rewrites `.nuxt/*.d.ts` in a directory its watcher ignores, so no
    // host event announces it. The stamp alone has to catch the rewrite.
    let project = temp_project_dir("stamp-generated");
    let generated = project.join(".nuxt");
    std::fs::create_dir_all(&generated).unwrap();
    let module = generated.join("imports.d.ts");
    std::fs::write(&module, "export interface Alpha { a: string }\n").unwrap();
    assert!(declares(&module, "Alpha", PASSED));
    assert!(declares(&module, "Alpha", PASSED));

    next_tick();
    std::fs::write(&module, "export interface Bravo { a: string }\n").unwrap();
    assert_eq!(loaded(|| declares(&module, "Bravo", PASSED)), (1, true));
    // The new text is settled in turn and reused.
    let (_, found) = loaded(|| declares(&module, "Bravo", PASSED));
    assert!(found);
    let _ = std::fs::remove_dir_all(project);
}
