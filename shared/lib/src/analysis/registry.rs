//! Group descriptors, the producer registry, and the stratification check.

use alloc::boxed::Box;
use core::any::Any;

use super::view::AnalysisView;
use super::{AnalysisProducer, AnalysisTable, Demand};
use crate::pass::{AnalysisId, MAX_ANALYSES};

/// One fact group as const data — what the stratification check reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct GroupDesc {
    /// The group's identity.
    pub id: AnalysisId,
    /// The group's stable name.
    pub name: &'static str,
    /// The group's stratum.
    pub stratum: u8,
    /// The groups the group's producer reads.
    pub depends: Demand,
}

/// Why a set of group descriptors is not a valid registry.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum StrataError {
    /// Two registered groups share an id.
    DuplicateId { id: AnalysisId },
    /// A group depends on a group no registered producer computes.
    UnregisteredDependency {
        group: AnalysisId,
        dependency: AnalysisId,
    },
    /// A group depends on a group in its own or a higher stratum — the only
    /// way a demand cycle could be written, so it is rejected outright.
    NotStrictlyLower {
        group: AnalysisId,
        dependency: AnalysisId,
    },
}

/// The stratification check: every dependency is registered and sits in a
/// strictly lower stratum, and no id is registered twice.
///
/// A `const fn`, so [`AnalysisRegistry::new`] runs it at compile time; exposed
/// on its own so the exact error of a rejected set can be asserted.
///
/// # Errors
///
/// The first violation in registration order.
pub const fn check_strata(groups: &[GroupDesc]) -> Result<(), StrataError> {
    let mut i = 0;
    while let Some((earlier, [group, ..])) = groups.split_at_checked(i) {
        let group = *group;
        let mut seen = earlier;
        while let [previous, tail @ ..] = seen {
            if previous.id.index() == group.id.index() {
                return Err(StrataError::DuplicateId { id: group.id });
            }
            seen = tail;
        }
        let mut index = 0;
        while index < MAX_ANALYSES {
            let dependency = AnalysisId::new(index);
            if group.depends.contains(dependency) {
                match stratum_of(groups, dependency) {
                    None => {
                        return Err(StrataError::UnregisteredDependency {
                            group: group.id,
                            dependency,
                        });
                    }
                    Some(stratum) if stratum >= group.stratum => {
                        return Err(StrataError::NotStrictlyLower {
                            group: group.id,
                            dependency,
                        });
                    }
                    Some(_) => {}
                }
            }
            index += 1;
        }
        i += 1;
    }
    Ok(())
}

const fn stratum_of(groups: &[GroupDesc], id: AnalysisId) -> Option<u8> {
    let mut rest = groups;
    while let [group, tail @ ..] = rest {
        if group.id.index() == id.index() {
            return Some(group.stratum);
        }
        rest = tail;
    }
    None
}

/// A table with its group type erased, as the manager stores it.
pub(crate) type ErasedTable = Box<dyn Any + Send + Sync>;

/// A registered producer: its group's descriptor and how to run it over an
/// artifact of type `A`. Dispatch is one function pointer per group per
/// artifact — per pipeline, never per node (guardrail 1).
pub struct ProducerEntry<A: ?Sized> {
    /// The group this entry computes.
    pub desc: GroupDesc,
    pub(crate) run: fn(&A, &AnalysisView<'_>) -> ErasedTable,
    /// Exact equality of two of this group's tables (P4-1b verify mode).
    pub(crate) eq: fn(&(dyn Any + Send + Sync), &(dyn Any + Send + Sync)) -> bool,
}

impl<A: ?Sized> Clone for ProducerEntry<A> {
    fn clone(&self) -> Self {
        *self
    }
}

impl<A: ?Sized> Copy for ProducerEntry<A> {}

impl<A: ?Sized> core::fmt::Debug for ProducerEntry<A> {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.debug_struct("ProducerEntry")
            .field("desc", &self.desc)
            .finish_non_exhaustive()
    }
}

impl<A: ?Sized> ProducerEntry<A> {
    /// The entry for group `G`'s producer.
    #[must_use]
    pub const fn of<G: AnalysisProducer<A>>() -> Self {
        Self {
            desc: G::DESC,
            run: run_erased::<A, G>,
            eq: eq_erased::<A, G>,
        }
    }
}

fn run_erased<A: ?Sized, G: AnalysisProducer<A>>(
    artifact: &A,
    inputs: &AnalysisView<'_>,
) -> ErasedTable {
    Box::new(G::produce(artifact, inputs))
}

fn eq_erased<A: ?Sized, G: AnalysisProducer<A>>(
    left: &(dyn Any + Send + Sync),
    right: &(dyn Any + Send + Sync),
) -> bool {
    match (
        left.downcast_ref::<AnalysisTable<G>>(),
        right.downcast_ref::<AnalysisTable<G>>(),
    ) {
        (Some(left), Some(right)) => left == right,
        _ => false,
    }
}

/// Every producer a manager may run over artifacts of type `A`, checked for
/// stratification when the registry is built.
///
/// Build it as a `const` item: [`AnalysisRegistry::new`] panics on a violation,
/// and a panic in `const` evaluation is a compile error. A group that
/// depends on a group of its own stratum does not compile:
///
/// ```compile_fail,E0080
/// use vize_shared_lib::analysis::{Demand, Analysis, AnalysisProducer, AnalysisRegistry, AnalysisTable, AnalysisView, ProducerEntry};
/// use vize_shared_lib::pass::AnalysisId;
///
/// struct Scopes;
/// impl Analysis for Scopes {
///     const ID: AnalysisId = AnalysisId::new(0);
///     const NAME: &'static str = "scopes";
///     const STRATUM: u8 = 1;
///     const DEPENDS: Demand = Demand::NONE;
///     type Key = u32;
///     type Value = u32;
/// }
/// struct Bindings;
/// impl Analysis for Bindings {
///     const ID: AnalysisId = AnalysisId::new(1);
///     const NAME: &'static str = "bindings";
///     const STRATUM: u8 = 1; // same stratum as its dependency
///     const DEPENDS: Demand = Demand::NONE.with(Scopes::ID);
///     type Key = u32;
///     type Value = u32;
/// }
/// impl AnalysisProducer<str> for Scopes {
///     fn produce(_: &str, _: &AnalysisView<'_>) -> AnalysisTable<Self> { AnalysisTable::default() }
/// }
/// impl AnalysisProducer<str> for Bindings {
///     fn produce(_: &str, _: &AnalysisView<'_>) -> AnalysisTable<Self> { AnalysisTable::default() }
/// }
/// const REGISTRY: AnalysisRegistry<str> =
///     AnalysisRegistry::new(&[ProducerEntry::of::<Scopes>(), ProducerEntry::of::<Bindings>()]);
/// ```
///
/// Nor does the other half of a would-be cycle — a group reading a group in a
/// higher stratum:
///
/// ```compile_fail,E0080
/// use vize_shared_lib::analysis::{Demand, Analysis, AnalysisProducer, AnalysisRegistry, AnalysisTable, AnalysisView, ProducerEntry};
/// use vize_shared_lib::pass::AnalysisId;
///
/// struct Low;
/// impl Analysis for Low {
///     const ID: AnalysisId = AnalysisId::new(0);
///     const NAME: &'static str = "low";
///     const STRATUM: u8 = 0;
///     const DEPENDS: Demand = Demand::NONE.with(AnalysisId::new(1)); // reads High
///     type Key = u32;
///     type Value = u32;
/// }
/// struct High;
/// impl Analysis for High {
///     const ID: AnalysisId = AnalysisId::new(1);
///     const NAME: &'static str = "high";
///     const STRATUM: u8 = 1;
///     const DEPENDS: Demand = Demand::NONE.with(Low::ID);
///     type Key = u32;
///     type Value = u32;
/// }
/// impl AnalysisProducer<str> for Low {
///     fn produce(_: &str, _: &AnalysisView<'_>) -> AnalysisTable<Self> { AnalysisTable::default() }
/// }
/// impl AnalysisProducer<str> for High {
///     fn produce(_: &str, _: &AnalysisView<'_>) -> AnalysisTable<Self> { AnalysisTable::default() }
/// }
/// const REGISTRY: AnalysisRegistry<str> =
///     AnalysisRegistry::new(&[ProducerEntry::of::<Low>(), ProducerEntry::of::<High>()]);
/// ```
pub struct AnalysisRegistry<A: ?Sized + 'static> {
    producers: &'static [ProducerEntry<A>],
}

impl<A: ?Sized + 'static> AnalysisRegistry<A> {
    /// A registry over `producers`.
    ///
    /// # Panics
    ///
    /// On any [`StrataError`] — a compile error when evaluated in a `const`
    /// item, which is how registries are meant to be built.
    #[must_use]
    pub const fn new(producers: &'static [ProducerEntry<A>]) -> Self {
        assert!(
            producers.len() <= MAX_ANALYSES as usize,
            "a registry holds at most MAX_ANALYSES groups"
        );
        let mut descs = [GroupDesc {
            id: AnalysisId::new(0),
            name: "",
            stratum: 0,
            depends: Demand::NONE,
        }; MAX_ANALYSES as usize];
        let mut slots: &mut [GroupDesc] = &mut descs;
        let mut entries = producers;
        while let ([slot, slots_tail @ ..], [entry, entries_tail @ ..]) = (slots, entries) {
            *slot = entry.desc;
            slots = slots_tail;
            entries = entries_tail;
        }
        let registered = match descs.split_at_checked(producers.len()) {
            Some((registered, _)) => registered,
            None => &descs,
        };
        // Compile-time checks: a registry is built in a `const` item, where
        // a failed assertion is a build error naming the violation.
        let strata = check_strata(registered);
        assert!(
            !matches!(strata, Err(StrataError::DuplicateId { .. })),
            "fact registry: two producers register the same group id"
        );
        assert!(
            !matches!(strata, Err(StrataError::UnregisteredDependency { .. })),
            "fact registry: a group depends on a group no producer computes"
        );
        assert!(
            !matches!(strata, Err(StrataError::NotStrictlyLower { .. })),
            "fact registry: a group depends on a group in its own or a higher stratum \
             (a demand cycle is unrepresentable)"
        );
        Self { producers }
    }

    /// The registered producers, in registration order.
    #[must_use]
    pub const fn producers(&self) -> &'static [ProducerEntry<A>] {
        self.producers
    }

    /// The registered entry for `id`.
    #[must_use]
    pub fn entry(&self, id: AnalysisId) -> Option<&'static ProducerEntry<A>> {
        self.producers.iter().find(|entry| entry.desc.id == id)
    }

    /// Every registered group.
    #[must_use]
    pub fn registered(&self) -> Demand {
        self.producers
            .iter()
            .fold(Demand::NONE, |set, entry| set.with(entry.desc.id))
    }

    /// `demand` plus everything it transitively depends on. Groups outside
    /// the registry stay in the result so the caller can report them.
    #[must_use]
    pub fn closure(&self, demand: Demand) -> Demand {
        let mut closed = demand;
        loop {
            let next = closed.iter().fold(closed, |set, id| match self.entry(id) {
                Some(entry) => set.union(entry.desc.depends),
                None => set,
            });
            if next == closed {
                return closed;
            }
            closed = next;
        }
    }
}
