use std::path::Path;

use super::super::{
    BatchTypeChecker, relative_path, resolve_test_tsgo_binary, snapshot_project_diagnostics,
};
use super::real_vue::create_project_case;
use crate::batch::TypeChecker;
use vize_carton::cstr;

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/undeclared-component-listener/",
            $file
        ))
    };
}

type Row = (String, Option<u32>, String);

const LISTENER_PROJECT: [(&str, &str); 6] = [
    ("src/Child.vue", fixture!("Child.vue.txt")),
    ("src/NoAttrs.vue", fixture!("NoAttrs.vue.txt")),
    ("src/NoEmits.vue", fixture!("NoEmits.vue.txt")),
    ("src/Open.vue", fixture!("Open.vue.txt")),
    ("src/Parent.vue", fixture!("Parent.vue.txt")),
    ("src/GenericParent.vue", fixture!("GenericParent.vue.txt")),
];

const EMITLESS_PROJECT: [(&str, &str); 5] = [
    ("src/NoEmits.vue", fixture!("NoEmits.vue.txt")),
    ("src/TemplateOnly.vue", fixture!("TemplateOnly.vue.txt")),
    ("src/OptionsEmits.vue", fixture!("OptionsEmits.vue.txt")),
    ("src/MixinEmits.vue", fixture!("MixinEmits.vue.txt")),
    ("src/EmitlessParent.vue", fixture!("EmitlessParent.vue.txt")),
];

/// `(file, code, line:column)` of every diagnostic, and the full message of
/// each TS7006. A TS2353 message prints the child's props type, which is not
/// what these cases pin. The Options API template surface is on, as
/// `vize check` and the Content Mapper run it, or off, as the default harness
/// does.
fn check(name: &str, tsconfig: &str, files: &[(&str, &str)], options_api: bool) -> Vec<Row> {
    let mut inputs = vec![("tsconfig.json", tsconfig)];
    inputs.extend_from_slice(files);
    let root = create_project_case(name, &inputs);
    let diagnostics = if options_api {
        options_api_diagnostics(&root)
    } else {
        snapshot_project_diagnostics(&root).unwrap()
    };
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

/// `(file, code, line:column:error message)` rows with the Options API
/// surface on.
fn options_api_diagnostics(
    root: &Path,
) -> Vec<(vize_carton::String, Option<u32>, vize_carton::String)> {
    let mut checker = BatchTypeChecker::new(root).unwrap();
    checker.enable_options_api();
    checker.scan_project().unwrap();
    let mut rows: Vec<_> = checker
        .check_project()
        .unwrap()
        .diagnostics
        .into_iter()
        .map(|diagnostic| {
            (
                relative_path(root, &diagnostic.file),
                diagnostic.code,
                cstr!(
                    "{}:{}:error {}",
                    diagnostic.line + 1,
                    diagnostic.column + 1,
                    diagnostic.message
                ),
            )
        })
        .collect();
    rows.sort();
    rows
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

fn implicit_any(parameters: &[(&str, &str, &str)]) -> Vec<Row> {
    parameters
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

fn unknown_listeners(file: &str, positions: &[&str]) -> Vec<Row> {
    positions
        .iter()
        .map(|position| (file.to_string(), Some(2353), position.to_string()))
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
        &LISTENER_PROJECT,
        false,
    );
    assert_eq!(diagnostics, implicit_any(&UNDECLARED_PARAMETERS));
}

/// `strictTemplates` reports the unknown listener itself and keeps the
/// implicit `any` of its untyped handler, as vue-tsc does, also on the child
/// without emits (`23:13`). vue-tsc leaves `@click` on the fallthrough child
/// untyped (`20:19`) where Vize types it from the native root; that
/// difference is intended.
#[test]
fn undeclared_component_listener_reports_under_strict_templates() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let diagnostics = check(
        "undeclared-component-listener-strict-templates",
        fixture!("tsconfig-strict-templates.json.txt"),
        &LISTENER_PROJECT,
        false,
    );
    let mut expected = implicit_any(&UNDECLARED_PARAMETERS);
    expected.extend(unknown_listeners("src/GenericParent.vue", &["8:11"]));
    expected.extend(unknown_listeners(
        "src/Parent.vue",
        &[
            "11:11", "12:11", "13:11", "14:11", "15:11", "16:11", "20:11", "21:13", "22:13",
            "23:13",
        ],
    ));
    expected.sort();
    assert_eq!(diagnostics, expected);
}

/// The untyped handlers in `EmitlessParent.vue` that vue-tsc 3.3.14 reports:
/// `@click` on a child without emits (its root types nothing without
/// `fallthroughAttributes`), a child without a script, and an event an
/// Options API child does not declare.
const EMITLESS_PARAMETERS: [(&str, &str, &str); 3] = [
    ("src/EmitlessParent.vue", "10:21", "e"),
    ("src/EmitlessParent.vue", "12:24", "e"),
    ("src/EmitlessParent.vue", "14:24", "e"),
];

/// A child that declares no emits, through its script setup or by having no
/// script, accepts only Vue's public props, so `strictTemplates` reports each
/// listener on it at vue-tsc 3.3.14's anchor, a statement handler and a
/// native event name included; a vnode hook stays accepted. Options API
/// emits, also from a mixin, stay known. Without `strictTemplates` only the
/// untyped handlers are reported.
#[test]
fn emitless_children_report_unknown_listeners_under_strict_templates() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let mut expected = implicit_any(&EMITLESS_PARAMETERS);
    expected.extend(unknown_listeners(
        "src/EmitlessParent.vue",
        &["9:13", "10:13", "12:18", "14:18"],
    ));
    expected.sort();
    assert_eq!(
        check(
            "emitless-component-listener-strict-templates",
            fixture!("tsconfig-strict-templates.json.txt"),
            &EMITLESS_PROJECT,
            true,
        ),
        expected
    );
    assert_eq!(
        check(
            "emitless-component-listener",
            fixture!("tsconfig.json.txt"),
            &EMITLESS_PROJECT,
            true,
        ),
        implicit_any(&EMITLESS_PARAMETERS)
    );
}

/// Without the Options API surface Vize reads neither the options props nor
/// the emits of an Options API child. Its own template cannot see `label`,
/// and a listener on it stays open rather than reported as unknown; the
/// children without emits report as with the surface on.
#[test]
fn options_api_children_stay_open_without_the_options_api_surface() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let mut expected = implicit_any(&EMITLESS_PARAMETERS[..2]);
    expected.extend(unknown_listeners(
        "src/EmitlessParent.vue",
        &["9:13", "10:13", "12:18"],
    ));
    expected.push((
        "src/MixinEmits.vue".to_string(),
        Some(2339),
        "10:12".to_string(),
    ));
    expected.push((
        "src/OptionsEmits.vue".to_string(),
        Some(2339),
        "8:12".to_string(),
    ));
    expected.sort();
    assert_eq!(
        check(
            "emitless-component-listener-without-options-api",
            fixture!("tsconfig-strict-templates.json.txt"),
            &EMITLESS_PROJECT,
            false,
        ),
        expected
    );
}
