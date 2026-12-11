//! Fixed-seed hashing for the minifier's internal tables.
//!
//! `std`'s `RandomState` and `ahash`'s default keys are chosen per process, so
//! table layouts, probe lengths and the work they cost differed from run to
//! run for the same stylesheet. Fx hashing has no seed: the same input costs
//! the same everywhere, and it is cheaper than SipHash. No output depends on
//! these tables' iteration order.

use std::hash::BuildHasherDefault;

use rustc_hash::FxHasher;

pub(crate) type FixedState = BuildHasherDefault<FxHasher>;
pub(crate) type FixedHashMap<K, V> = std::collections::HashMap<K, V, FixedState>;
pub(crate) type FixedHashSet<T> = std::collections::HashSet<T, FixedState>;
