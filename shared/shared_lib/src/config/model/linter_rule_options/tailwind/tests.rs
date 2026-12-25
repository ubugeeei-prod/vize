use super::super::ConfigLintRuleOptions;
use super::{TailwindEntry, TailwindSettings, TailwindUnknownClassesOptions};

#[test]
fn entry_accepts_one_path_or_ordered_globs() {
    let options: ConfigLintRuleOptions = serde_json::from_str(
        r#"{ "tailwind": { "entry": { "apps/web/**": "apps/web/src/app.css", "**": "src/app.css" } } }"#,
    )
    .unwrap();
    assert_eq!(
        options.tailwind().settings,
        Some(TailwindSettings {
            entry: Some(TailwindEntry::Globs(vec![
                ("apps/web/**".into(), "apps/web/src/app.css".into()),
                ("**".into(), "src/app.css".into()),
            ])),
            callees: None,
        })
    );

    let options: ConfigLintRuleOptions = serde_json::from_str(
        r#"{ "tailwind": { "entry": "./src/app.css", "callees": ["cn"] },
             "ecosystem/tailwind-no-unknown-classes": { "ignore": ["^icon-"] } }"#,
    )
    .unwrap();
    let tailwind = options.tailwind();
    assert_eq!(
        tailwind.settings,
        Some(TailwindSettings {
            entry: Some(TailwindEntry::Path("./src/app.css".into())),
            callees: Some(vec!["cn".into()]),
        })
    );
    assert_eq!(
        tailwind.no_unknown_classes,
        Some(TailwindUnknownClassesOptions {
            ignore: vec!["^icon-".into()],
        })
    );
    assert!(!options.is_empty());
}

#[test]
fn a_later_layer_replaces_the_whole_settings_object() {
    let mut options: ConfigLintRuleOptions =
        serde_json::from_str(r#"{ "tailwind": { "entry": "a.css", "callees": ["cn"] } }"#).unwrap();
    let overlay: ConfigLintRuleOptions =
        serde_json::from_str(r#"{ "tailwind": { "entry": "b.css" } }"#).unwrap();
    options.merge_from(&overlay);
    assert_eq!(
        options.tailwind().settings,
        Some(TailwindSettings {
            entry: Some(TailwindEntry::Path("b.css".into())),
            callees: None,
        })
    );
}

#[test]
fn settings_round_trip_through_json() {
    let options: ConfigLintRuleOptions =
        serde_json::from_str(r#"{ "tailwind": { "entry": { "a/**": "a.css" } } }"#).unwrap();
    let json = serde_json::to_value(&options).unwrap();
    assert_eq!(
        json["tailwind"],
        serde_json::json!({ "entry": { "a/**": "a.css" } })
    );
    let back: ConfigLintRuleOptions = serde_json::from_value(json).unwrap();
    assert_eq!(back, options);
}

#[test]
fn rejects_unknown_fields_and_wrong_types() {
    for invalid in [
        r#"{ "tailwind": { "entries": "a.css" } }"#,
        r#"{ "tailwind": { "entry": 1 } }"#,
        r#"{ "tailwind": { "callees": "cn" } }"#,
        r#"{ "ecosystem/tailwind-no-unknown-classes": { "ignore": "x" } }"#,
    ] {
        assert!(
            serde_json::from_str::<ConfigLintRuleOptions>(invalid).is_err(),
            "accepted invalid option: {invalid}"
        );
    }
}

#[test]
fn the_formatter_width_reaches_entry_scoped_tailwind_options() {
    let document: crate::config::ConfigDocument = serde_json::from_str(
        r#"{ "formatter": { "printWidth": 120 },
             "entries": [{ "files": ["apps/web/**"],
                           "linter": { "tailwind": { "entry": "apps/web/src/app.css" } } }] }"#,
    )
    .unwrap();
    let plan = document.linter_plan_with_config_rule_options();
    assert!(plan.rule_options.is_empty());
    let resolved = plan.resolve_matching_entries(&[0]);
    let tailwind = resolved.rule_options.tailwind();
    assert_eq!(tailwind.formatter_print_width, Some(120));
    assert!(tailwind.settings.is_some());
    // The width is supplied by the host, never written back as an option.
    assert_eq!(
        serde_json::to_value(&resolved.rule_options).unwrap()["tailwind"],
        serde_json::json!({ "entry": "apps/web/src/app.css" })
    );
}
