//! Read the package fields used by TypeScript configuration inheritance.
//! Preserve condition order here without changing serde_json's workspace-wide map.
use super::paths::strip_trailing_commas;
use super::strip_json_comments;
use crate::{String, ToCompactString};
use serde::{
    Deserialize, Deserializer,
    de::{MapAccess, SeqAccess, Visitor},
};
use std::{
    fmt,
    path::{Path, PathBuf},
};

/// Only the fields consumed by the extends resolver.
#[derive(Deserialize)]
pub struct ConfigPackage {
    pub(super) tsconfig: Option<serde_json::Value>,
    pub(super) exports: Option<Target>,
}

impl ConfigPackage {
    /// Parse the bytes observed by the host, including JSONC package manifests.
    pub fn parse(source: &str) -> serde_json::Result<Self> {
        let source = source.strip_prefix('\u{feff}').unwrap_or(source);
        serde_json::from_str(source)
            .or_else(|_| serde_json::from_str(&strip_trailing_commas(&strip_json_comments(source))))
    }

    /// For filesystem hosts that have already recorded the path observation.
    pub fn read(path: &Path) -> Option<Self> {
        Self::parse(&std::fs::read_to_string(path).ok()?).ok()
    }
}

/// A package export tree with object entries in declaration order.
pub enum Target {
    Path(String),
    Object(Vec<(String, Target)>),
    Array(Vec<Target>),
    Null,
    /// A boolean or number leaf. It never selects a path and never blocks fallback.
    Unsupported,
}

impl<'de> Deserialize<'de> for Target {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct OrderedTarget;
        impl<'de> Visitor<'de> for OrderedTarget {
            type Value = Target;
            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a package export target")
            }
            fn visit_str<E: serde::de::Error>(self, value: &str) -> Result<Target, E> {
                Ok(Target::Path(value.to_compact_string()))
            }
            fn visit_unit<E: serde::de::Error>(self) -> Result<Target, E> {
                Ok(Target::Null)
            }
            fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<Target, E> {
                Ok(Target::Unsupported)
            }
            fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<Target, E> {
                Ok(Target::Unsupported)
            }
            fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<Target, E> {
                Ok(Target::Unsupported)
            }
            fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<Target, E> {
                Ok(Target::Unsupported)
            }
            fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<Target, M::Error> {
                let mut entries: Vec<(String, Target)> = Vec::new();
                let mut positions = crate::FxHashMap::<String, usize>::default();
                // Like a JS object, a duplicate key keeps its first position
                // and takes the last value.
                while let Some((key, value)) = map.next_entry::<String, Target>()? {
                    if let Some(entry) = positions
                        .get(&key)
                        .and_then(|&index| entries.get_mut(index))
                    {
                        entry.1 = value;
                    } else {
                        positions.insert(key.clone(), entries.len());
                        entries.push((key, value));
                    }
                }
                Ok(Target::Object(entries))
            }
            fn visit_seq<S: SeqAccess<'de>>(self, mut sequence: S) -> Result<Target, S::Error> {
                let mut entries = Vec::new();
                while let Some(entry) = sequence.next_element()? {
                    entries.push(entry);
                }
                Ok(Target::Array(entries))
            }
        }
        deserializer.deserialize_any(OrderedTarget)
    }
}

pub enum Selection {
    Path(PathBuf),
    Excluded,
}

impl Target {
    /// Missing files permit fallback. An explicit null ends selection even
    /// inside a nested array or condition.
    pub fn select(
        &self,
        active: &impl Fn(&str) -> bool,
        probe: &mut impl FnMut(&str) -> Option<PathBuf>,
    ) -> Option<Selection> {
        match self {
            Self::Path(target) => probe(target).map(Selection::Path),
            Self::Null => Some(Selection::Excluded),
            Self::Unsupported => None,
            Self::Object(entries) => entries
                .iter()
                .filter(|(key, _)| key == "default" || active(key))
                .find_map(|(_, target)| target.select(active, probe)),
            Self::Array(targets) => targets
                .iter()
                .find_map(|target| target.select(active, probe)),
        }
    }
}
