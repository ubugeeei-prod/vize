//! Private naming facts from the original scope graph, without source authority.

use oxc_semantic::Scoping;
use vize_l0::{String, cstr};
use vize_l4::targets::dom::artifact::{DomEmitAliases, DomHelperAlias, SlotProbeAliases};

mod source;
pub(crate) use source::{lower_source_for_emit, lower_source_with_alias_candidates};

const SLOT_PROBE_KEY: &str = "@private-slot-probe";
pub(crate) const CANONICAL_CANDIDATES: &[(&str, &str)] = &[
    ("resolveComponent", "_resolveComponent"),
    ("Fragment", "_Fragment"),
    ("createVNode", "_createVNode"),
    ("isVNode", "_isVNode"),
    (SLOT_PROBE_KEY, "_isSlot"),
];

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
                let name = cstr!("{canonical}${suffix}");
                if !reserved(scoping, &name)
                    && !candidates.iter().any(|(_, canonical)| *canonical == name)
                    && !aliases.iter().any(|(_, chosen)| chosen == name)
                    && !vize_l4::targets::dom::artifact::canonical_dom_helpers()
                        .any(|(_, fixed)| fixed == name)
                {
                    aliases.overrides.push((String::from(key), name));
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

    pub(crate) fn helper_overrides(&self) -> Vec<DomHelperAlias<'_>> {
        if self.is_empty() {
            return Vec::new();
        }
        self.iter()
            .filter(|(export, _)| *export != SLOT_PROBE_KEY)
            .map(|(export, alias)| DomHelperAlias { export, alias })
            .collect()
    }

    pub(crate) fn emit_aliases<'s>(
        &'s self,
        helpers: &'s [DomHelperAlias<'s>],
    ) -> DomEmitAliases<'s> {
        DomEmitAliases {
            helpers,
            slot_probe: (self.lookup(SLOT_PROBE_KEY).is_some() || self.lookup("isVNode").is_some())
                .then(|| SlotProbeAliases {
                    is_slot: self.lookup(SLOT_PROBE_KEY).unwrap_or("_isSlot"),
                    is_vnode: self.lookup("isVNode").unwrap_or("_isVNode"),
                }),
        }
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
