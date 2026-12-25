//! A function `ref` on a component accepts Vue's `VNodeRef` parameter type and
//! keeps the precise instance.
#![expect(clippy::disallowed_types, reason = "compiler output uses std strings")]

use std::path::{Path, PathBuf};

use super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    workspace_root,
};

const FIXTURE: &str = "tests/_fixtures/differential/typechecker/component-function-ref-contract";
const CHILDREN: [&str; 5] = [
    "Emits.vue",
    "Plain.vue",
    "Generic.vue",
    "Options.vue",
    "components.ts",
];

fn install(project: &Path, names: &[&str]) {
    let fixture = workspace_root().join(FIXTURE);
    std::fs::create_dir_all(project.join("src")).unwrap();
    for name in names {
        let mut source = std::ffi::OsString::from(name);
        source.push(".txt");
        std::fs::copy(fixture.join(source), project.join("src").join(name)).unwrap();
    }
    let mut config: serde_json::Value =
        serde_json::from_slice(&std::fs::read(fixture.join("tsconfig.json.txt")).unwrap()).unwrap();
    config["compilerOptions"]["skipLibCheck"] = true.into();
    config["compilerOptions"]["noUnusedLocals"] = true.into();
    config["compilerOptions"]["types"] = serde_json::json!([]);
    config["contentMappers"] = serde_json::json!([{ "package": "vize", "extensions": [".vue"] }]);
    std::fs::write(
        project.join("tsconfig.json"),
        serde_json::to_vec_pretty(&config).unwrap(),
    )
    .unwrap();
}

#[test]
fn component_function_refs_accept_the_vnode_ref_contract() {
    let Some(native) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping component function ref contract: {TSGO_ENV} is not set");
        return;
    };
    assert!(native.is_file(), "{TSGO_ENV} must name an executable");
    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-function-ref-contract-")
        .tempdir_in(&cases_root)
        .unwrap();
    let project = project.path();
    install_mapper_manifest(project);
    install_vue_package(project);
    install(project, &CHILDREN);
    install(project, &["Contract.vue", "Precise.vue"]);
    let output = check_project(&native, project, "tsconfig.json");
    assert!(output.status.success(), "{}", output_text(&output));
    assert_eq!(output.stdout, b"", "{}", output_text(&output));
    assert_eq!(output.stderr, b"", "{}", output_text(&output));

    // Incompatible parameters and unknown members still report. The messages
    // spell whole instance types; the batch test pins them.
    install(project, &["Invalid.vue"]);
    let output = check_project(&native, project, "tsconfig.json");
    assert_eq!(output.status.code(), Some(2), "{}", output_text(&output));
    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut reported: Vec<_> = stdout
        .lines()
        .filter_map(|line| {
            let (position, message) = line.split_once(": error ")?;
            Some((position, message.split_once(':')?.0))
        })
        .collect();
    reported.sort_unstable();
    assert_eq!(
        reported,
        [
            ("src/Invalid.vue(12,11)", "TS2322"),
            ("src/Invalid.vue(13,11)", "TS2322"),
            ("src/Invalid.vue(14,11)", "TS2322"),
            ("src/Invalid.vue(15,11)", "TS2322"),
            ("src/Invalid.vue(16,34)", "TS2345"),
            ("src/Invalid.vue(17,30)", "TS2339"),
            ("src/Invalid.vue(18,36)", "TS2345"),
            ("src/Invalid.vue(19,42)", "TS2339"),
            ("src/Invalid.vue(20,23)", "TS2322"),
            ("src/Invalid.vue(21,42)", "TS2339"),
        ],
        "{}",
        output_text(&output)
    );
}
