use std::fs;

use super::{VirtualProject, unique_case_dir};

#[test]
fn late_registered_declaration_import_uses_the_mirror() {
    let root = unique_case_dir("late-declaration-import");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(root.join("types")).unwrap();
    fs::create_dir_all(root.join("vendor/client")).unwrap();
    let env = root.join("env.d.ts");
    let builder = root.join("types/builder-env.d.ts");
    let vendor = root.join("vendor/client/index.d.ts");
    fs::write(
        &env,
        "/// <reference path=\"./types/builder-env.d.ts\" />\nexport {};\n",
    )
    .unwrap();
    fs::write(&builder, "import \"../vendor/client/index\";\n").unwrap();
    fs::write(
        &vendor,
        "declare module \"*?vize-reference-fixture\" { const source: string; export default source; }\n",
    )
    .unwrap();

    let mut project = VirtualProject::new(&root).unwrap();
    project.register_path(&env).unwrap();
    project.register_reachable_dependencies().unwrap();
    project.finalize_package_routes().unwrap();
    project.materialize().unwrap();

    let actual = fs::read_to_string(project.virtual_root().join("types/builder-env.d.ts")).unwrap();
    let expected = project.virtual_root().join("vendor/client/index");
    assert!(actual.contains(expected.to_str().unwrap()), "{actual}");
    assert!(
        project
            .virtual_root()
            .join("vendor/client/index.d.ts")
            .is_file()
    );
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn snapshot_path_references_use_registered_scripts_and_retain_unregistered_targets() {
    let root = unique_case_dir("snapshot-normal-script");
    fs::create_dir_all(&root).unwrap();
    let root = fs::canonicalize(root).unwrap();
    let parent = root.join("parent.d.ts");
    let script = root.join("model.ts");
    let unregistered = root.join("unregistered.ts");
    let script_source = "export const marker = 77;\n";
    fs::write(&script, script_source).unwrap();
    fs::write(&unregistered, "export const unregistered = true;\n").unwrap();
    let source = vize_carton::cstr!(
        "/// <reference path=\"{}\" />\n/// <reference path=\"{}\" />\nexport {{}};\n",
        script.display(),
        unregistered.display()
    );
    fs::write(&parent, source.as_str()).unwrap();
    let mut project = VirtualProject::new(&root).unwrap();
    project.register_path(&script).unwrap();
    project
        .register_declaration_file(&parent, source.as_str())
        .unwrap();
    project.rewrite_snapshot_references(&[(parent.clone(), source.clone())]);
    let mirrored = project
        .find_by_original(&script)
        .unwrap()
        .virtual_path
        .clone();
    let expected = vize_carton::cstr!(
        "/// <reference path=\"{}\" />\n/// <reference path=\"{}\" />\nexport {{}};\n",
        mirrored.display(),
        unregistered.display()
    );
    assert_eq!(project.find_by_original(&parent).unwrap().content, expected);
    assert_eq!(fs::read_to_string(&script).unwrap(), script_source);
    assert_eq!(fs::read_to_string(&parent).unwrap(), source.as_str());
    fs::remove_dir_all(root).unwrap();
}
