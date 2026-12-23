//! Every lowered `.jsx` module the mirror keeps has its helpers declared.

use std::{fs, path::Path};

use super::super::{VUE_MODULE_STUBS_FILE, VirtualProject, jsx_codegen};

const COMPONENT: &str = "export const Comp = () => <div>{1}</div>;\n";

fn project(root: &Path, source: &str) -> VirtualProject {
    let mut project = VirtualProject::new(root).unwrap();
    project.set_tsconfig_path(Some(root.join("tsconfig.json")));
    project.set_jsx_typecheck(true);
    project.register_path(&root.join(source)).unwrap();
    project
}

fn root() -> tempfile::TempDir {
    let root = tempfile::tempdir().unwrap();
    fs::write(
        root.path().join("tsconfig.json"),
        r#"{"compilerOptions":{"allowJs":true,"checkJs":true}}"#,
    )
    .unwrap();
    root
}

fn assert_declares_helpers(project: &VirtualProject) {
    let expected = [
        "// Vue SFC modules resolve through materialized .vue.ts files.\n",
        jsx_codegen::javascript_helpers_declaration().as_str(),
    ]
    .concat();
    assert_eq!(
        fs::read_to_string(project.virtual_root().join(VUE_MODULE_STUBS_FILE)).unwrap(),
        expected
    );
}

#[test]
fn an_editor_union_keeps_the_helpers_of_another_host() {
    let root = root();
    fs::write(root.path().join("Comp.jsx"), COMPONENT).unwrap();
    fs::write(root.path().join("View.tsx"), COMPONENT).unwrap();
    let jsx = project(root.path(), "Comp.jsx");
    jsx.materialize().unwrap();
    assert_declares_helpers(&jsx);

    let tsx = project(root.path(), "View.tsx");
    assert_eq!(tsx.virtual_root(), jsx.virtual_root());
    tsx.materialize_editor_union(
        &Default::default(),
        &jsx.expected_materialized_files(),
        &Default::default(),
        &[],
        false,
    )
    .unwrap();
    assert_declares_helpers(&tsx);
}

#[cfg(unix)]
#[test]
fn a_jsx_symlink_to_a_js_file_declares_its_helpers() {
    let root = root();
    fs::write(root.path().join("Comp.js"), COMPONENT).unwrap();
    std::os::unix::fs::symlink("Comp.js", root.path().join("Comp.jsx")).unwrap();
    let project = project(root.path(), "Comp.jsx");
    project.materialize().unwrap();
    assert!(project.virtual_root().join("Comp.js.jsx.js").is_file());
    assert_declares_helpers(&project);
}
