//! Share failed computed property names across overlapping type-argument probes.
//!
//! Distinct expression type-argument openers can each descend into the same
//! remaining computed key (as in a type literal `{ [x]: T }`) and fail there
//! again. Upstream's per-opener caches (`ts::type_arguments`) cannot share that
//! work, because the openers differ. A failure is reused only inside a reversible
//! expression type-argument probe, after upstream has allocated its lookahead
//! cache for pathological nesting. It never substitutes a result in a committed
//! parse; successes are never memoized.
//!
//! The key holds the complete grammar and lexer state, and the size or revision
//! of every table that survives a rewind. A key which writes any of them is not
//! stored, including upstream's failure caches. Those caches are not part of the
//! key: like upstream, sharing relies on a failure at one position and grammar
//! context being independent of when it is reached. Reuse replays the failure's
//! end state (token, trivia, node-ID count and fatal error) before the owning
//! probe rewinds. Outside that cache the only hooks are one branch per computed
//! key and one per `import()` or `import.meta`.

use std::hash::{Hash, Hasher};

use oxc_allocator::{Dummy, GetAllocator};
use oxc_ast::ast::Expression;
use rustc_hash::FxHashMap;

use crate::{
    Context, ParserConfig, ParserImpl,
    config::LexerConfig,
    diagnostics::ParserDiagnostic,
    lexer::{AppendedTrivia, SpeculativeTrivia, Token},
    ts::TypeArgumentLookaheadRevision,
};

/// Tables that survive a rewind, and other state a key reads.
#[derive(Clone, Copy, PartialEq, Eq)]
struct Effects {
    /// [`FailedSubproblems::module_records`].
    module_records: u64,
    /// Sharing starts only while both are empty, so equal sizes mean equal tables.
    cover_initialized_name: usize,
    trailing_commas: usize,
    cover_elements: usize,
    cover_parenthesized: usize,
    /// Keys read only whether it is zero, and restore it.
    in_cover: bool,
    mentions_await: bool,
    encountered_await_identifier: bool,
    potential_await_reparse: usize,
    /// Insert-only: its size is its revision.
    not_parenthesized_arrow: usize,
    has_module_syntax: bool,
    script_errors: usize,
    module_errors: usize,
    has_legacy_literals: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct FailedSubproblemKey {
    token: Token,
    lexer_offset: u32,
    previous_token_end: u32,
    context: Context,
    effects: Effects,
    trivia: SpeculativeTrivia,
    lexer_errors: usize,
}

/// Hash only the position and grammar context: equality checks the rest.
impl Hash for FailedSubproblemKey {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.token.start().hash(state);
        self.lexer_offset.hash(state);
        self.context.hash(state);
    }
}

struct FailedSubproblem<'a> {
    error: ParserDiagnostic<'a>,
    token: Token,
    previous_token_end: u32,
    trivia: SpeculativeTrivia,
    appended_trivia: AppendedTrivia,
    node_ids: usize,
}

/// Lives in upstream's lazily boxed lookahead cache, so ordinary parses neither
/// allocate it nor change the parser's layout.
#[derive(Default)]
pub struct FailedSubproblems<'a> {
    /// Expression module records, which rewinds do not undo.
    module_records: u64,
    entries: FxHashMap<FailedSubproblemKey, FailedSubproblem<'a>>,
    /// Entry states of the attempts in progress, innermost last.
    pending: Vec<PendingSubproblem>,
}

struct PendingSubproblem {
    key: FailedSubproblemKey,
    type_arguments: Option<TypeArgumentLookaheadRevision>,
    cover_depth: u32,
    node_ids: usize,
}

impl FailedSubproblems<'_> {
    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.entries.len()
    }
}

#[cfg(test)]
thread_local! {
    /// Test-only baseline switch and counters: (disabled, visits, reuses).
    pub(crate) static SHARING: std::cell::Cell<(bool, usize, usize)> =
        const { std::cell::Cell::new((false, 0, 0)) };
}

impl<'a, C: ParserConfig> ParserImpl<'a, C> {
    /// Record `import()` or `import.meta`. Free until sharing can start.
    #[inline]
    pub(crate) fn note_module_record_write(&mut self) {
        if let Some(cache) = self.state.type_argument_lookahead.as_deref_mut() {
            cache.shared.module_records += 1;
        }
    }

    fn speculative_effects(&self) -> Effects {
        let state = &self.state;
        Effects {
            module_records: state
                .type_argument_lookahead
                .as_deref()
                .map_or(0, |cache| cache.shared.module_records),
            cover_initialized_name: state.cover_initialized_name.len(),
            trailing_commas: state.trailing_commas.len(),
            cover_elements: state.cover_elements.len(),
            cover_parenthesized: state.cover_parenthesized.len(),
            in_cover: state.cover_depth > 0,
            mentions_await: state.mentions_await,
            encountered_await_identifier: state.encountered_await_identifier,
            potential_await_reparse: state.potential_await_reparse.len(),
            not_parenthesized_arrow: state.not_parenthesized_arrow.len(),
            has_module_syntax: self.module_record_builder.has_module_syntax(),
            script_errors: self.deferred_script_errors.len(),
            module_errors: self.lexer.deferred_module_errors.len(),
            has_legacy_literals: self.lexer.has_legacy_literals,
        }
    }

    fn type_argument_lookahead_revision(&self) -> Option<TypeArgumentLookaheadRevision> {
        self.state.type_argument_lookahead.as_deref().map(|cache| cache.revision())
    }

    /// The expression of a computed key, reached only once upstream has allocated its
    /// type-argument lookahead.
    #[inline(never)]
    pub(crate) fn parse_shared_computed_property_name(&mut self) -> Expression<'a> {
        self.share_failed_subproblem(Self::parse_assignment_expression_or_higher)
    }

    /// The frame stays small: nested attempts keep their entry state in the cache.
    pub(crate) fn share_failed_subproblem<T: Dummy<'a>>(
        &mut self,
        parse: impl FnOnce(&mut Self) -> T,
    ) -> T {
        // Token collection, markup grammars and committed parses keep the plain path.
        // Pending cover tables would need their contents in the key.
        if C::MARKUP
            || self.lexer.config.tokens()
            || self.state.type_argument_depth == 0
            || self.fatal_error.is_some()
            || self.state.type_argument_lookahead.is_none()
            || !self.state.cover_initialized_name.is_empty()
            || !self.state.trailing_commas.is_empty()
        {
            return parse(self);
        }
        #[cfg(test)]
        {
            let (disabled, visits, reuses) = SHARING.get();
            SHARING.set((disabled, visits + 1, reuses));
            if disabled {
                return parse(self);
            }
        }
        if self.reuse_failed_subproblem() {
            return Dummy::dummy(self.allocator());
        }
        let value = parse(self);
        self.finish_failed_subproblem();
        value
    }

    /// Replay a stored failure, or record the entry state of a fresh attempt.
    #[inline(never)]
    fn reuse_failed_subproblem(&mut self) -> bool {
        let key = FailedSubproblemKey {
            token: self.token,
            lexer_offset: self.lexer.speculative_offset(),
            previous_token_end: self.prev_token_end,
            context: self.ctx,
            effects: self.speculative_effects(),
            trivia: self.lexer.trivia_builder.speculative_state(),
            lexer_errors: self.lexer.errors.len(),
        };
        let type_arguments = self.type_argument_lookahead_revision();
        let Some(cache) = self.state.type_argument_lookahead.as_deref_mut() else {
            unreachable!("sharing starts only with upstream's lookahead cache")
        };
        let Some(failed) = cache.shared.entries.get(&key) else {
            cache.shared.pending.push(PendingSubproblem {
                key,
                type_arguments,
                cover_depth: self.state.cover_depth,
                node_ids: self.ast.next_node_id_index(),
            });
            return false;
        };
        let error = failed.error.clone();
        self.token = failed.token;
        self.prev_token_end = failed.previous_token_end;
        self.lexer.trivia_builder.replay(&failed.appended_trivia, failed.trivia);
        self.ast.skip_node_ids(failed.node_ids);
        // Moves the lexer to the end, as the original failure did.
        self.set_fatal_error(error);
        #[cfg(test)]
        {
            let (disabled, visits, reuses) = SHARING.get();
            SHARING.set((disabled, visits, reuses + 1));
        }
        true
    }

    /// Store the attempt recorded by `reuse_failed_subproblem` if it failed without
    /// writing state that survives a rewind.
    #[inline(never)]
    fn finish_failed_subproblem(&mut self) {
        let type_arguments = self.type_argument_lookahead_revision();
        let effects = self.speculative_effects();
        let Some(cache) = self.state.type_argument_lookahead.as_deref_mut() else {
            unreachable!("upstream's lookahead cache is never dropped while parsing")
        };
        let pending = cache.shared.pending.pop().expect("attempts are nested");
        let key = pending.key;
        if let Some(fatal) = &self.fatal_error
            && key.context == self.ctx
            && pending.cover_depth == self.state.cover_depth
            && self.lexer.speculative_offset() as usize == self.source_text.len()
            && key.effects == effects
            && pending.type_arguments == type_arguments
            // Recoverable lexer errors after the entry are not replayed: they are read only
            // relative to later checkpoints, and every rewind which discards the fatal
            // error truncates them. An earlier one taken into the fatal error is not stored.
            && self.lexer.errors.len() >= key.lexer_errors
            && let Some(appended_trivia) =
                self.lexer.trivia_builder.appended_since(key.trivia, key.lexer_offset)
        {
            let failed = FailedSubproblem {
                error: fatal.error.clone(),
                token: self.token,
                previous_token_end: self.prev_token_end,
                trivia: self.lexer.trivia_builder.speculative_state(),
                appended_trivia,
                node_ids: self.ast.next_node_id_index() - pending.node_ids,
            };
            cache.shared.entries.insert(key, failed);
        }
    }
}

#[cfg(test)]
mod tests;
