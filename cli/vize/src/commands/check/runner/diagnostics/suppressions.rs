use std::{fs, path::Path};

pub(in crate::commands::check::runner) fn is_suppressed_false_positive(
    diagnostic: &vize_typechecker::BatchDiagnostic,
) -> bool {
    is_nitro_import_meta_conflict(diagnostic)
        || is_vue_wildcard_component_duplicate(diagnostic)
        || is_nuxt_bridge_injected_property_duplicate(diagnostic)
        || is_native_truthiness_false_positive(diagnostic)
        || is_corsa_recursive_discriminant_array_false_positive(diagnostic)
}

fn is_nitro_import_meta_conflict(diagnostic: &vize_typechecker::BatchDiagnostic) -> bool {
    diagnostic.code == Some(2320)
        && diagnostic
            .message
            .contains("Interface 'ImportMeta' cannot simultaneously extend types")
        && diagnostic.message.contains("NitroStaticBuildFlags")
        && diagnostic.message.contains("NitroImportMeta")
}

fn is_vue_wildcard_component_duplicate(diagnostic: &vize_typechecker::BatchDiagnostic) -> bool {
    diagnostic.code == Some(2300)
        && diagnostic
            .message
            .contains("Duplicate identifier 'component'")
        && declaration_source_contains(
            &diagnostic.file,
            &["declare module \"*.vue\"", "declare module '*.vue'"],
        )
}

fn is_nuxt_bridge_injected_property_duplicate(
    diagnostic: &vize_typechecker::BatchDiagnostic,
) -> bool {
    diagnostic.code == Some(2717)
        && diagnostic
            .message
            .contains("Subsequent property declarations must have the same type")
        && diagnostic.message.contains("Property '$")
        && diagnostic.message.contains("must be of type 'any'")
        && declaration_source_contains(
            &diagnostic.file,
            &[
                "declare module \"@nuxt/bridge-schema\"",
                "declare module '@nuxt/bridge-schema'",
            ],
        )
}

fn declaration_source_contains(path: &Path, needles: &[&str]) -> bool {
    if path
        .file_name()
        .and_then(|name| name.to_str())
        .is_none_or(|name| {
            !name.ends_with(".d.ts") && !name.ends_with(".d.mts") && !name.ends_with(".d.cts")
        })
    {
        return false;
    }
    let Ok(source) = fs::read_to_string(path) else {
        return false;
    };
    needles.iter().any(|needle| source.contains(needle))
}

fn is_native_truthiness_false_positive(diagnostic: &vize_typechecker::BatchDiagnostic) -> bool {
    diagnostic.code == Some(2801)
        && diagnostic.block_type == Some(vize_typechecker::SfcBlockType::Template)
        && diagnostic
            .file
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension == "vue")
        && diagnostic
            .message
            .contains("This condition will always return true since this")
        && diagnostic.message.contains("is always defined")
}

fn is_corsa_recursive_discriminant_array_false_positive(
    diagnostic: &vize_typechecker::BatchDiagnostic,
) -> bool {
    if diagnostic.code != Some(2345)
        || diagnostic.block_type.is_some()
        || !is_typescript_source_file(&diagnostic.file)
    {
        return false;
    }

    let Some((array_element, recursive_property)) =
        recursive_discriminant_array_target(&diagnostic.message)
    else {
        return false;
    };
    source_declares_recursive_array_target(&diagnostic.file, array_element, recursive_property)
}

fn is_typescript_source_file(path: &Path) -> bool {
    let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
        return false;
    };
    if file_name.ends_with(".d.ts")
        || file_name.ends_with(".d.mts")
        || file_name.ends_with(".d.cts")
    {
        return false;
    }

    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| matches!(extension, "ts" | "tsx" | "mts" | "cts"))
}

fn recursive_discriminant_array_target(message: &str) -> Option<(&str, &str)> {
    if !message.contains("is not assignable to parameter of type '")
        || !message.contains("Type '{ __typename?: ")
        || !message.contains(" }' is missing the following properties from type '")
    {
        return None;
    }

    let array_element = text_between(message, "parameter of type '", "[]'")?;
    let recursive_property = text_between(
        message,
        "Types of property '",
        "' are incompatible.\nType '",
    )?;
    if array_element.is_empty() || recursive_property.is_empty() {
        return None;
    }
    Some((array_element, recursive_property))
}

fn text_between<'a>(text: &'a str, start: &str, end: &str) -> Option<&'a str> {
    let (_, after_start) = text.split_once(start)?;
    let (value, _) = after_start.split_once(end)?;
    Some(value)
}

fn source_declares_recursive_array_target(
    path: &Path,
    array_element: &str,
    recursive_property: &str,
) -> bool {
    let Ok(source) = fs::read_to_string(path) else {
        return false;
    };

    let alias = vize_shared_lib::cstr!("type {array_element} =");
    let array_property = vize_shared_lib::cstr!("{recursive_property}: {array_element}[]");
    let generic_property = vize_shared_lib::cstr!("{recursive_property}: Array<{array_element}>");
    source.contains(alias.as_str())
        && (source.contains(array_property.as_str()) || source.contains(generic_property.as_str()))
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use vize_typechecker::{BatchDiagnostic, SfcBlockType};

    use super::is_suppressed_false_positive;

    fn diagnostic(file: PathBuf, code: u32, message: &str) -> BatchDiagnostic {
        BatchDiagnostic {
            file,
            line: 0,
            column: 0,
            message: message.into(),
            code: Some(code),
            severity: 1,
            block_type: None,
        }
    }

    #[test]
    fn suppresses_project_vue_wildcard_component_duplicates() {
        let temp = tempfile::tempdir().unwrap();
        let shim = temp.path().join("ts-shim.d.cts");
        std::fs::write(
            &shim,
            "declare module '*.vue' {\n  import Vue from 'vue';\n  export default Vue;\n}\n",
        )
        .unwrap();

        assert!(is_suppressed_false_positive(&diagnostic(
            shim,
            2300,
            "Duplicate identifier 'component'.",
        )));
    }

    #[test]
    fn suppresses_nuxt_bridge_injection_duplicates_against_any() {
        let temp = tempfile::tempdir().unwrap();
        let shim = temp.path().join("gtag.d.mts");
        std::fs::write(
        &shim,
        "declare module '@nuxt/bridge-schema' {\n  interface Context { $gtag: Gtag.Gtag; }\n}\n",
    )
    .unwrap();

        assert!(is_suppressed_false_positive(&diagnostic(
            shim,
            2717,
            "Subsequent property declarations must have the same type.  Property '$gtag' must be of type 'any', but here has type 'Gtag'.",
        )));
    }

    #[test]
    fn keeps_unrelated_declaration_conflicts_visible() {
        let temp = tempfile::tempdir().unwrap();
        let declaration = temp.path().join("conflict.d.ts");
        std::fs::write(
            &declaration,
            "declare module 'local' {\n  interface Context { value: string; }\n}\n",
        )
        .unwrap();

        assert!(!is_suppressed_false_positive(&diagnostic(
            declaration,
            2717,
            "Subsequent property declarations must have the same type.  Property 'value' must be of type 'number', but here has type 'string'.",
        )));
    }

    #[test]
    fn vue_directives_are_owned_by_the_shared_canon_policy() {
        let temp = tempfile::tempdir().unwrap();
        let component = temp.path().join("App.vue");
        std::fs::write(
        &component,
        "<template>\n  <!-- @vue-expect-error legacy payload -->\n  <Child :value=\"bad\" />\n</template>\n",
    )
    .unwrap();

        let mut diagnostic = diagnostic(component, 2322, "Type 'bad' is not assignable.");
        diagnostic.line = 2;

        assert!(!is_suppressed_false_positive(&diagnostic));
    }

    #[test]
    fn keeps_vue_diagnostic_without_adjacent_expect_error_visible() {
        let temp = tempfile::tempdir().unwrap();
        let component = temp.path().join("App.vue");
        std::fs::write(
            &component,
            "<template>\n  <!-- ordinary comment -->\n  <Child :value=\"bad\" />\n</template>\n",
        )
        .unwrap();

        let mut diagnostic = diagnostic(component, 2322, "Type 'bad' is not assignable.");
        diagnostic.line = 2;

        assert!(!is_suppressed_false_positive(&diagnostic));
    }

    #[test]
    fn suppresses_native_truthiness_parity_diagnostic_in_vue_files() {
        let mut diagnostic = diagnostic(
            PathBuf::from("App.vue"),
            2801,
            "This condition will always return true since this 'Paginator' is always defined.",
        );
        diagnostic.block_type = Some(SfcBlockType::Template);

        assert!(is_suppressed_false_positive(&diagnostic));
    }

    #[test]
    fn keeps_unrelated_ts2801_visible() {
        assert!(!is_suppressed_false_positive(&diagnostic(
            PathBuf::from("App.ts"),
            2801,
            "This condition will always return true since this 'Paginator' is always defined.",
        )));
    }

    #[test]
    fn keeps_script_ts2801_visible_in_vue_files() {
        let mut diagnostic = diagnostic(
            PathBuf::from("App.vue"),
            2801,
            "This condition will always return true since this 'service' is always defined.",
        );
        diagnostic.block_type = Some(SfcBlockType::ScriptSetup);

        assert!(!is_suppressed_false_positive(&diagnostic));
    }

    #[test]
    fn suppresses_corsa_recursive_discriminant_array_false_positive() {
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("construct-data-fetched.ts");
        std::fs::write(
            &source,
            r#"type FetchedTestQuestionComponent = {
  __typename?: "TestContentsQuestionComponent";
  testContentsComponentId: number;
};
type FetchedTestSectionComponent = {
  __typename?: "TestContentsSectionComponent";
  testContentsComponentId: number;
  childTestContentsComponents: FetchedTestComponent[];
};
type FetchedTestComponent =
  | FetchedTestQuestionComponent
  | FetchedTestSectionComponent;
"#,
        )
        .unwrap();

        assert!(is_suppressed_false_positive(&diagnostic(
            source,
            2345,
            recursive_discriminant_array_message(),
        )));
    }

    #[test]
    fn suppresses_generic_recursive_discriminant_arrays() {
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("construct-data-fetched.ts");
        std::fs::write(
            &source,
            r#"type FetchedTestQuestionComponent = {
  __typename?: "TestContentsQuestionComponent";
};
type FetchedTestSectionComponent = {
  __typename?: "TestContentsSectionComponent";
  childTestContentsComponents: Array<FetchedTestComponent>;
};
type FetchedTestComponent =
  | FetchedTestQuestionComponent
  | FetchedTestSectionComponent;
"#,
        )
        .unwrap();

        assert!(is_suppressed_false_positive(&diagnostic(
            source,
            2345,
            recursive_discriminant_array_message(),
        )));
    }

    #[test]
    fn keeps_recursive_discriminant_message_without_source_shape_visible() {
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("construct-data-fetched.ts");
        std::fs::write(
            &source,
            r#"type FetchedTestComponent = {
  __typename?: "TestContentsSectionComponent";
  childTestContentsComponents: OtherComponent[];
};
"#,
        )
        .unwrap();

        assert!(!is_suppressed_false_positive(&diagnostic(
            source,
            2345,
            recursive_discriminant_array_message(),
        )));
    }

    #[test]
    fn keeps_declaration_recursive_discriminant_message_visible() {
        let temp = tempfile::tempdir().unwrap();
        let declaration = temp.path().join("construct-data-fetched.d.ts");
        std::fs::write(
            &declaration,
            "type FetchedTestComponent = { childTestContentsComponents: FetchedTestComponent[]; };",
        )
        .unwrap();

        assert!(!is_suppressed_false_positive(&diagnostic(
            declaration,
            2345,
            recursive_discriminant_array_message(),
        )));
    }

    fn recursive_discriminant_array_message() -> &'static str {
        "Argument of type '({ __typename?: \"TestContentsQuestionComponent\" | undefined; \
testContentsComponentId: number; } | { ...; })[]' is not assignable to parameter of type \
'FetchedTestComponent[]'.\nType '{ __typename?: \"TestContentsQuestionComponent\" | undefined; \
testContentsComponentId: number; } | { ...; }' is not assignable to type \
'FetchedTestComponent'.\nType '{ __typename?: \"TestContentsSectionComponent\" | undefined; \
testContentsComponentId: number; childTestContentsComponents: ({ ...; } | { ...; })[]; }' is \
not assignable to type 'FetchedTestSectionComponent'.\nTypes of property \
'childTestContentsComponents' are incompatible.\nType '({ __typename?: \
\"TestContentsQuestionComponent\" | undefined; testContentsComponentId: number; } | { ...; })[]' \
is not assignable to type 'FetchedTestComponent[]'.\nType '{ __typename?: \
\"TestContentsQuestionComponent\" | undefined; testContentsComponentId: number; } | { ...; }' is \
not assignable to type 'FetchedTestComponent'.\nType '{ __typename?: \
\"TestContentsSectionComponent\" | undefined; }' is not assignable to type \
'FetchedTestComponent'.\nType '{ __typename?: \"TestContentsSectionComponent\" | undefined; }' \
is missing the following properties from type 'FetchedTestSectionComponent': \
testContentsComponentId, testContentsComponentOrder, questionText, descriptionText, and 3 more."
    }
}
