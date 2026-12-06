use super::{Directory, list, regular};
use std::ffi::{CString, OsStr, OsString};
use std::fs;
use std::os::unix::ffi::{OsStrExt, OsStringExt};

#[test]
fn shared_names_match_the_regular_file_oracle_with_arbitrary_unix_bytes() {
    let temporary = tempfile::tempdir().unwrap();
    let root = temporary.path().canonicalize().unwrap();
    for name in [
        OsString::from("file.ts"),
        OsString::from(".hidden.ts"),
        OsString::from_vec(b"raw\xff.ts".to_vec()),
    ] {
        fs::write(root.join(name), "").unwrap();
    }
    fs::create_dir(root.join("directory.ts")).unwrap();
    std::os::unix::fs::symlink("file.ts", root.join("link.ts")).unwrap();
    std::os::unix::fs::symlink("absent.ts", root.join("dangling.ts")).unwrap();
    let expected: std::collections::BTreeSet<_> = fs::read_dir(&root)
        .unwrap()
        .map(Result::unwrap)
        .filter(|entry| entry.file_type().unwrap().is_file())
        .map(|entry| entry.file_name())
        .collect();
    let index = list(&root).unwrap();
    let actual: std::collections::BTreeSet<_> =
        index.iter().map(|name| name.name().to_owned()).collect();
    assert_eq!(actual, expected);
    std::thread::scope(|scope| {
        for _ in 0..8 {
            let index = &index;
            let expected = &expected;
            scope.spawn(move || {
                for _ in 0..100 {
                    for name in expected {
                        assert!(index.contains(name.as_os_str()));
                    }
                    assert!(!index.contains(OsStr::new("link.ts")));
                    assert!(!index.contains(OsStr::new("dangling.ts")));
                    assert!(!index.contains(OsStr::new("absent.ts")));
                }
            });
        }
    });
}

#[test]
fn unknown_entry_types_use_the_open_directory_without_following_links() {
    let temporary = tempfile::tempdir().unwrap();
    let root = temporary.path().canonicalize().unwrap();
    fs::write(root.join("file"), "").unwrap();
    fs::create_dir(root.join("directory")).unwrap();
    std::os::unix::fs::symlink("file", root.join("link")).unwrap();
    std::os::unix::fs::symlink("missing", root.join("dangling")).unwrap();
    let path = CString::new(root.as_os_str().as_bytes()).unwrap();
    // SAFETY: the path is a live C string; the non-null stream is guarded.
    let raw = unsafe { libc::opendir(path.as_ptr()) };
    assert!(!raw.is_null());
    let directory = Directory(raw);
    for (name, expected) in [
        ("file", Some(true)),
        ("directory", Some(false)),
        ("link", Some(false)),
        ("dangling", Some(false)),
        ("missing", None),
    ] {
        let name = CString::new(name).unwrap();
        assert_eq!(regular(&directory, &name, libc::DT_UNKNOWN), expected);
    }
}

#[test]
fn the_entry_cap_counts_non_files_and_excludes_only_dot_entries() {
    let temporary = tempfile::tempdir().unwrap();
    let root = temporary.path();
    for index in 0..super::super::MAX_INDEXED_ENTRIES {
        fs::write(root.join(format!("file-{index}.ts")), "").unwrap();
    }
    assert_eq!(list(root).unwrap().len(), super::super::MAX_INDEXED_ENTRIES);
    fs::create_dir(root.join("extra-directory")).unwrap();
    assert!(list(root).is_none());
}

#[test]
fn unreadable_spellings_preserve_the_direct_probe_fallback() {
    let temporary = tempfile::tempdir().unwrap();
    let file = temporary.path().join("file.ts");
    fs::write(&file, "").unwrap();
    assert!(list(&file).is_none());
    assert!(list(&file.join("missing")).is_none());
    assert!(list(std::path::Path::new(OsStr::from_bytes(b"/invalid\0name"))).is_none());
}
