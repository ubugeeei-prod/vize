//! Name, value and element restrictions for static Vue attributes.
use crate::String;
use serde::{Deserialize, Deserializer, Serialize, de::Error};

/// One static attribute name or an ordered list of restrictions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum RestrictedStaticAttributes {
    /// One attribute name.
    One(String),
    /// Authored restrictions in first-match order.
    Many(Vec<RestrictedStaticAttribute>),
}

/// One name or object entry in the static attribute restriction list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum RestrictedStaticAttribute {
    /// A literal or slash-delimited regular expression.
    Name(String),
    /// A restriction with optional value, element and custom message.
    Spec(RestrictedStaticAttributeSpec),
}

impl<'de> Deserialize<'de> for RestrictedStaticAttribute {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        super::restricted_entries::entry(deserializer, Self::Name, Self::Spec)
    }
}

/// An attribute restriction with optional value, element and message.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RestrictedStaticAttributeSpec {
    /// Literal attribute name or slash-delimited pattern.
    pub key: String,
    /// Literal/pattern value, or true for a bare/name-valued boolean attribute.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<RestrictedStaticValue>,
    /// Literal/pattern authored element name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element: Option<String>,
    /// A project-specific message.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

/// The value predicate of a static attribute restriction.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum RestrictedStaticValue {
    /// Literal or slash-delimited value pattern.
    Pattern(String),
    /// Boolean true (false is not a supported restriction).
    Boolean(bool),
}

impl<'de> Deserialize<'de> for RestrictedStaticValue {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match serde_json::Value::deserialize(deserializer)? {
            serde_json::Value::String(value) => Ok(Self::Pattern(value.into())),
            serde_json::Value::Bool(true) => Ok(Self::Boolean(true)),
            _ => Err(D::Error::custom(
                "restricted static value must be a string or true",
            )),
        }
    }
}

impl RestrictedStaticAttributes {
    /// Every restriction, retaining first-match order and the name-only API.
    pub fn restrictions(&self) -> Vec<RestrictedStaticAttributeSpec> {
        let one = |key: &String| RestrictedStaticAttributeSpec {
            key: key.clone(),
            value: None,
            element: None,
            message: None,
        };
        match self {
            Self::One(key) => vec![one(key)],
            Self::Many(entries) => entries
                .iter()
                .map(|entry| match entry {
                    RestrictedStaticAttribute::Name(key) => one(key),
                    RestrictedStaticAttribute::Spec(spec) => spec.clone(),
                })
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::RestrictedStaticAttributes;
    use serde_json::json;

    #[test]
    fn object_entries_round_trip_and_invalid_shapes_are_rejected() {
        for options in [
            json!("legacy"),
            json!(["legacy", {"key":"type","value":"/^(date|month)$/","element":"input","message":"Use a picker."}]),
            json!([{"key":"disabled","value":true}]),
        ] {
            let parsed: RestrictedStaticAttributes =
                serde_json::from_value(options.clone()).unwrap();
            assert_eq!(serde_json::to_value(parsed).unwrap(), options);
        }
        for invalid in [
            json!([{"key":"type","value":false}]),
            json!([{"message":"No key"}]),
            json!([{"key":"type","unknown":1}]),
            json!([["type"]]),
            json!([{"key":null}]),
        ] {
            assert!(serde_json::from_value::<RestrictedStaticAttributes>(invalid).is_err());
        }
    }
}
