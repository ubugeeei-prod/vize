//! Unused recursive global properties stay lazy; reads retain their diagnostics.

use super::{
    TSGO_ENV, assert_success, check_project, install_mapper_manifest, install_vue_package,
    output_text,
};
use std::path::{Path, PathBuf};
use std::process::Output;

macro_rules! reported {
    ($name:literal) => { include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/_fixtures/differential/typechecker/component-custom-properties-lazy-14325/", $name, ".txt")) };
}

const APP: &str = reported!("App.vue");
const GLOBALS: &str = reported!("globals.d.ts");
const MAIN: &str = reported!("main.ts");

fn hosts() -> Vec<PathBuf> {
    [TSGO_ENV, "VIZE_TEST_CONTENT_MAPPER_TSRS"]
        .into_iter()
        .filter_map(|key| std::env::var_os(key).map(PathBuf::from))
        .collect()
}

fn write(root: &Path, name: &str, text: &str) {
    std::fs::write(root.join(name), text).unwrap();
}

fn assert_clean(output: &Output) {
    assert_success(output);
    assert_eq!(output.stdout, b"", "{}", output_text(output));
    assert_eq!(output.stderr, b"", "{}", output_text(output));
}

fn error_packet(host: &Path, root: &Path, line: usize, column: usize) -> Output {
    let output = check_project(host, root, "tsconfig.json");
    let text = output_text(&output);
    assert_eq!(output.status.code(), Some(2), "{text}");
    assert_eq!(output.stderr, b"", "{text}");
    let errors = text
        .lines()
        .filter(|line| line.contains(": error "))
        .collect::<Vec<_>>();
    assert_eq!(errors.len(), 1, "{text}");
    let (location, _) = errors[0].split_once(": error ").unwrap();
    let expected_location = vize_shared_lib::cstr!("src/main.ts({line},{column})");
    assert_eq!(location, expected_location.as_str(), "{text}");
    output
}

fn one_error(host: &Path, root: &Path, code: &str, line: usize, column: usize) {
    let output = error_packet(host, root, line, column);
    let stdout = std::str::from_utf8(&output.stdout).unwrap();
    let (_, diagnostic) = stdout.split_once(": error ").unwrap();
    let (actual_code, _) = diagnostic.split_once(':').unwrap();
    assert_eq!(actual_code, code, "{}", output_text(&output));
}

#[test]
fn unused_recursive_custom_properties_preserve_instances_and_actual_read_errors() {
    let hosts = hosts();
    if hosts.is_empty() {
        eprintln!("exact Content Mapper hosts are configured by the conformance workflow");
        return;
    }
    for host in hosts {
        assert!(host.is_file(), "{}", host.display());
        let project = tempfile::tempdir().unwrap();
        let root = project.path();
        std::fs::create_dir(root.join("src")).unwrap();
        write(root, "src/App.vue", APP);
        write(root, "src/globals.d.ts", GLOBALS);
        write(root, "src/main.ts", MAIN);
        write(root, "tsconfig.json", reported!("tsconfig.json"));
        install_mapper_manifest(root);
        install_vue_package(root);
        assert_clean(&check_project(&host, root, "tsconfig.json"));
        write(
            root,
            "src/main.ts",
            &vize_shared_lib::cstr!(
                "{MAIN}\nimport {{ h, useTemplateRef }} from 'vue'\nexport const vnode = h(App)\nexport const reference = useTemplateRef<InstanceType<typeof App>>('app')\n"
            ),
        );
        assert_clean(&check_project(&host, root, "tsconfig.json"));

        let globals = GLOBALS.replace(
            "readonly editorTheme:",
            "readonly simple: string\n    readonly editorTheme:",
        );
        write(root, "src/globals.d.ts", &globals);
        write(
            root,
            "src/main.ts",
            &vize_shared_lib::cstr!(
                "{MAIN}\ndeclare const instance: Instance\ninstance.simple.toUpperCase()\n"
            ),
        );
        assert_clean(&check_project(&host, root, "tsconfig.json"));
        write(
            root,
            "src/main.ts",
            &vize_shared_lib::cstr!(
                "{MAIN}\ndeclare const instance: Instance\ninstance.simple.toFixed()\n"
            ),
        );
        one_error(&host, root, "TS2551", 6, 17);
        // The authored .ts property read has no mapper offsets. Pin its exact
        // position against a plain TypeScript project before the SFC instance.
        let mut plain_config: serde_json::Value =
            serde_json::from_str(reported!("tsconfig.json")).unwrap();
        plain_config
            .as_object_mut()
            .unwrap()
            .remove("contentMappers");
        plain_config["include"] = serde_json::json!(["src/globals.d.ts", "src/main.ts"]);
        write(
            root,
            "tsconfig.json",
            &serde_json::to_string(&plain_config).unwrap(),
        );
        write(
            root,
            "src/main.ts",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/tooling/lazy-constructor-return-diagnostic-span/plain-property-read.ts.txt"
            )),
        );
        // The qualified upstream source host and the published beta host use
        // different recursive-instantiation diagnostics. The same unchanged
        // plain TypeScript read is the oracle for this selected host; the SFC
        // instance must preserve its complete diagnostic, not a code allowlist.
        let reference = error_packet(&host, root, 6, 1);
        write(root, "tsconfig.json", reported!("tsconfig.json"));
        write(
            root,
            "src/main.ts",
            &vize_shared_lib::cstr!(
                "{MAIN}\ndeclare const instance: Instance\ninstance.editorTheme\n"
            ),
        );
        let actual = error_packet(&host, root, 6, 1);
        assert_eq!(
            (actual.status.code(), actual.stdout, actual.stderr),
            (reference.status.code(), reference.stdout, reference.stderr)
        );

        write(
            root,
            "src/App.vue",
            "<script setup lang=\"ts\">defineProps<{ label: string }>(); defineEmits<{ select: [value: number] }>();</script><template><div /></template>\n",
        );
        write(
            root,
            "src/main.ts",
            "import App from './App.vue'\nnew App({ label: 'ok' })\ndeclare const instance: InstanceType<typeof App>\ninstance.$emit('select', 1)\n",
        );
        assert_clean(&check_project(&host, root, "tsconfig.json"));
        write(
            root,
            "src/main.ts",
            "import App from './App.vue'\nnew App({ label: 1 })\n",
        );
        one_error(&host, root, "TS2322", 2, 11);
        write(
            root,
            "src/main.ts",
            "import App from './App.vue'\nnew App({})\n",
        );
        one_error(&host, root, "TS2345", 2, 9);
        write(
            root,
            "src/main.ts",
            "import App from './App.vue'\ndeclare const instance: InstanceType<typeof App>\ninstance.$emit('select', 'wrong')\n",
        );
        one_error(&host, root, "TS2345", 3, 26);
    }
}
