use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/undeclared-component-listener/",
            $file
        ))
    };
}

type Row = (String, Option<u32>, String);

/// `(file, code, line:column)` of every diagnostic, and the full message of
/// each TS7006. A TS2353 message prints the child's props type, which is not
/// what these cases pin.
fn check(name: &str, tsconfig: &str) -> Vec<Row> {
    let root = create_project_case(
        name,
        &[
            ("tsconfig.json", tsconfig),
            ("src/Child.vue", fixture!("Child.vue.txt")),
            ("src/NoAttrs.vue", fixture!("NoAttrs.vue.txt")),
            ("src/NoEmits.vue", fixture!("NoEmits.vue.txt")),
            ("src/Open.vue", fixture!("Open.vue.txt")),
            ("src/Parent.vue", fixture!("Parent.vue.txt")),
            ("src/GenericParent.vue", fixture!("GenericParent.vue.txt")),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    diagnostics
        .iter()
        .map(|(file, code, message)| {
            let row = if *code == Some(7006) {
                message.to_string()
            } else {
                let (position, _) = message.split_once(":error ").unwrap();
                position.to_string()
            };
            (file.to_string(), *code, row)
        })
        .collect()
}

/// The handler parameters vue-tsc 3.3.14 reports as implicitly `any` under
/// `strict`: a listener for an event the child's props do not declare has no
/// contextual type, also on an `inheritAttrs: false` child, on a child with
/// no emits and inside a generic parent. Declared payloads, a declared
/// zero-argument emit, a kebab emit, open emits, an annotated parameter, a
/// method reference, a statement handler, a native element and a native-root
/// event of a fallthrough child stay typed.
const UNDECLARED_PARAMETERS: [(&str, &str, &str); 8] = [
    ("src/GenericParent.vue", "8:17", "e"),
    ("src/Parent.vue", "11:17", "e"),
    ("src/Parent.vue", "12:26", "e"),
    ("src/Parent.vue", "13:17", "a"),
    ("src/Parent.vue", "13:20", "b"),
    ("src/Parent.vue", "21:19", "e"),
    ("src/Parent.vue", "22:21", "e"),
    ("src/Parent.vue", "23:19", "e"),
];

fn implicit_any() -> Vec<Row> {
    UNDECLARED_PARAMETERS
        .iter()
        .map(|(file, position, parameter)| {
            (
                file.to_string(),
                Some(7006),
                format!("{position}:error Parameter '{parameter}' implicitly has an 'any' type."),
            )
        })
        .collect()
}

#[test]
fn undeclared_component_listener_parameters_are_implicitly_any() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let diagnostics = check(
        "undeclared-component-listener",
        fixture!("tsconfig.json.txt"),
    );
    assert_eq!(diagnostics, implicit_any());
}

/// `strictTemplates` reports the unknown listener itself and keeps the
/// implicit `any` of its untyped handler, as vue-tsc does. vue-tsc also
/// reports the listener of the child without emits (`23:13`), and it leaves
/// `@click` on the fallthrough child untyped (`20:19`) where Vize types it
/// from the native root; neither difference is in scope here.
#[test]
fn undeclared_component_listener_reports_under_strict_templates() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let diagnostics = check(
        "undeclared-component-listener-strict-templates",
        fixture!("tsconfig-strict-templates.json.txt"),
    );
    let mut expected = implicit_any();
    expected.push((
        "src/GenericParent.vue".to_string(),
        Some(2353),
        "8:11".to_string(),
    ));
    for position in [
        "11:11", "12:11", "13:11", "14:11", "15:11", "16:11", "20:11", "21:13", "22:13",
    ] {
        expected.push((
            "src/Parent.vue".to_string(),
            Some(2353),
            position.to_string(),
        ));
    }
    expected.sort();
    assert_eq!(diagnostics, expected);
}
