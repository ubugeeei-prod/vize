//! External consumers retain the published full literal, pattern and signatures.

use vize_shared_lib::config::{
    CompilerConfigEntry, CompilerConfigEntryWithScript, CompilerPropsDestructure, ConfigDocument,
};

fn published_entry() -> CompilerConfigEntry {
    CompilerConfigEntry {
        base_path: Some("project".into()),
        files: Some(vec!["src/**".into()]),
        ignores: vec!["generated/**".into()],
        template_syntax: Some("strict"),
        whitespace: Some("preserve".into()),
        vapor: Some(false),
        custom_elements: vec!["x-*".into()],
    }
}

#[test]
fn published_full_literal_pattern_and_projection_signatures_remain_usable() {
    let CompilerConfigEntry {
        base_path,
        files,
        ignores,
        template_syntax,
        whitespace,
        vapor,
        custom_elements,
    } = published_entry();
    assert_eq!(base_path.as_deref(), Some("project"));
    assert_eq!(files.unwrap(), ["src/**"]);
    assert_eq!(ignores, ["generated/**"]);
    assert_eq!(template_syntax, Some("strict"));
    assert_eq!(whitespace.as_deref(), Some("preserve"));
    assert_eq!(vapor, Some(false));
    assert_eq!(custom_elements, ["x-*"]);

    let original: fn(&ConfigDocument) -> Vec<CompilerConfigEntry> =
        ConfigDocument::compiler_entries;
    let facade: fn(
        &vize_carton::config::ConfigDocument,
    ) -> Vec<vize_carton::config::CompilerConfigEntry> =
        vize_carton::config::ConfigDocument::compiler_entries;
    let extended: fn(&ConfigDocument) -> Vec<CompilerConfigEntryWithScript> =
        ConfigDocument::compiler_entries_with_script;
    let construct: fn(
        CompilerConfigEntry,
        Option<CompilerPropsDestructure>,
    ) -> CompilerConfigEntryWithScript = CompilerConfigEntryWithScript::new;
    let document = ConfigDocument::default();
    assert!(original(&document).is_empty());
    assert_eq!(facade(&document), original(&document));
    assert!(extended(&document).is_empty());
    let scope = construct(published_entry(), Some(CompilerPropsDestructure::False));
    assert_eq!(scope.entry, published_entry());
    assert_eq!(
        scope.props_destructure,
        Some(CompilerPropsDestructure::False)
    );
}

#[test]
fn original_projection_keeps_its_filter_while_script_scopes_retain_order() {
    let document: ConfigDocument = serde_json::from_str(
        r#"{"entries":[
            {"files":["legacy/**"],"compiler":{"whitespace":"preserve"}},
            {"files":["capture/**"],"compiler":{"script":{"propsDestructure":false}}},
            {"files":["modern/**"],"compiler":{"vapor":true,"script":{"propsDestructure":true}}},
            {"files":["error/**"],"compiler":{"script":{"propsDestructure":"error"}}},
            {"files":["empty/**"],"compiler":{"script":{}}},
            {"files":["selection/**"]},
            {"files":["lint-only/**"],"linter":{"enabled":false}}
        ]}"#,
    )
    .unwrap();
    let original = document.compiler_entries();
    assert_eq!(original.len(), 2);
    assert_eq!(original[0].files.as_deref().unwrap(), ["legacy/**"]);
    assert_eq!(original[0].whitespace.as_deref(), Some("preserve"));
    assert_eq!(original[1].files.as_deref().unwrap(), ["modern/**"]);
    assert_eq!(original[1].vapor, Some(true));

    let extended = document.compiler_entries_with_script();
    assert_eq!(extended.len(), 4);
    assert_eq!(extended[0].entry, original[0]);
    assert_eq!(extended[0].props_destructure, None);
    assert_eq!(extended[1].entry.files.as_deref().unwrap(), ["capture/**"]);
    assert_eq!(
        extended[1].props_destructure,
        Some(CompilerPropsDestructure::False)
    );
    assert_eq!(extended[2].entry, original[1]);
    assert_eq!(
        extended[2].props_destructure,
        Some(CompilerPropsDestructure::True)
    );
    assert_eq!(extended[3].entry.files.as_deref().unwrap(), ["error/**"]);
    assert_eq!(
        extended[3].props_destructure,
        Some(CompilerPropsDestructure::Error)
    );
}
