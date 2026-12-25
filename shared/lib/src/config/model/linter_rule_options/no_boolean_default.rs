use serde::{Deserialize, Serialize};

/// Default-value policy for `script/no-boolean-default`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BooleanDefaultPolicy {
    /// Preserve Vue's implicit false default without an explicit default value.
    #[default]
    NoDefault,
    /// Also permit an authored false literal as the default value.
    DefaultFalse,
}

impl super::ConfigLintRuleOptions {
    /// Configured Boolean prop default policy; absence preserves the original rule.
    #[inline]
    pub fn no_boolean_default(&self) -> Option<BooleanDefaultPolicy> {
        self.no_boolean_default
    }
}

#[cfg(test)]
mod tests {
    use super::BooleanDefaultPolicy;
    use crate::config::ConfigLintRuleOptions;

    #[test]
    fn the_policy_is_optional_and_merges_without_changing_the_stable_shape() {
        let mut options = ConfigLintRuleOptions::default();
        assert!(options.is_empty());
        assert_eq!(options.no_boolean_default(), None);
        let before = serde_json::to_value(&options).unwrap();
        assert!(before.get("script/no-boolean-default").is_none());
        let enabled: ConfigLintRuleOptions =
            serde_json::from_str(r#"{"script/no-boolean-default":"default-false"}"#).unwrap();
        options.merge_from(&enabled);
        assert!(!options.is_empty());
        assert_eq!(
            options.no_boolean_default(),
            Some(BooleanDefaultPolicy::DefaultFalse)
        );
        options.merge_from(&ConfigLintRuleOptions::default());
        assert_eq!(
            options.no_boolean_default(),
            Some(BooleanDefaultPolicy::DefaultFalse)
        );
        let original: ConfigLintRuleOptions =
            serde_json::from_str(r#"{"script/no-boolean-default":"no-default"}"#).unwrap();
        options.merge_from(&original);
        assert_eq!(
            options.no_boolean_default(),
            Some(BooleanDefaultPolicy::NoDefault)
        );
    }

    #[test]
    fn rejects_unknown_policies_and_wrong_value_types() {
        for value in [
            "true",
            "false",
            "0",
            "{}",
            "[]",
            r#""allow-false""#,
            r#""DEFAULT-FALSE""#,
        ] {
            let source = crate::cstr!(r#"{{"script/no-boolean-default":{value}}}"#);
            assert!(
                serde_json::from_str::<ConfigLintRuleOptions>(&source).is_err(),
                "{source}"
            );
        }
    }
}
