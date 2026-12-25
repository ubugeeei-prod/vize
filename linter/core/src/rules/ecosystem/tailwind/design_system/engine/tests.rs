use super::{ask, failure_message, sort};
use crate::rules::ecosystem::tailwind::design_system::Reply;
use serde_json::json;
use std::path::{Path, PathBuf};

#[test]
fn notices_name_the_missing_install_and_tailwind_v3() {
    let entry = Path::new("/project/src/app.css");
    let missing = failure_message(&json!({ "ok": false, "reason": "missing" }), entry);
    assert_eq!(
        missing,
        "tailwindcss is not installed where /project/src/app.css can import it"
    );
    let v3 = failure_message(
        &json!({ "ok": false, "reason": "unsupported", "version": "3.4.17", "message": "x" }),
        entry,
    );
    assert_eq!(
        v3,
        "tailwindcss 3.4.17 is installed, and these rules read the Tailwind CSS v4 design system; upgrade to v4 to use them"
    );
}

/// A Tailwind v4 package from the workspace install, when this checkout has one.
fn store_package(name: &str) -> Option<PathBuf> {
    let store = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../node_modules/.pnpm");
    let prefix = vize_shared_lib::cstr!("{}@4.", name.replace('/', "+"));
    let mut entries = std::fs::read_dir(&store)
        .ok()?
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter(|entry| entry.starts_with(prefix.as_str()))
        .collect::<Vec<_>>();
    entries.sort();
    store
        .join(entries.pop()?)
        .join("node_modules")
        .join(name)
        .canonicalize()
        .ok()
}

fn installed_tailwind() -> Option<(PathBuf, PathBuf)> {
    which::which("node").ok()?;
    Some((
        store_package("tailwindcss")?,
        store_package("@tailwindcss/node")?,
    ))
}

/// The real worker against the Tailwind v4 fixture project: a theme value,
/// an `@utility` and an `@custom-variant` are known; a typo is not.
#[cfg(unix)]
#[test]
fn the_worker_reads_a_real_tailwind_v4_project() {
    let Some((tailwind, node)) = installed_tailwind() else {
        eprintln!("skipped: the workspace install has no Tailwind v4 packages");
        return;
    };
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../adapters/oxlint/src/test-support/tailwind-v4/src/app.css");
    let root = tempfile::tempdir().expect("project");
    let entry = root.path().join("src/app.css");
    std::fs::create_dir_all(root.path().join("src")).expect("src");
    std::fs::copy(fixture, &entry).expect("entry");
    std::fs::create_dir_all(root.path().join("node_modules/@tailwindcss")).expect("modules");
    std::os::unix::fs::symlink(tailwind, root.path().join("node_modules/tailwindcss"))
        .expect("tailwindcss");
    std::os::unix::fs::symlink(node, root.path().join("node_modules/@tailwindcss/node"))
        .expect("@tailwindcss/node");

    let classes = [
        "bg-brand",
        "p-gutter",
        "tab-4",
        "theme-midnight:p-2",
        "rounded-wer",
        "p-2",
        "p-4",
    ];
    let Reply::Ready((facts, _)) = ask(&entry, &classes, false) else {
        panic!("the fixture's design system loads");
    };
    for class in ["bg-brand", "p-gutter", "tab-4", "theme-midnight:p-2", "p-2"] {
        assert!(facts[class].known, "{class}");
    }
    assert!(!facts["rounded-wer"].known);
    assert_eq!(facts["p-2"].signature, facts["p-4"].signature);
    assert_ne!(
        facts["p-2"].signature,
        facts["theme-midnight:p-2"].signature
    );

    let Reply::Ready(sorted) = sort(&entry, &[vec!["text-sm", "p-4", "flex", "rounded-wer"]])
    else {
        panic!("the fixture's design system sorts");
    };
    assert_eq!(sorted, [vec!["rounded-wer", "flex", "p-4", "text-sm"]]);

    let Reply::Ready((facts, note)) = ask(&entry, &["p-[16px]", "flex-grow", "p-4"], true) else {
        panic!("the fixture's design system canonicalizes");
    };
    assert_eq!(note, None);
    assert_eq!(facts["p-[16px]"].canonical.as_deref(), Some("p-4"));
    assert_eq!(facts["flex-grow"].canonical.as_deref(), Some("grow"));
    assert_eq!(facts["p-4"].canonical.as_deref(), Some("p-4"));
}
