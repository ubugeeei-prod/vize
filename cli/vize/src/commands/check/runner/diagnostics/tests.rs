use super::{
    is_shared_helpers_target, render_diagnostics, save_virtual_ts_for_path, select_shared_helpers,
    user_facing_type_message, virtual_ts_save_path,
};

#[test]
fn json_vue_diagnostic_retains_authored_event_member_context() {
    let temp = tempfile::tempdir().unwrap();
    let file = temp.path().join("App.vue");
    let source = r#"<button type="button" @click.prevent="$event.key">go</button>"#;
    std::fs::write(&file, source).unwrap();
    let diagnostic = vize_typechecker::BatchDiagnostic {
        file: file.clone(),
        line: 0,
        column: source.find("$event").unwrap() as u32,
        message: "Property '$event' does not exist on the component instance.".into(),
        code: Some(2551),
        severity: 1,
        block_type: Some(vize_typechecker::SfcBlockType::Template),
    };

    let rendered = render_diagnostics(&[diagnostic], false);
    let message = rendered
        .get(file.to_string_lossy().as_ref())
        .and_then(|diagnostics| diagnostics.first())
        .unwrap();

    assert_eq!(
        message,
        r#"error:1:39 [TS2551] Property '$event' does not exist on the component instance. (source: <button type="button" @click.prevent="$event.key">go</button>; binding: @click)"#
    );
}

#[test]
fn json_vue_script_diagnostic_stays_concise() {
    let temp = tempfile::tempdir().unwrap();
    let file = temp.path().join("App.vue");
    std::fs::write(&file, "export const value: string = 1;\n").unwrap();
    let diagnostic = vize_typechecker::BatchDiagnostic {
        file: file.clone(),
        line: 0,
        column: 13,
        message: "Type 'number' is not assignable to type 'string'.".into(),
        code: Some(2322),
        severity: 1,
        block_type: Some(vize_typechecker::SfcBlockType::ScriptSetup),
    };

    let rendered = render_diagnostics(&[diagnostic], false);
    let message = rendered
        .get(file.to_string_lossy().as_ref())
        .and_then(|diagnostics| diagnostics.first())
        .unwrap();

    assert_eq!(
        message,
        "error:1:14 [TS2322] Type 'number' is not assignable to type 'string'."
    );
}

#[test]
fn missing_required_prop_of_a_generic_child_is_named() {
    let message = "Argument of type '{ value: \"a\"; }' is not assignable to parameter of type '{ value: \"a\"; count: number; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { abbr?: unknown; } & ... & Record<...>'.\nProperty 'count' is missing in type '{ value: \"a\"; }' but required in type '{ value: \"a\"; count: number; }'.";

    assert_eq!(
        user_facing_type_message(true, message),
        "Missing required prop `count`."
    );
}

#[test]
fn missing_required_prop_of_a_component_is_named() {
    let message = "Argument of type '{}' is not assignable to parameter of type '{ readonly text: string; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<string, unknown>'.\nProperty 'text' is missing in type '{}' but required in type '{ readonly text: string; }'.";

    assert_eq!(
        user_facing_type_message(true, message),
        "Missing required prop `text`."
    );
}

#[test]
fn missing_required_prop_of_an_opaque_component_is_named() {
    let message = "Argument of type '{}' is not assignable to parameter of type '{ readonly to: string; } & Record<string, unknown>'.\nProperty 'to' is missing in type '{}' but required in type '{ readonly to: string; }'.";

    assert_eq!(
        user_facing_type_message(true, message),
        "Missing required prop `to`."
    );
}

#[test]
fn type_message_simplification_is_narrow() {
    let ordinary_message =
        "Property 'headers' is missing in type '{}' but required in type '{ headers: string[]; }'.";
    let plural_message = "Argument of type '{}' is not assignable to parameter of type '{ readonly headers: string[]; readonly items: number[]; } & VNodeProps & AllowedComponentProps & ComponentCustomProps'. Type '{}' is missing the following properties: headers, items";
    let function_message = "Argument of type '{}' is not assignable to parameter of type 'Options'.\nProperty 'headers' is missing in type '{}' but required in type 'Options'.";
    let component_message = "Argument of type '{}' is not assignable to parameter of type '{ readonly text: string; } & VNodeProps & AllowedComponentProps & ComponentCustomProps'.\nProperty 'text' is missing in type '{}' but required in type '{ readonly text: string; }'.";

    assert_eq!(
        user_facing_type_message(true, ordinary_message),
        ordinary_message
    );
    assert_eq!(
        user_facing_type_message(false, component_message),
        component_message
    );
    assert_eq!(
        user_facing_type_message(true, plural_message),
        plural_message
    );
    assert_eq!(
        user_facing_type_message(true, function_message),
        function_message
    );
}

#[test]
fn virtual_ts_save_path_appends_virtual_ts_after_full_file_name() {
    let path = std::path::Path::new("/workspace/src/Hoge.vue");

    assert_eq!(
        virtual_ts_save_path(path).unwrap(),
        std::path::PathBuf::from("/workspace/src/Hoge.vue.virtual.ts")
    );
}

#[test]
fn save_virtual_ts_for_path_writes_matching_canonical_file() {
    let temp = tempfile::tempdir().unwrap();
    let source = temp.path().join("src").join("Hoge.vue");
    std::fs::create_dir_all(source.parent().unwrap()).unwrap();
    std::fs::write(&source, "<template />").unwrap();
    let canonical_source = source.canonicalize().unwrap();

    let saved = save_virtual_ts_for_path(
        std::path::Path::new("src/Hoge.vue"),
        temp.path(),
        [(canonical_source.as_path(), "const value = 1;\n")],
        None,
    )
    .unwrap();

    assert_eq!(
        saved,
        canonical_source.with_file_name("Hoge.vue.virtual.ts")
    );
    assert_eq!(
        std::fs::read_to_string(saved).unwrap(),
        "const value = 1;\n"
    );
}

#[test]
fn is_shared_helpers_target_matches_helpers_file_name_in_any_form() {
    let bare = std::path::Path::new(vize_typechecker::virtual_ts::SHARED_PREAMBLE_FILE_NAME);
    assert!(is_shared_helpers_target(bare));
    assert!(is_shared_helpers_target(std::path::Path::new(
        "some/nested/dir/__vize_helpers.d.ts"
    )));
    assert!(is_shared_helpers_target(std::path::Path::new(
        "/abs/__vize_helpers.d.ts"
    )));
    assert!(!is_shared_helpers_target(std::path::Path::new(
        "src/App.vue"
    )));
    assert!(!is_shared_helpers_target(std::path::Path::new(
        "__vize_helpers.ts"
    )));
}

#[test]
fn save_virtual_ts_for_path_writes_shared_helpers_preamble() {
    let temp = tempfile::tempdir().unwrap();

    // No `.vue` candidate matches the helpers target; it is served from the
    // shared preamble constant instead of the per-file virtual modules.
    let saved = save_virtual_ts_for_path(
        std::path::Path::new(vize_typechecker::virtual_ts::SHARED_PREAMBLE_FILE_NAME),
        temp.path(),
        std::iter::empty(),
        Some(vize_typechecker::virtual_ts::SHARED_PREAMBLE_DTS),
    )
    .unwrap();

    assert_eq!(
        saved,
        temp.path()
            .join(vize_typechecker::virtual_ts::SHARED_PREAMBLE_FILE_NAME)
    );
    assert_eq!(
        std::fs::read_to_string(saved).unwrap(),
        vize_typechecker::virtual_ts::SHARED_PREAMBLE_DTS
    );
}

#[test]
fn save_virtual_ts_for_path_writes_shared_helpers_to_absolute_target() {
    let temp = tempfile::tempdir().unwrap();
    let target = temp.path().join("out").join("__vize_helpers.d.ts");
    std::fs::create_dir_all(target.parent().unwrap()).unwrap();

    // An unrelated cwd must not redirect an absolute helpers target.
    let saved = save_virtual_ts_for_path(
        &target,
        std::path::Path::new("/nonexistent"),
        std::iter::empty(),
        Some(vize_typechecker::virtual_ts::SHARED_PREAMBLE_DTS),
    )
    .unwrap();

    assert_eq!(saved, target);
    assert_eq!(
        std::fs::read_to_string(saved).unwrap(),
        vize_typechecker::virtual_ts::SHARED_PREAMBLE_DTS
    );
}

#[test]
fn save_virtual_ts_helpers_use_the_configured_strict_preamble() {
    let temp = tempfile::tempdir().unwrap();
    let helpers = vize_typechecker::virtual_ts::SHARED_PREAMBLE_STRICT_DTS;
    let selected = select_shared_helpers([helpers, helpers]).unwrap();
    let target = save_virtual_ts_for_path(
        std::path::Path::new(vize_typechecker::virtual_ts::SHARED_PREAMBLE_FILE_NAME),
        temp.path(),
        std::iter::empty(),
        selected,
    )
    .unwrap();
    assert_eq!(std::fs::read_to_string(target).unwrap(), helpers);
    assert_ne!(helpers, vize_typechecker::virtual_ts::SHARED_PREAMBLE_DTS);
}

#[test]
fn shared_virtual_ts_helpers_refuse_ambiguous_or_absent_programs() {
    let temp = tempfile::tempdir().unwrap();
    let target = temp
        .path()
        .join(vize_typechecker::virtual_ts::SHARED_PREAMBLE_FILE_NAME);
    let error = select_shared_helpers([
        vize_typechecker::virtual_ts::SHARED_PREAMBLE_DTS,
        vize_typechecker::virtual_ts::SHARED_PREAMBLE_STRICT_DTS,
    ])
    .unwrap_err();
    assert_eq!(
        error.as_str(),
        "Shared Virtual TS helpers differ between tsconfig programs; select a single --tsconfig when saving __vize_helpers.d.ts"
    );
    assert_eq!(select_shared_helpers(std::iter::empty()).unwrap(), None);
    let missing =
        save_virtual_ts_for_path(&target, temp.path(), std::iter::empty(), None).unwrap_err();
    assert_eq!(
        missing.as_str(),
        "No shared Virtual TS helpers were generated"
    );
    assert_eq!(
        std::fs::read(&target).unwrap_err().kind(),
        std::io::ErrorKind::NotFound
    );
}
