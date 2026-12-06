//! Real filesystem probes when long names make a small entry set costly.
use super::{LARGE_DIRECTORY_BYTES, PROBES_BEFORE_LARGE_LISTING, Probe, TypeSourceSnapshot};
use std::fs;

#[test]
fn costly_directories_keep_probing_and_eventually_index() {
    // Include a directory whose name storage is between 128 and 256 KiB on
    // the Linux benchmark filesystem, as well as the larger original case.
    for entries in [1024, 2000] {
        assert_directory_probes(entries);
    }
}

fn assert_directory_probes(entries: usize) {
    let temporary = tempfile::tempdir().unwrap();
    let root = temporary.path().canonicalize().unwrap();
    // Fewer than MAX_INDEXED_ENTRIES, but costly on directory filesystems
    // that account for names. Filesystems reporting a small size still use
    // the ordinary fifth-probe listing and must give the same answers.
    for index in 0..entries {
        fs::write(root.join(format!("{index:04}{}", "x".repeat(124))), "").unwrap();
    }
    fs::write(root.join("file.ts"), "").unwrap();
    fs::create_dir(root.join("directory.ts")).unwrap();
    std::os::unix::fs::symlink(root.join("file.ts"), root.join("link.ts")).unwrap();
    let expensive = fs::metadata(&root).unwrap().len() >= LARGE_DIRECTORY_BYTES;
    for (index, sources) in [
        TypeSourceSnapshot::default(),
        TypeSourceSnapshot::for_request(),
    ]
    .into_iter()
    .enumerate()
    {
        let probe = |name: &str| sources.probe_in(&root, name.as_ref());
        for _ in 0..5 {
            assert_eq!(probe("file.ts"), Probe::Found(root.join("file.ts")));
        }
        if expensive {
            assert!(!sources.directories.lock().unwrap()[root.as_path()].listed());
        }
        assert_eq!(probe("directory.ts"), Probe::Unknown);
        assert_eq!(probe("link.ts"), Probe::Unknown);
        assert_eq!(probe("missing.ts"), Probe::Absent(root.join("missing.ts")));
        let later = format!("later-{index}.ts");
        fs::write(root.join(&later), "").unwrap();
        assert_eq!(probe(&later), Probe::Found(root.join(&later)));
        for _ in 0..PROBES_BEFORE_LARGE_LISTING {
            assert_eq!(probe("file.ts"), Probe::Found(root.join("file.ts")));
        }
        // Even a stale large size must eventually permit an index.
        assert!(
            sources.directories.lock().unwrap()[root.as_path()]
                .files
                .get()
                .unwrap()
                .is_some()
        );
        assert_eq!(probe("link.ts"), Probe::Unknown);
        let after = format!("after-listing-{index}.ts");
        fs::write(root.join(&after), "").unwrap();
        assert_eq!(probe(&after), Probe::Found(root.join(&after)));
    }
}
