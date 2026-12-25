//! Complete public checker vectors for the unchanged original #7874 project.
use crate::support::corsa_requirement;
use davinci_test_support::unknown_template_fixture as fixture;
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    process::Command,
};

const TEMPLATE_CONTEXT: [(u32, u32, u32, &str); 3] = [
    (
        2353,
        8,
        24,
        " (source: <Child label=\"ok\" :unknown-prop=\"1\" />; binding: 'unknown-prop')",
    ),
    (2339, 9, 6, " (source: <NotImported />)"),
    (
        2339,
        10,
        10,
        " (source: <div v-not-a-directive />; binding: v-not-a-directive)",
    ),
];

#[test]
fn original_unknown_template_options_have_complete_true_false_and_absent_vectors() {
    let Some(corsa) = corsa_requirement::required_or_skip::<PathBuf>(
        std::env::var_os("CORSA_PATH").map(PathBuf::from),
    ) else {
        return;
    };
    let messages = fixture::messages(&corsa).unwrap();
    let full: Vec<_> = messages
        .iter()
        .zip(TEMPLATE_CONTEXT)
        .map(|(message, (code, line, column, source))| {
            vize_shared_lib::cstr!("error:{line}:{column} [TS{code}] {message}{source}")
        })
        .collect();
    let strict_messages = fixture::strict_messages(&corsa).unwrap();
    let strict_full: Vec<_> = strict_messages
        .iter()
        .zip(TEMPLATE_CONTEXT)
        .map(|(message, (code, line, column, source))| {
            vize_shared_lib::cstr!("error:{line}:{column} [TS{code}] {message}{source}")
        })
        .collect();
    let executable = Path::new(env!("CARGO_BIN_EXE_vize"));
    for (name, config, indexes) in fixture::cases().unwrap() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        fixture::project(&root, &config).unwrap();
        let mut command = Command::new(executable);
        command.current_dir(&root).env("CORSA_PATH", &corsa).args([
            "check",
            "--no-config",
            "--format",
            "json",
        ]);
        for variable in [
            "VIZE_VUE_PACKAGE",
            "VIZE_VUE_NAMESPACE_PACKAGE",
            "VIZE_VUE_RUNTIME_DOM_PACKAGE",
            "VIZE_RUNTIME_NODE_MODULES",
        ] {
            command.env_remove(variable);
        }
        let output = command.output().unwrap();
        fixture::retain(&root, name, &corsa, &command, &output).unwrap();
        let selected = if name == "strict-component-attrs" {
            &strict_full
        } else {
            &full
        };
        let expected: Vec<_> = indexes
            .iter()
            .map(|index| selected.get(*index).ok_or("unknown diagnostic case index"))
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            output.status.code(),
            Some(i32::from(!expected.is_empty())),
            "{name}: {output:?}"
        );
        assert_eq!(
            output.stderr,
            vize_shared_lib::cstr!(
                "Building Corsa virtual project for 2 files under {}...\nRunning Corsa diagnostics for 2 files...\n",
                root.display()
            )
            .as_bytes(),
            "{name}: complete source-defined progress stderr"
        );
        let actual: Value = serde_json::from_slice(&output.stdout).unwrap();
        assert_eq!(
            actual,
            json!({"fileCount":2,"errorCount":expected.len(),"warningCount":0,
                "programs":[{"root":".","tsconfig":"tsconfig.json",
                    "compilerOptions":serde_json::from_str::<Value>(fixture::CONFIG).unwrap().get("compilerOptions"),
                    "files":["src/Child.vue","src/Parent.vue"]}],"files":[
                {"file":"src/Child.vue","diagnostics":[]},{"file":"src/Parent.vue","diagnostics":expected}
            ]}),
            "{name}: whole public JSON report"
        );
        assert_eq!(
            std::fs::read(root.join("src/Child.vue")).unwrap(),
            fixture::CHILD.as_bytes()
        );
        assert_eq!(
            std::fs::read(root.join("src/Parent.vue")).unwrap(),
            fixture::PARENT.as_bytes()
        );
        assert_eq!(std::fs::read(root.join("tsconfig.json")).unwrap(), config);
    }
}
