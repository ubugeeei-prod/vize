//! Options for `vue/no-restricted-v-bind`.

use crate::String;
use serde::{Deserialize, Deserializer, Serialize, de::Error};

/// A single argument name or an ordered list of binding restrictions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum RestrictedVBind {
    /// A literal argument or a regular expression.
    One(String),
    /// The first match determines the message.
    Many(Vec<RestrictedVBindEntry>),
}

/// A bare argument, null for a spread, or a qualified restriction.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum RestrictedVBindEntry {
    Argument(Option<String>),
    Spec(RestrictedVBindSpec),
}

impl<'de> Deserialize<'de> for RestrictedVBindEntry {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = serde_json::Value::deserialize(deserializer)?;
        if value.is_object() {
            RestrictedVBindSpec::deserialize(value)
                .map(Self::Spec)
                .map_err(D::Error::custom)
        } else {
            Option::<String>::deserialize(value)
                .map(Self::Argument)
                .map_err(D::Error::custom)
        }
    }
}

/// A binding must match the argument, tag and every specified modifier.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RestrictedVBindSpec {
    /// Explicit null selects argumentless v-bind. A missing key is invalid.
    #[serde(deserialize_with = "Deserialize::deserialize")]
    pub argument: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Vec::is_empty",
        deserialize_with = "deserialize_modifiers"
    )]
    pub modifiers: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

/// The `v-bind` modifiers the config schema accepts.
const MODIFIERS: [&str; 4] = ["prop", "camel", "sync", "attr"];

fn deserialize_modifiers<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Vec<String>, D::Error> {
    let modifiers = Vec::<String>::deserialize(deserializer)?;
    if let Some(modifier) = modifiers
        .iter()
        .find(|modifier| !MODIFIERS.contains(&modifier.as_str()))
    {
        return Err(D::Error::custom(format_args!(
            "unsupported vue/no-restricted-v-bind modifier `{modifier}`"
        )));
    }
    Ok(modifiers)
}

impl RestrictedVBind {
    /// Expand bare entries without changing the order of restrictions.
    pub fn restrictions(&self) -> Vec<RestrictedVBindSpec> {
        let named = |argument| RestrictedVBindSpec {
            argument,
            ..Default::default()
        };
        match self {
            Self::One(name) => vec![named(Some(name.clone()))],
            Self::Many(entries) => entries
                .iter()
                .map(|entry| match entry {
                    RestrictedVBindEntry::Argument(argument) => named(argument.clone()),
                    RestrictedVBindEntry::Spec(spec) => spec.clone(),
                })
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{RestrictedVBind, RestrictedVBindSpec};

    #[test]
    fn unsupported_modifiers_are_rejected() {
        let spec = |modifiers| serde_json::json!({ "argument": "title", "modifiers": modifiers });
        let supported = spec(serde_json::json!(["prop", "camel", "sync", "attr"]));
        assert!(serde_json::from_value::<RestrictedVBind>(serde_json::json!([supported])).is_ok());
        let misspelled = spec(serde_json::json!(["prop", "prpo"]));
        assert_eq!(
            serde_json::from_value::<RestrictedVBindSpec>(misspelled.clone())
                .unwrap_err()
                .to_string(),
            "unsupported vue/no-restricted-v-bind modifier `prpo`"
        );
        assert!(
            serde_json::from_value::<RestrictedVBind>(serde_json::json!([misspelled])).is_err()
        );
    }
}
