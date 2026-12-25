//! Private diagnostic ownership until the last engine policy has run.

use super::LintDiagnostic;
use core::{fmt, ops::Index};
use vize_shared_lib::FxHashSet;

#[derive(Clone, Copy)]
enum Origin {
    Rule,
    Operational,
}

#[derive(Clone)]
pub(crate) struct Entry {
    diagnostic: LintDiagnostic,
    origin: Origin,
}

/// Ordinary passes keep their existing vector. Origin travels with a row once
/// a real operational emission requires it, never with a diagnostic value key.
#[derive(Clone)]
pub(crate) enum DiagnosticBatch {
    Plain(Vec<LintDiagnostic>),
    Tagged(Vec<Entry>),
}

impl Default for DiagnosticBatch {
    fn default() -> Self {
        Self::Plain(Vec::new())
    }
}

impl From<Vec<LintDiagnostic>> for DiagnosticBatch {
    fn from(diagnostics: Vec<LintDiagnostic>) -> Self {
        Self::Plain(diagnostics)
    }
}

impl DiagnosticBatch {
    /// Ordinals address the original same-owned emission vector, before any
    /// callback permutation. An unmarked public diagnostic remains a rule row.
    pub(crate) fn from_emissions(
        diagnostics: Vec<LintDiagnostic>,
        operational_ordinals: &[usize],
    ) -> Self {
        if operational_ordinals.is_empty() {
            return Self::Plain(diagnostics);
        }
        debug_assert!(
            operational_ordinals
                .iter()
                .all(|ordinal| *ordinal < diagnostics.len())
        );
        let operational: FxHashSet<_> = operational_ordinals.iter().copied().collect();
        Self::Tagged(
            diagnostics
                .into_iter()
                .enumerate()
                .map(|(ordinal, diagnostic)| Entry {
                    diagnostic,
                    origin: if operational.contains(&ordinal) {
                        Origin::Operational
                    } else {
                        Origin::Rule
                    },
                })
                .collect(),
        )
    }

    pub(crate) fn into_public(self) -> Vec<LintDiagnostic> {
        match self {
            Self::Plain(diagnostics) => diagnostics,
            Self::Tagged(entries) => entries.into_iter().map(|entry| entry.diagnostic).collect(),
        }
    }

    pub(crate) fn len(&self) -> usize {
        match self {
            Self::Plain(diagnostics) => diagnostics.len(),
            Self::Tagged(entries) => entries.len(),
        }
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub(crate) fn iter(&self) -> impl Iterator<Item = &LintDiagnostic> {
        let (plain, tagged) = match self {
            Self::Plain(diagnostics) => (Some(diagnostics.iter()), None),
            Self::Tagged(entries) => (None, Some(entries.iter())),
        };
        plain
            .into_iter()
            .flatten()
            .chain(tagged.into_iter().flatten().map(|entry| &entry.diagnostic))
    }

    pub(crate) fn iter_mut(&mut self) -> impl Iterator<Item = &mut LintDiagnostic> {
        let (plain, tagged) = match self {
            Self::Plain(diagnostics) => (Some(diagnostics.iter_mut()), None),
            Self::Tagged(entries) => (None, Some(entries.iter_mut())),
        };
        plain.into_iter().flatten().chain(
            tagged
                .into_iter()
                .flatten()
                .map(|entry| &mut entry.diagnostic),
        )
    }

    pub(crate) fn append(&mut self, other: Self) {
        if other.is_empty() {
            return;
        }
        if self.is_empty() {
            *self = other;
            return;
        }
        match other {
            Self::Plain(mut other) => match self {
                Self::Plain(diagnostics) => diagnostics.append(&mut other),
                Self::Tagged(entries) => entries.extend(other.into_iter().map(rule_entry)),
            },
            Self::Tagged(mut other) => match self {
                Self::Tagged(entries) => entries.append(&mut other),
                Self::Plain(diagnostics) => {
                    let mut entries: Vec<_> = std::mem::take(diagnostics)
                        .into_iter()
                        .map(rule_entry)
                        .collect();
                    entries.append(&mut other);
                    *self = Self::Tagged(entries);
                }
            },
        }
    }

    pub(crate) fn append_rules(&mut self, diagnostics: Vec<LintDiagnostic>) {
        self.append(Self::Plain(diagnostics));
    }

    /// Rule policy must not even observe an operational row: consulting a
    /// directive predicate can itself mark the directive as used.
    pub(crate) fn retain_rules(&mut self, mut keep: impl FnMut(&mut LintDiagnostic) -> bool) {
        match self {
            Self::Plain(diagnostics) => diagnostics.retain_mut(keep),
            Self::Tagged(entries) => entries.retain_mut(|entry| {
                matches!(entry.origin, Origin::Operational) || keep(&mut entry.diagnostic)
            }),
        }
    }

    pub(crate) fn map_rules(&mut self, mut map: impl FnMut(&mut LintDiagnostic)) {
        match self {
            Self::Plain(diagnostics) => diagnostics.iter_mut().for_each(map),
            Self::Tagged(entries) => {
                for entry in entries {
                    if matches!(entry.origin, Origin::Rule) {
                        map(&mut entry.diagnostic);
                    }
                }
            }
        }
    }

    /// Structural range/help/fix mappings preserve the attached origin.
    pub(crate) fn map_payloads(&mut self, map: impl FnMut(&mut LintDiagnostic)) {
        self.iter_mut().for_each(map);
    }

    pub(crate) fn sort_unstable_by_key<K: Ord>(
        &mut self,
        mut key: impl FnMut(&LintDiagnostic) -> K,
    ) {
        match self {
            Self::Plain(diagnostics) => diagnostics.sort_unstable_by_key(key),
            Self::Tagged(entries) => {
                entries.sort_unstable_by_key(|entry| key(&entry.diagnostic));
            }
        }
    }

    pub(crate) fn sort_by_key<K: Ord>(&mut self, mut key: impl FnMut(&LintDiagnostic) -> K) {
        match self {
            Self::Plain(diagnostics) => diagnostics.sort_by_key(key),
            Self::Tagged(entries) => entries.sort_by_key(|entry| key(&entry.diagnostic)),
        }
    }

    /// Callback keys address original emission positions, not current payload
    /// spelling/ranges. The complete entry follows the stable permutation.
    pub(crate) fn sort_by_emission_key<K: Ord>(&mut self, mut key: impl FnMut(usize) -> K) {
        *self = match std::mem::take(self) {
            Self::Plain(diagnostics) => Self::Plain(emission_order(diagnostics, &mut key)),
            Self::Tagged(entries) => Self::Tagged(emission_order(entries, &mut key)),
        };
    }
}

fn rule_entry(diagnostic: LintDiagnostic) -> Entry {
    Entry {
        diagnostic,
        origin: Origin::Rule,
    }
}

fn emission_order<T, K: Ord>(rows: Vec<T>, mut key: impl FnMut(usize) -> K) -> Vec<T> {
    let mut rows: Vec<_> = rows.into_iter().enumerate().collect();
    rows.sort_by_key(|(ordinal, _)| key(*ordinal));
    rows.into_iter().map(|(_, row)| row).collect()
}

impl Index<usize> for DiagnosticBatch {
    type Output = LintDiagnostic;

    fn index(&self, index: usize) -> &Self::Output {
        match self {
            Self::Plain(diagnostics) => Index::index(diagnostics, index),
            Self::Tagged(entries) => &Index::index(entries, index).diagnostic,
        }
    }
}

impl fmt::Debug for DiagnosticBatch {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.debug_list().entries(self.iter()).finish()
    }
}

#[cfg(test)]
mod tests;
