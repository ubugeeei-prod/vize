//! Root priority survives logical registrations without widening program membership.

use std::{fs, path::Path};

use serde_json::{Value, json};

use super::VirtualProject;

fn config(project: &VirtualProject) -> Value {
    project
        .generate_tsconfig_value(None, false, None, false, false, false)
        .unwrap()
}

fn expect_priority(project: &mut VirtualProject, first: &Path, second: &Path) {
    let mut expected = config(project);
    let roots = expected["include"].as_array_mut().unwrap();
    roots.retain(|root| root != "z.d.ts" && root != "a.d.ts");
    roots.splice(0..0, [json!("z.d.ts"), json!("a.d.ts")]);
    project.set_program_root_order([
        first.with_file_name("unregistered.d.ts"),
        first.to_path_buf(),
        second.to_path_buf(),
        first.to_path_buf(),
    ]);
    assert_eq!(config(project), expected);
}

#[test]
fn configured_priority_keeps_first_occurrence_and_cannot_add_unregistered_roots() {
    let directory = tempfile::tempdir().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(directory.path());
    let first = root.join("z.d.ts");
    let second = root.join("a.d.ts");
    for path in [&first, &second, &root.join("unregistered.d.ts")] {
        fs::write(path, "export {};\n").unwrap();
    }
    let mut project = VirtualProject::new(&root).unwrap();
    project.register_path(&second).unwrap();
    project.register_path(&first).unwrap();
    expect_priority(&mut project, &first, &second);
}

#[cfg(unix)]
#[test]
fn symlink_root_priority_accepts_logical_and_canonical_registration() {
    let directory = tempfile::tempdir().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(directory.path());
    let target = root.join("z.d.ts");
    let alias = root.join("alias.d.ts");
    let second = root.join("a.d.ts");
    fs::write(&target, "export {};\n").unwrap();
    fs::write(&second, "export {};\n").unwrap();
    std::os::unix::fs::symlink(&target, &alias).unwrap();
    for registration in [&alias, &target] {
        let mut project = VirtualProject::new(&root).unwrap();
        project.register_path(&second).unwrap();
        project.register_path(registration).unwrap();
        expect_priority(&mut project, &alias, &second);
    }
}
