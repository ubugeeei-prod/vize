//! Fresh source reads keep their ordered occurrence and edge-admission facts.

use super::read;
use crate::PackageResolutionMode::{Contextual, Import, Require};
use vize_carton::String;

#[test]
fn fresh_tsx_read_keeps_unicode_modes_and_one_unresolved_edge_per_tuple() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("source.tsx");
    let source = "import A from '日本語🍣'; export { A } from '日本語🍣'; require('日本語🍣'); const view = <Widget value={import('jsx-only')} />; import('jsx-only');";
    std::fs::write(&path, source).unwrap();
    let text = read(&path).unwrap();
    assert_eq!(text.len, source.len());
    assert_eq!(
        text.occurrences.as_ref(),
        &[
            (String::from("日本語🍣"), Contextual),
            (String::from("日本語🍣"), Require),
            (String::from("jsx-only"), Import),
        ]
    );
    assert_eq!(text.edges.len(), text.occurrences.len());
    assert!(
        text.edges
            .iter()
            .all(|edge| edge.path.get().is_none() && edge.package.get().is_none())
    );
}

#[test]
fn equal_length_restored_mtime_edits_and_read_errors_stay_fresh() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("source.ts");
    let old = "export * from 'old';\n";
    let new = "export * from 'new';\n";
    assert_eq!(old.len(), new.len());
    std::fs::write(&path, old).unwrap();
    let modified = std::fs::metadata(&path).unwrap().modified().unwrap();
    let first = read(&path).unwrap();
    std::fs::write(&path, new).unwrap();
    std::fs::File::options()
        .write(true)
        .open(&path)
        .unwrap()
        .set_modified(modified)
        .unwrap();
    assert_eq!(
        std::fs::metadata(&path).unwrap().modified().unwrap(),
        modified
    );
    let second = read(&path).unwrap();
    assert_eq!(
        first.occurrences.as_ref(),
        &[(String::from("old"), Contextual)]
    );
    assert_eq!(
        second.occurrences.as_ref(),
        &[(String::from("new"), Contextual)]
    );
    assert_eq!(first.len, second.len);
    std::fs::write(&path, [0xff, 0xfe]).unwrap();
    assert!(read(&path).is_none());
    std::fs::remove_file(path.clone()).unwrap();
    assert!(read(&path).is_none());
}
