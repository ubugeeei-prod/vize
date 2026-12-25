use serde::{Deserialize, Deserializer, Serialize};

/// `vue/next-tick-style`: how the code after a `nextTick` update is written.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum NextTickStyleOption {
    /// Await or chain the returned Promise. The eslint-plugin-vue default.
    #[default]
    Promise,
    /// Pass the continuation as the only argument.
    Callback,
}

/// Reject `null` as the config runtime does; an absent key keeps the default.
pub(super) fn present<'de, D>(deserializer: D) -> Result<Option<NextTickStyleOption>, D::Error>
where
    D: Deserializer<'de>,
{
    NextTickStyleOption::deserialize(deserializer).map(Some)
}

impl super::ConfigLintRuleOptions {
    /// Configured style for `vue/next-tick-style`.
    pub fn next_tick_style(&self) -> Option<NextTickStyleOption> {
        self.next_tick_style
    }
}

#[cfg(test)]
mod tests {
    use super::NextTickStyleOption;
    use crate::config::ConfigLintRuleOptions;

    fn parse(json: &str) -> Result<ConfigLintRuleOptions, serde_json::Error> {
        serde_json::from_str(json)
    }

    #[test]
    fn the_style_validates_and_merges() {
        let mut options = parse(r#"{"vue/next-tick-style":"callback"}"#).unwrap();
        assert!(!options.is_empty());
        assert_eq!(
            options.next_tick_style(),
            Some(NextTickStyleOption::Callback)
        );

        options.merge_from(&ConfigLintRuleOptions::default());
        assert_eq!(
            options.next_tick_style(),
            Some(NextTickStyleOption::Callback)
        );
        options.merge_from(&parse(r#"{"vue/next-tick-style":"promise"}"#).unwrap());
        assert_eq!(
            options.next_tick_style(),
            Some(NextTickStyleOption::Promise)
        );
        assert_eq!(
            serde_json::to_value(&options).unwrap()["vue/next-tick-style"],
            "promise"
        );
    }

    #[test]
    fn an_absent_style_is_unset_and_other_values_are_rejected() {
        let absent = parse("{}").unwrap();
        assert_eq!(absent.next_tick_style(), None);
        assert!(absent.is_empty());

        for invalid in [
            "null",
            r#""sometimes""#,
            r#""Callback""#,
            "{}",
            r#"["callback"]"#,
        ] {
            let json = crate::cstr!(r#"{{"vue/next-tick-style":{invalid}}}"#);
            assert!(parse(&json).is_err(), "{invalid}");
        }
    }
}
