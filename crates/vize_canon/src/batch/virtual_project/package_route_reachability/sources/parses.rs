//! Bounded syntax facts keyed by the exact bytes just read and full grammar.
//!
//! No paths, filesystem outcomes, route results, or resolved edges are cached.

use super::Occurrences;
use oxc_span::SourceType;
use std::sync::{Arc, Mutex};
use vize_carton::{FxHashMap, FxHashSet, String};

const MAX_ENTRIES: usize = 4_096;
const MAX_SOURCE_BYTES: usize = 8 * 1024 * 1024;
const MAX_FACT_BYTES: usize = 8 * 1024 * 1024;

#[derive(Default)]
struct State {
    grammars: FxHashMap<SourceType, FxHashMap<String, Occurrences>>,
    entries: usize,
    source_bytes: usize,
    fact_bytes: usize,
    #[cfg(test)]
    parses: usize,
    #[cfg(test)]
    hits: usize,
}

impl State {
    fn cached(&mut self, source: &str, grammar: SourceType) -> Option<Occurrences> {
        let cached = self
            .grammars
            .get(&grammar)
            .and_then(|sources| sources.get(source))
            .cloned();
        #[cfg(test)]
        if cached.is_some() {
            self.hits += 1;
        }
        cached
    }
}

/// Owned by one route discovery and its synchronous parallel source reads.
/// The public source container owns its loading state, without a cache lifetime
/// parameter; each fresh scan carries a handle and drops it before returning.
#[derive(Clone, Default)]
#[expect(
    clippy::disallowed_types,
    reason = "owned reachability sources carry one discovery cache into parallel reads"
)]
pub(crate) struct ReachabilityParses {
    state: Arc<Mutex<State>>,
}

impl ReachabilityParses {
    pub(super) fn collect(&self, source: &str, grammar: SourceType) -> Occurrences {
        // Such a key can never have been retained; preserve plain parsing.
        if source.len() > MAX_SOURCE_BYTES {
            #[cfg(test)]
            {
                self.state
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .parses += 1;
            }
            return parse(source, grammar);
        }
        let may_retain = {
            let mut state = self
                .state
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let cached = state.cached(source, grammar);
            if let Some(cached) = cached {
                return cached;
            }
            #[cfg(test)]
            {
                state.parses += 1;
            }
            state.entries < MAX_ENTRIES
                && state.source_bytes.saturating_add(source.len()) <= MAX_SOURCE_BYTES
        };
        // Parsing stays outside the lock: a frontier still parses independent
        // sources in parallel, including when the retention budget is full.
        let parsed = parse(source, grammar);
        if !may_retain {
            return parsed;
        }
        let fact_bytes = parsed.iter().fold(
            std::mem::size_of_val(parsed.as_ref()),
            |bytes, (specifier, _)| bytes.saturating_add(specifier.capacity()),
        );
        if fact_bytes > MAX_FACT_BYTES {
            return parsed;
        }
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        // Another worker can finish these same bytes while this one parses.
        if let Some(cached) = state
            .grammars
            .get(&grammar)
            .and_then(|sources| sources.get(source))
        {
            return cached.clone();
        }
        if state.entries < MAX_ENTRIES
            && state.source_bytes.saturating_add(source.len()) <= MAX_SOURCE_BYTES
            && state.fact_bytes.saturating_add(fact_bytes) <= MAX_FACT_BYTES
        {
            state.entries += 1;
            state.source_bytes += source.len();
            state.fact_bytes += fact_bytes;
            state
                .grammars
                .entry(grammar)
                .or_default()
                .insert(String::from(source), parsed.clone());
        }
        parsed
    }
}

pub(super) fn parse(source: &str, grammar: SourceType) -> Occurrences {
    let mut seen = FxHashSet::default();
    crate::batch::ImportRewriter::new()
        .collect_all_specifier_occurrences(source, grammar)
        .into_iter()
        .filter(|occurrence| seen.insert(occurrence.clone()))
        .collect()
}

#[cfg(test)]
mod tests;
