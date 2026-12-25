use vize_shared_lib::id::NodeId;
use vize_shared_lib::{SmallVec, String};

use super::PatchAnalysis;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct StoredPatchAnalysis {
    flag: i32,
    dynamic_props: SmallVec<[String; 8]>,
}

impl StoredPatchAnalysis {
    pub(super) fn from_patch(facts: &PatchAnalysis) -> Self {
        Self {
            flag: facts.flag,
            dynamic_props: facts.dynamic_props.iter().cloned().collect(),
        }
    }
}

pub(in crate::targets::dom::artifact) struct PatchAnalysisTable {
    // Keep owner IDs ordered so every emitted VNode does not scan all earlier
    // facts. Small components still use the inline allocation.
    entries: SmallVec<[(NodeId, StoredPatchAnalysis); 16]>,
}

impl PatchAnalysisTable {
    pub(in crate::targets::dom::artifact) fn new() -> Self {
        Self {
            entries: SmallVec::new(),
        }
    }

    #[inline]
    pub(super) fn materialize(
        &mut self,
        owner: Option<NodeId>,
        facts: PatchAnalysis,
    ) -> PatchAnalysis {
        if let Some(owner) = owner {
            self.store(owner, &facts);
        }
        facts
    }

    fn store(&mut self, owner: NodeId, facts: &PatchAnalysis) {
        // Page order mints ascending ids and an owner materializes before its
        // children, so an entry nearly always goes last: write it in place.
        if self.entries.last().is_none_or(|(last, _)| *last < owner) {
            self.entries.push((
                owner,
                StoredPatchAnalysis {
                    flag: facts.flag,
                    dynamic_props: SmallVec::new(),
                },
            ));
            if !facts.dynamic_props.is_empty()
                && let Some((_, stored)) = self.entries.last_mut()
            {
                stored
                    .dynamic_props
                    .extend(facts.dynamic_props.iter().cloned());
            }
            return;
        }
        let stored = StoredPatchAnalysis::from_patch(facts);
        match self.entries.binary_search_by_key(&owner, |(id, _)| *id) {
            Ok(index) => {
                if let Some(entry) = self.entries.get_mut(index) {
                    entry.1 = stored;
                }
            }
            Err(index) => self.entries.insert(index, (owner, stored)),
        }
    }

    #[cfg(any(test, feature = "legacy-differential"))]
    pub(in crate::targets::dom::artifact) fn materialized_len(&self) -> usize {
        self.entries.len()
    }

    #[cfg(test)]
    pub(super) fn get(&self, owner: NodeId) -> Option<&StoredPatchAnalysis> {
        self.entries
            .binary_search_by_key(&owner, |(id, _)| *id)
            .ok()
            .map(|index| &self.entries[index].1)
    }

    #[cfg(test)]
    pub(super) fn len(&self) -> usize {
        self.materialized_len()
    }
}
