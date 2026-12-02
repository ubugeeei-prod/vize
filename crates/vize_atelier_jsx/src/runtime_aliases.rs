//! Private naming facts from the original scope graph, without source authority.

use oxc_semantic::Scoping;

mod source;
pub(crate) use source::lower_source_with_alias_candidates;

/// Only explicit overrides, independent of the parse arena and scope graph.
/// These current naming facts grant no native, cooked-text or callee authority.
#[derive(Default, Debug)]
pub(crate) struct RuntimeAliases {
    overrides: Vec<(String, String)>,
}

impl RuntimeAliases {
    /// Candidates pair distinct internal export keys with canonical local names.
    /// The caller supplies policy; this allocator does not classify exports.
    pub(crate) fn allocate(scoping: &Scoping, candidates: &[(&str, &str)]) -> Self {
        let mut aliases = Self::default();
        for (index, &(key, canonical)) in candidates.iter().enumerate() {
            let prior = || candidates.iter().take(index);
            if !reserved(scoping, canonical) && !prior().any(|(_, name)| *name == canonical) {
                continue;
            }
            for suffix in 1u64.. {
                let name = format!("{canonical}${suffix}");
                if !reserved(scoping, &name)
                    && !candidates.iter().any(|(_, canonical)| *canonical == name)
                    && !aliases.iter().any(|(_, chosen)| chosen == name)
                {
                    aliases.overrides.push((key.to_owned(), name));
                    break;
                }
            }
        }
        aliases
    }

    /// Return only an override; the caller retains its canonical default.
    pub(crate) fn lookup(&self, key: &str) -> Option<&str> {
        self.iter()
            .find_map(|(export, alias)| (export == key).then_some(alias))
    }

    pub(crate) fn iter(&self) -> impl ExactSizeIterator<Item = (&str, &str)> {
        self.overrides
            .iter()
            .map(|(key, alias)| (key.as_str(), alias.as_str()))
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.overrides.is_empty()
    }
}

fn reserved(scoping: &Scoping, name: &str) -> bool {
    scoping.symbol_names().any(|symbol| symbol == name)
        || scoping.root_unresolved_references().contains_key(name)
}

#[cfg(test)]
mod source_tests;
#[cfg(test)]
mod tests;
