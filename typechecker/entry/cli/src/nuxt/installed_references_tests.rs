//! Installed references of a generated manifest load only when the program
//! does not hold that manifest.
#![expect(clippy::unwrap_used, reason = "fixture assertions panic")]

use std::fs;
use std::path::PathBuf;

use vize_shared_lib::FxHashSet;

use super::installed_references::installed_reference_stubs;

struct Project {
    _root: tempfile::TempDir,
    manifest: PathBuf,
    augments: PathBuf,
}

fn project() -> Project {
    let root = tempfile::tempdir().unwrap();
    let base = root.path().canonicalize().unwrap();
    let package = base.join("node_modules/server-kit/dist");
    fs::create_dir_all(&package).unwrap();
    fs::create_dir_all(base.join(".nuxt/types")).unwrap();
    let augments = package.join("augments.d.mts");
    fs::write(&augments, "export {}\n").unwrap();
    fs::write(base.join(".nuxt/types/app.d.ts"), "export {}\n").unwrap();
    let manifest = base.join(".nuxt/nuxt.d.ts");
    fs::write(
        &manifest,
        concat!(
            "/// <reference path=\"types/app.d.ts\" />\n",
            "/// <reference path=\"../node_modules/server-kit/dist/augments.d.mts\" />\n",
            "/// <reference path=\"../node_modules/server-kit/dist/missing.d.mts\" />\n",
            "/// <reference types=\"server-kit\" />\n",
            "export {}\n",
        ),
    )
    .unwrap();
    Project {
        _root: root,
        manifest,
        augments,
    }
}

#[test]
fn a_manifest_outside_the_program_contributes_its_installed_declarations() {
    let project = project();
    let graph = FxHashSet::from_iter([project.manifest.clone()]);
    let stubs = installed_reference_stubs(&[project.manifest.clone()], &graph, &[]);
    assert_eq!(
        stubs,
        [format!(
            "/// <reference path=\"{}\" />",
            project.augments.display()
        )]
    );
}

#[test]
fn a_program_that_holds_the_manifest_or_the_declaration_gets_no_stub() {
    let project = project();
    let graph = FxHashSet::from_iter([project.manifest.clone()]);
    let generated = [project.manifest.clone()];
    for files in [
        vec![project.manifest.clone()],
        vec![project.augments.clone()],
    ] {
        assert!(installed_reference_stubs(&generated, &graph, &files).is_empty());
    }
    let unowned = installed_reference_stubs(&generated, &FxHashSet::default(), &[]);
    assert!(unowned.is_empty());
}
