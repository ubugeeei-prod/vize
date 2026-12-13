use super::super::ConfigLintRuleOptions;
use super::{TailwindClassPattern, TailwindClassRestriction, TailwindRestrictedClassesOptions};

#[test]
fn exact_names_patterns_and_messages_round_trip_and_later_layers_replace_the_whole_policy() {
    let mut options: ConfigLintRuleOptions = serde_json::from_str(r#"{
      "ecosystem/tailwind-no-restricted-classes": { "restrict": ["p-2", { "pattern": "^text-red-", "message": "Use a semantic color." }] }
    }"#).unwrap();
    assert_eq!(
        options.tailwind_restricted_classes(),
        Some(&TailwindRestrictedClassesOptions {
            restrict: vec![
                TailwindClassRestriction::Name("p-2".into()),
                TailwindClassRestriction::Pattern(TailwindClassPattern {
                    pattern: "^text-red-".into(),
                    message: Some("Use a semantic color.".into())
                }),
            ]
        })
    );
    assert!(!options.is_empty());
    let encoded = serde_json::to_value(&options).unwrap();
    assert_eq!(
        serde_json::from_value::<ConfigLintRuleOptions>(encoded).unwrap(),
        options
    );
    let overlay: ConfigLintRuleOptions = serde_json::from_str(
        r#"{
      "ecosystem/tailwind-no-restricted-classes": { "restrict": [] }
    }"#,
    )
    .unwrap();
    options.merge_from(&overlay);
    assert_eq!(
        options.tailwind_restricted_classes(),
        Some(&TailwindRestrictedClassesOptions { restrict: vec![] })
    );
}

#[test]
fn restriction_types_and_unknown_fields_are_rejected() {
    for invalid in [
        r#"{ "restrict": "p-2" }"#,
        r#"{ "restrict": [3] }"#,
        r#"{ "restrict": [{ "message": "missing pattern" }] }"#,
        r#"{ "restrict": [{ "pattern": "x", "extra": true }] }"#,
        r#"{ "restricted": [] }"#,
    ] {
        assert!(
            serde_json::from_str::<TailwindRestrictedClassesOptions>(invalid).is_err(),
            "{invalid}"
        );
    }
}
