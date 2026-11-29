//! Name lists every generated file of a project reads.

use std::{
    ops::Deref,
    sync::{Arc, OnceLock},
};

use vize_carton::{FxHashSet, String};

/// Lists at most this long are searched in place.
const LINEAR_SEARCH_LIMIT: usize = 8;

/// An immutable list of names shared by every file of a project.
///
/// A framework project declares one name or more per component, so copying,
/// sorting or hashing the list for each file grows with its square. Clones
/// share the list, and its lookup table is built once.
#[derive(Debug, Clone, Default)]
pub struct SharedNames(Option<Arc<Names>>);

#[derive(Debug)]
struct Names {
    list: Vec<String>,
    lookup: OnceLock<FxHashSet<String>>,
}

impl SharedNames {
    /// Whether the list has `name`.
    pub fn contains_name(&self, name: &str) -> bool {
        let Some(names) = &self.0 else {
            return false;
        };
        if names.list.len() <= LINEAR_SEARCH_LIMIT {
            return names.list.iter().any(|listed| listed.as_str() == name);
        }
        names
            .lookup
            .get_or_init(|| names.list.iter().cloned().collect())
            .contains(name)
    }

    /// Append `name`, leaving other clones unchanged.
    pub fn push(&mut self, name: String) {
        let mut list = self.to_vec();
        list.push(name);
        *self = list.into();
    }
}

impl Deref for SharedNames {
    type Target = [String];

    fn deref(&self) -> &[String] {
        self.0.as_ref().map_or(&[], |names| names.list.as_slice())
    }
}

impl From<Vec<String>> for SharedNames {
    fn from(list: Vec<String>) -> Self {
        Self((!list.is_empty()).then(|| {
            Arc::new(Names {
                list,
                lookup: OnceLock::new(),
            })
        }))
    }
}

impl FromIterator<String> for SharedNames {
    fn from_iter<I: IntoIterator<Item = String>>(names: I) -> Self {
        names.into_iter().collect::<Vec<_>>().into()
    }
}

impl PartialEq for SharedNames {
    fn eq(&self, other: &Self) -> bool {
        self[..] == other[..]
    }
}

impl<const N: usize> PartialEq<[&str; N]> for SharedNames {
    fn eq(&self, other: &[&str; N]) -> bool {
        self[..] == other[..]
    }
}

#[cfg(test)]
mod tests {
    use super::{LINEAR_SEARCH_LIMIT, SharedNames};
    use vize_carton::{String, cstr};

    #[test]
    fn lookup_matches_the_list_below_and_above_the_linear_limit() {
        for count in [0, 1, LINEAR_SEARCH_LIMIT, LINEAR_SEARCH_LIMIT + 1, 100] {
            let names: SharedNames = (0..count).map(|index| cstr!("Name{index}")).collect();
            assert_eq!(names.len(), count);
            for index in 0..count + 2 {
                assert_eq!(
                    names.contains_name(cstr!("Name{index}").as_str()),
                    index < count
                );
            }
        }
    }

    #[test]
    fn a_push_after_a_lookup_is_found_and_leaves_clones_unchanged() {
        let mut names: SharedNames = (0..20).map(|index| cstr!("Name{index}")).collect();
        assert!(!names.contains_name("Added"));
        let before = names.clone();
        names.push(String::from("Added"));
        assert!(names.contains_name("Added"));
        assert!(!before.contains_name("Added"));
        assert_eq!((names.len(), before.len()), (21, 20));
    }
}
