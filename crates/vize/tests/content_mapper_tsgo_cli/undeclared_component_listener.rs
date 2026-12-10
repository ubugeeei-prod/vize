//! A listener for an event the child does not declare has no contextual
//! type, so standard tsgo reports its untyped handler parameters (TS7006)
//! exactly where vue-tsc does, with inline helpers and with the shared SDK.
//! Under `strictTemplates` the listener itself is TS2353, also on a child
//! that declares no emits at all.

use std::path::{Path, PathBuf};

use super::shared_helper_scope::install_helper_sdk;
use super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    workspace_root,
};

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/undeclared-component-listener/",
            $file
        ))
    };
}

const COMPONENTS: [(&str, &str); 7] = [
    ("src/Child.vue", fixture!("Child.vue.txt")),
    ("src/NoAttrs.vue", fixture!("NoAttrs.vue.txt")),
    ("src/NoEmits.vue", fixture!("NoEmits.vue.txt")),
    ("src/Open.vue", fixture!("Open.vue.txt")),
    ("src/OptionsEmits.vue", fixture!("OptionsEmits.vue.txt")),
    ("src/MixinEmits.vue", fixture!("MixinEmits.vue.txt")),
    ("src/TemplateOnly.vue", fixture!("TemplateOnly.vue.txt")),
];

/// Untyped parameters of the undeclared listeners in `Parent.vue`,
/// `GenericParent.vue` and `EmitlessParent.vue`; every declared, open,
/// Options API, annotated, method, statement, vnode-hook and native listener
/// there stays clean.
const UNDECLARED_PARAMETERS: [(&str, u32, u32, &str); 11] = [
    ("src/EmitlessParent.vue", 10, 21, "e"),
    ("src/EmitlessParent.vue", 12, 24, "e"),
    ("src/EmitlessParent.vue", 14, 24, "e"),
    ("src/GenericParent.vue", 8, 17, "e"),
    ("src/Parent.vue", 11, 17, "e"),
    ("src/Parent.vue", 12, 26, "e"),
    ("src/Parent.vue", 13, 17, "a"),
    ("src/Parent.vue", 13, 20, "b"),
    ("src/Parent.vue", 21, 19, "e"),
    ("src/Parent.vue", 22, 21, "e"),
    ("src/Parent.vue", 23, 19, "e"),
];
/// `strictTemplates` also reports each unknown listener, whether the child
/// declares other emits, no emits at all or has no script.
const UNKNOWN_LISTENERS: [(&str, u32, u32); 15] = [
    ("src/EmitlessParent.vue", 9, 13),
    ("src/EmitlessParent.vue", 10, 13),
    ("src/EmitlessParent.vue", 12, 18),
    ("src/EmitlessParent.vue", 14, 18),
    ("src/GenericParent.vue", 8, 11),
    ("src/Parent.vue", 11, 11),
    ("src/Parent.vue", 12, 11),
    ("src/Parent.vue", 13, 11),
    ("src/Parent.vue", 14, 11),
    ("src/Parent.vue", 15, 11),
    ("src/Parent.vue", 16, 11),
    ("src/Parent.vue", 20, 11),
    ("src/Parent.vue", 21, 13),
    ("src/Parent.vue", 22, 13),
    ("src/Parent.vue", 23, 13),
];

#[derive(Clone, Copy, Debug)]
enum Helpers {
    Inline,
    Sdk,
}

struct Project {
    _dir: tempfile::TempDir,
    root: PathBuf,
    tsgo: PathBuf,
}

impl Project {
    fn new(tsgo: PathBuf, helpers: Helpers, strict_templates: bool) -> Self {
        let cases_root = workspace_root().join("target/vize-tests/tests");
        std::fs::create_dir_all(&cases_root).unwrap();
        let dir = tempfile::Builder::new()
            .prefix("content-mapper-undeclared-listener-")
            .tempdir_in(cases_root)
            .unwrap();
        let root = dir.path().to_path_buf();
        install_mapper_manifest(&root);
        if matches!(helpers, Helpers::Sdk) {
            install_helper_sdk(&root);
        }
        install_vue_package(&root);
        let mut config: serde_json::Value = serde_json::from_str(if strict_templates {
            fixture!("tsconfig-strict-templates.json.txt")
        } else {
            fixture!("tsconfig.json.txt")
        })
        .unwrap();
        config["contentMappers"] =
            serde_json::json!([{ "package": "vize", "extensions": [".vue"] }]);
        let project = Self {
            _dir: dir,
            root,
            tsgo,
        };
        project.write(
            "tsconfig.json",
            &serde_json::to_string_pretty(&config).unwrap(),
        );
        for (path, contents) in COMPONENTS {
            project.write(path, contents);
        }
        project
    }

    fn write(&self, path: &str, contents: &str) {
        let path = self.root.join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, contents).unwrap();
    }

    /// `(file, line, column, code, message)` of every reported diagnostic.
    fn check(&self) -> Vec<(String, u32, u32, u32, String)> {
        let output = check_project(&self.tsgo, &self.root, "tsconfig.json");
        let stdout = std::str::from_utf8(&output.stdout).unwrap();
        let rows: Vec<_> = stdout.lines().filter_map(parse).collect();
        assert_eq!(
            output.status.success(),
            rows.is_empty(),
            "{}",
            output_text(&output)
        );
        rows
    }
}

fn parse(line: &str) -> Option<(String, u32, u32, u32, String)> {
    let (location, rest) = line.split_once(": error TS")?;
    let (file, position) = location.split_once('(')?;
    let (line_number, column) = position.trim_end_matches(')').split_once(',')?;
    let (code, message) = rest.split_once(": ")?;
    Some((
        file.to_owned(),
        line_number.parse().ok()?,
        column.parse().ok()?,
        code.parse().ok()?,
        message.to_owned(),
    ))
}

fn implicit_any(
    file: &str,
    line: u32,
    column: u32,
    parameter: &str,
) -> (String, u32, u32, u32, String) {
    (
        file.to_owned(),
        line,
        column,
        7006,
        format!("Parameter '{parameter}' implicitly has an 'any' type."),
    )
}

fn tsgo() -> Option<PathBuf> {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping undeclared listener conformance: {TSGO_ENV} is not set");
        return None;
    };
    assert!(
        tsgo.is_file(),
        "{TSGO_ENV} is not a file: {}",
        tsgo.display()
    );
    Some(tsgo)
}

fn parent_rows(
    tsgo: &Path,
    helpers: Helpers,
    strict_templates: bool,
) -> Vec<(String, u32, u32, u32, String)> {
    let project = Project::new(tsgo.to_path_buf(), helpers, strict_templates);
    project.write("src/Parent.vue", fixture!("Parent.vue.txt"));
    project.write("src/GenericParent.vue", fixture!("GenericParent.vue.txt"));
    project.write("src/EmitlessParent.vue", fixture!("EmitlessParent.vue.txt"));
    // A TS2353 message prints the child's props type, which these cases do
    // not pin; its code and anchor are exact.
    let mut rows: Vec<_> = project
        .check()
        .into_iter()
        .map(|(file, line, column, code, message)| {
            let message = if code == 2353 { String::new() } else { message };
            (file, line, column, code, message)
        })
        .collect();
    rows.sort();
    rows
}

/// Positive and boundary cases: the undeclared listeners of every child
/// shape report exactly vue-tsc's TS7006 rows, and nothing else does.
#[test]
fn undeclared_component_listener_parameters_are_implicitly_any() {
    let Some(tsgo) = tsgo() else {
        return;
    };
    let expected: Vec<_> = UNDECLARED_PARAMETERS
        .iter()
        .map(|(file, line, column, parameter)| implicit_any(file, *line, *column, parameter))
        .collect();
    for helpers in [Helpers::Inline, Helpers::Sdk] {
        assert_eq!(parent_rows(&tsgo, helpers, false), expected, "{helpers:?}");
    }
    let mut strict = expected.clone();
    strict.extend(
        UNKNOWN_LISTENERS
            .iter()
            .map(|(file, line, column)| ((*file).to_owned(), *line, *column, 2353, String::new())),
    );
    strict.sort();
    for helpers in [Helpers::Inline, Helpers::Sdk] {
        assert_eq!(parent_rows(&tsgo, helpers, true), strict, "{helpers:?}");
    }
}

/// Negative, malformed-edit and repair: a declared listener is clean, the
/// same listener reports its untyped parameter once the child stops
/// declaring the event, and restoring the declaration clears it again.
#[test]
fn undeclared_component_listener_follows_the_child_declaration() {
    let Some(tsgo) = tsgo() else {
        return;
    };
    let declared = fixture!("Child.vue.txt");
    let undeclared = declared.replace("bar: [value: number]; ", "");
    assert_ne!(undeclared, declared);
    for helpers in [Helpers::Inline, Helpers::Sdk] {
        let project = Project::new(tsgo.clone(), helpers, false);
        project.write("src/Usage.vue", fixture!("Usage.vue.txt"));
        assert_eq!(project.check(), [], "clean {helpers:?}");
        project.write("src/Child.vue", &undeclared);
        assert_eq!(
            project.check(),
            [implicit_any("src/Usage.vue", 6, 17, "value")],
            "undeclared {helpers:?}"
        );
        project.write("src/Child.vue", declared);
        assert_eq!(project.check(), [], "repaired {helpers:?}");
    }
}

/// The same sequence under `strictTemplates`, where the malformed edit drops
/// every emit of the child: the listener becomes an unknown event (TS2353)
/// with an untyped handler, and restoring the declaration clears both.
#[test]
fn unknown_listener_follows_an_emitless_child_under_strict_templates() {
    let Some(tsgo) = tsgo() else {
        return;
    };
    let declared = fixture!("Child.vue.txt");
    let emitless = declared.replace(
        "defineEmits<{ bar: [value: number]; none: []; 'foo-bar': [count: number] }>();\n",
        "",
    );
    assert_ne!(emitless, declared);
    for helpers in [Helpers::Inline, Helpers::Sdk] {
        let project = Project::new(tsgo.clone(), helpers, true);
        project.write("src/Usage.vue", fixture!("Usage.vue.txt"));
        assert_eq!(project.check(), [], "clean {helpers:?}");
        project.write("src/Child.vue", &emitless);
        let rows: Vec<_> = project
            .check()
            .into_iter()
            .map(|(file, line, column, code, message)| {
                let message = if code == 2353 { String::new() } else { message };
                (file, line, column, code, message)
            })
            .collect();
        assert_eq!(
            rows,
            [
                ("src/Usage.vue".to_owned(), 6, 11, 2353, String::new()),
                implicit_any("src/Usage.vue", 6, 17, "value"),
            ],
            "emitless {helpers:?}"
        );
        project.write("src/Child.vue", declared);
        assert_eq!(project.check(), [], "repaired {helpers:?}");
    }
}
