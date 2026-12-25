//! Internal editor publication order from actual template callback visits.

use super::LintContext;
use crate::diagnostic::LintDiagnostic;
use vize_shared_lib::{FxHashMap, SmallVec};

#[derive(Clone, Copy, Hash, PartialEq, Eq)]
pub(crate) enum CallbackSite {
    Template,
    Element(u32),
    Attributes(u32),
    Directive(u32, u32),
    Interpolation(u32),
    Conditional(u32),
    List(u32),
    Text(u32),
    Comment(u32),
    ExitElement(u32),
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct EmissionOrder {
    visit: usize,
    rule: usize,
    emission: usize,
}

/// The callback a finding was reported from.
#[derive(Clone, Copy)]
enum Current {
    None,
    /// Position in the visit log.
    Visit(usize),
    /// Position in the replay log.
    Replay(usize),
}

struct Emission {
    current: Current,
    rule: usize,
}

/// Every callback appends one site to a log. Only a file with findings pays
/// for matching replays to visits, once, when its order is resolved.
pub(super) struct CallbackOrder {
    visits: Vec<CallbackSite>,
    replays: Vec<CallbackSite>,
    emissions: Vec<Emission>,
    current: Current,
    rule: usize,
}

/// One reported site while the logs are matched.
#[derive(Default)]
struct SiteVisits {
    ordinals: SmallVec<[usize; 1]>,
    replayed: usize,
}

impl CallbackOrder {
    fn new() -> Self {
        Self {
            visits: Vec::new(),
            replays: Vec::new(),
            emissions: Vec::new(),
            current: Current::None,
            rule: usize::MAX,
        }
    }

    fn record(&mut self, site: CallbackSite) {
        self.current = Current::Visit(self.visits.len());
        self.visits.push(site);
        self.rule = usize::MAX;
    }

    fn replay(&mut self, site: CallbackSite) {
        self.current = Current::Replay(self.replays.len());
        self.replays.push(site);
        self.rule = usize::MAX;
    }

    fn emission(&mut self) {
        self.emissions.push(Emission {
            current: self.current,
            rule: self.rule,
        });
    }

    /// The visit each replay position a finding came from belongs to: the
    /// n-th replay of a site is its n-th visit.
    fn replayed_visits(&self) -> FxHashMap<usize, usize> {
        let mut sites = FxHashMap::<CallbackSite, SiteVisits>::default();
        let mut resolved = FxHashMap::default();
        for emission in &self.emissions {
            if let Current::Replay(position) = emission.current
                && let Some(site) = self.replays.get(position)
            {
                sites.entry(*site).or_default();
            }
        }
        if sites.is_empty() {
            return resolved;
        }
        for (ordinal, site) in self.visits.iter().enumerate() {
            if let Some(site) = sites.get_mut(site) {
                site.ordinals.push(ordinal);
            }
        }
        for (position, site) in self.replays.iter().enumerate() {
            if let Some(site) = sites.get_mut(site) {
                if let Some(ordinal) = site.ordinals.get(site.replayed) {
                    resolved.insert(position, *ordinal);
                }
                site.replayed += 1;
            }
        }
        resolved
    }

    fn resolve(self) -> Vec<EmissionOrder> {
        let replayed = self.replayed_visits();
        self.emissions
            .iter()
            .enumerate()
            .map(|(emission, row)| {
                let visit = match row.current {
                    Current::None => None,
                    Current::Visit(ordinal) => Some(ordinal),
                    Current::Replay(position) => replayed.get(&position).copied(),
                };
                EmissionOrder {
                    visit: visit.unwrap_or(usize::MAX),
                    // A callback without an original visit retains actual
                    // arrival order.
                    rule: visit.map_or(usize::MAX, |_| row.rule),
                    emission,
                }
            })
            .collect()
    }

    pub(super) fn finish_entries(self, entries: &mut crate::diagnostic::DiagnosticBatch) {
        debug_assert_eq!(entries.len(), self.emissions.len());
        let order = self.resolve();
        entries.sort_by_emission_key(|index| emission_order(&order, index));
    }

    pub(super) fn finish(self, diagnostics: Vec<LintDiagnostic>) -> Vec<LintDiagnostic> {
        debug_assert_eq!(diagnostics.len(), self.emissions.len());
        let order = self.resolve();
        let mut rows: Vec<_> = diagnostics
            .into_iter()
            .enumerate()
            .map(|(index, diagnostic)| (emission_order(&order, index), diagnostic))
            .collect();
        rows.sort_by_key(|(order, _)| *order);
        rows.into_iter().map(|(_, diagnostic)| diagnostic).collect()
    }
}

fn emission_order(order: &[EmissionOrder], index: usize) -> EmissionOrder {
    order.get(index).copied().unwrap_or(EmissionOrder {
        visit: usize::MAX,
        rule: usize::MAX,
        emission: index,
    })
}

impl LintContext<'_> {
    #[inline]
    pub(crate) fn callback_order_enabled(&self) -> bool {
        self.callback_order.is_some()
    }

    pub(crate) fn enable_callback_order(&mut self) {
        self.callback_order = Some(Box::new(CallbackOrder::new()));
    }

    #[inline]
    pub(crate) fn record_callback_site(&mut self, site: CallbackSite) {
        if let Some(order) = &mut self.callback_order {
            order.record(site);
        }
    }

    #[inline]
    pub(crate) fn replay_callback_site(&mut self, site: CallbackSite) {
        if let Some(order) = &mut self.callback_order {
            order.replay(site);
        }
    }

    pub(crate) fn clear_callback_site(&mut self) {
        if let Some(order) = &mut self.callback_order {
            order.current = Current::None;
            order.rule = usize::MAX;
        }
    }

    #[inline]
    pub(crate) fn set_callback_rule(&mut self, index: usize) {
        if let Some(order) = &mut self.callback_order {
            order.rule = index;
        }
    }

    #[inline]
    pub(super) fn record_emission(&mut self) {
        if let Some(order) = &mut self.callback_order {
            order.emission();
        }
    }
}
