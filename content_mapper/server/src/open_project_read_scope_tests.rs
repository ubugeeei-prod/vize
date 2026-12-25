//! `openProject` shares file reads among its readers within one request only.

use std::path::Path;

use serde_json::{Value, json};
use vize_shared_lib::path::canonicalize_non_verbatim;

use super::project::{OpenProjectParams, resolve_open_project};

fn write(root: &Path, relative: &str, content: impl AsRef<[u8]>) {
    let path = root.join(relative);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, content).unwrap();
}

fn open(config: &Path) -> Value {
    let params = serde_json::from_value::<OpenProjectParams>(json!({
        "configFileName": config,
        "projectHandle": "p",
        "compilerOptions": { "strict": true },
    }))
    .unwrap();
    let (_, result) = resolve_open_project(&params, None, None).unwrap();
    serde_json::to_value(result).unwrap()
}

fn base(strict_templates: bool) -> Vec<u8> {
    serde_json::to_vec(&json!({ "vueCompilerOptions": { "strictTemplates": strict_templates } }))
        .unwrap()
}

#[test]
fn every_open_rereads_the_extended_tsconfig() {
    let directory = tempfile::tempdir().unwrap();
    let root = canonicalize_non_verbatim(directory.path());
    write(&root, "tsconfig.base.json", base(false));
    write(
        &root,
        "app/tsconfig.json",
        r#"{"extends":"../tsconfig.base.json","include":["src"]}"#,
    );
    write(&root, "app/src/App.vue", "<template><div /></template>\n");
    let config = root.join("app/tsconfig.json");

    let loose = open(&config);
    write(&root, "tsconfig.base.json", base(true));
    let strict = open(&config);
    // Each open sees the chain as it is now, on the same thread.
    assert_ne!(strict["configIdentity"], loose["configIdentity"]);
    let fresh = std::thread::scope(|scope| scope.spawn(|| open(&config)).join().unwrap());
    assert_eq!(strict, fresh);
    write(&root, "tsconfig.base.json", base(false));
    assert_eq!(open(&config), loose);
}

#[test]
fn a_package_installed_between_opens_is_seen() {
    let directory = tempfile::tempdir().unwrap();
    let root = canonicalize_non_verbatim(directory.path());
    write(&root, "tsconfig.json", r#"{"include":["src"]}"#);
    let config = root.join("tsconfig.json");

    let missing = open(&config);
    write(
        &root,
        "node_modules/vize/package.json",
        r#"{"name":"vize","version":"0.0.0"}"#,
    );
    let installed = open(&config);
    assert_ne!(installed, missing);
    let fresh = std::thread::scope(|scope| scope.spawn(|| open(&config)).join().unwrap());
    assert_eq!(installed, fresh);
    std::fs::remove_dir_all(root.join("node_modules")).unwrap();
    assert_eq!(open(&config), missing);
}
