//! Content-addressed cache for `vize build --format stats` compiles.
//!
//! This is the batch's one resident structure: it is populated per file and
//! read for the whole run, so it is where the P1-11 arena/cache contract bites
//! — entries hold owned values (counts and a `String` message), never a
//! reference into the arena that produced them, which the pool resets and
//! hands to the next file. `cache/tests.rs` pins both halves.

use std::sync::Mutex;

use vize_shared_lib::{FxHashMap, String};

use crate::commands::build::config::ErrorPhase;

/// Fingerprint for sharing stats-only SFC compiles across repeated file bodies.
///
/// The stats formatter never writes generated code, so it only needs stable
/// aggregate properties: output byte count and block sizes. Keeping a full copy
/// of every source in the key would bring back the memory pressure this path is
/// trying to avoid, so the key uses the existing fast hash plus source length.
///
/// `component_name_len` is part of the key because generated `__name` text
/// affects byte counts even when the actual component name is otherwise
/// irrelevant to stats. The actual name is deliberately not stored in the key;
/// `should_cache_stats_compile` rejects cases where the source can observe the
/// specific component name through self-component resolution.
#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
pub(super) struct StatsCompileCacheKey {
    pub(super) type_context: Option<crate::type_projects::TypeProjectCacheIdentity>,
    /// Fast content fingerprint used to group identical generated benchmark bodies.
    pub(super) source_hash: u64,
    /// Guards the fingerprint and keeps same-hash, different-length sources apart.
    pub(super) source_len: usize,
    /// Captures byte-size changes from the filename-derived `__name` field.
    pub(super) component_name_len: usize,
    /// Compact representation of output-affecting CLI compile options.
    pub(super) settings: u32,
    /// Length-delimited fingerprint of custom-element tag patterns.
    pub(super) custom_elements_hash: u64,
}

/// Cached result of a stats-only compile.
///
/// Success entries hold only the values needed to reproduce aggregate stats and
/// file-profile metadata. Failure entries are cached as well so repeated invalid
/// inputs do not re-run the parser/compiler only to report the same phase.
#[derive(Clone)]
pub(super) enum StatsCompileCacheEntry {
    Success {
        output_bytes: usize,
        template_size: usize,
        script_size: usize,
        style_count: usize,
    },
    Failure {
        phase: ErrorPhase,
        message: String,
    },
}

/// Shared cache for one `vize build --format stats` invocation.
///
/// A single mutex is enough here because the expensive work is parse/compile,
/// not the lookup. If two worker threads miss the same key at the same time they
/// may both compile once; the `entry(...).or_insert_with(...)` write keeps the
/// cache deterministic, and correctness does not depend on suppressing that
/// benign race.
#[derive(Default)]
pub(super) struct StatsCompileCache {
    pub(super) entries: Mutex<FxHashMap<StatsCompileCacheKey, StatsCompileCacheEntry>>,
    pub(super) source_facts: crate::type_projects::SourceFacts,
}

/// Returns whether a source can reuse another file's stats-only compile result.
///
/// Filename-derived output is mostly byte-count stable: generated scope IDs are
/// fixed-width hashes, and different component names only matter by length.
/// Self-component resolution is the exception. If the template mentions its own
/// component name, changing the filename can change whether that tag is treated
/// as a component, which can alter helper usage and generated code shape. Those
/// cases are compiled normally.
pub(super) fn stats_compile_cache_bypass_reason(
    source: &str,
    component_name: &str,
) -> Option<&'static str> {
    if component_name.is_empty() {
        return None;
    }

    if source.contains(component_name)
        || source.contains(component_name_to_kebab_case(component_name).as_str())
    {
        Some("self-component")
    } else {
        None
    }
}

/// Converts a PascalCase filename stem to the kebab-case spelling Vue templates use.
///
/// This is a conservative guard for self-component detection, not a general Vue
/// name normalizer. Exact stem matching is checked separately, and non-ASCII
/// names fall back to that exact spelling path.
fn component_name_to_kebab_case(component_name: &str) -> String {
    let mut out = String::with_capacity(component_name.len());
    for (index, ch) in component_name.chars().enumerate() {
        if ch.is_ascii_uppercase() {
            if index != 0 {
                out.push('-');
            }
            out.push(ch.to_ascii_lowercase());
        } else {
            out.push(ch);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    //! P1-11 resident-cache reset scenario for the batch's stats cache.
    //!
    //! The batch pool resets one arena per worker between files, so the cache is
    //! the structure most exposed to a lifetime mistake: it is populated during
    //! file N's compile and read long after that arena has been reset and refilled
    //! by other files. These tests pin that the entries are owned — once by
    //! construction (`'static`), once by running the scenario against the real
    //! compiler and comparing the read-back exactly.
    #![expect(clippy::unreachable, reason = "tests assert by panicking")]

    use vize_compiler_sfc::{SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};
    use vize_shared_lib::hash::hash_str;

    use super::{StatsCompileCache, StatsCompileCacheEntry, StatsCompileCacheKey};

    const CACHED_FILE: &str = r#"<template>
  <button class="counter" @click="increment">{{ label }}: {{ count }}</button>
</template>

<script setup>
import { ref } from 'vue'
const count = ref(0)
const label = ref('clicks')
function increment() { count.value += 1 }
</script>
"#;

    const OTHER_FILE: &str = r#"<template>
  <section><p v-for="row in rows" :key="row">{{ row }}</p></section>
</template>

<script setup>
import { ref } from 'vue'
const rows = ref(['a', 'b', 'c'])
</script>
"#;

    /// Compiles a source the way the stats path does and returns the numbers it
    /// caches. Each call takes this worker's pooled arena and returns it — reset —
    /// before the numbers come back.
    fn stats_facts(source: &str) -> (usize, usize, usize, usize) {
        let descriptor = parse_sfc(source, SfcParseOptions::default()).expect("fixture must parse");
        let template_size = descriptor.template.as_ref().map_or(0, |t| t.content.len());
        let script_size = descriptor.script.as_ref().map_or(0, |s| s.content.len())
            + descriptor
                .script_setup
                .as_ref()
                .map_or(0, |s| s.content.len());
        let style_count = descriptor.styles.len();
        let result = compile_sfc(&descriptor, SfcCompileOptions::default()).expect("must compile");
        (result.code.len(), template_size, script_size, style_count)
    }

    fn key_for(source: &str) -> StatsCompileCacheKey {
        StatsCompileCacheKey {
            type_context: None,
            source_hash: hash_str(source),
            source_len: source.len(),
            component_name_len: 0,
            settings: 0,
            custom_elements_hash: 0,
        }
    }

    fn success_entry(facts: (usize, usize, usize, usize)) -> StatsCompileCacheEntry {
        StatsCompileCacheEntry::Success {
            output_bytes: facts.0,
            template_size: facts.1,
            script_size: facts.2,
            style_count: facts.3,
        }
    }

    fn success_facts(entry: &StatsCompileCacheEntry) -> (usize, usize, usize, usize) {
        match entry {
            StatsCompileCacheEntry::Success {
                output_bytes,
                template_size,
                script_size,
                style_count,
            } => (*output_bytes, *template_size, *script_size, *style_count),
            StatsCompileCacheEntry::Failure { .. } => {
                unreachable!("the fixture compiles, so its entry is a success")
            }
        }
    }

    /// Cache populated → arena reset (many times) → cache read.
    #[test]
    fn cached_stats_survive_the_arena_that_produced_them() {
        let cache = StatsCompileCache::default();
        let key = key_for(CACHED_FILE);
        let facts = stats_facts(CACHED_FILE);

        cache
            .entries
            .lock()
            .expect("fresh cache mutex is not poisoned")
            .insert(key, success_entry(facts));

        // Each of these acquires the same pooled arena, resets it, and overwrites
        // the bytes the cached compile used.
        for _ in 0..64 {
            let _ = stats_facts(OTHER_FILE);
        }

        let read = cache
            .entries
            .lock()
            .expect("fresh cache mutex is not poisoned")
            .get(&key)
            .cloned()
            .expect("the entry stays in the cache for the whole batch");
        assert_eq!(success_facts(&read), facts);
        // And the entry still describes the file: recompiling reproduces it.
        assert_eq!(success_facts(&read), stats_facts(CACHED_FILE));
        // The compile that filled it returned its arena before the entry was
        // stored, which is what the per-file assertion in `compile_stats` reads.
        assert_eq!(vize_shared_lib::pool::checked_out(), 0);
    }

    /// Type-level half of the arena/cache contract: a cache entry that borrowed
    /// arena bytes could not be `'static`, so this stops compiling if one ever
    /// does.
    #[test]
    fn cache_entries_cannot_borrow_an_arena() {
        fn assert_owned<T: 'static>() {}

        assert_owned::<StatsCompileCacheKey>();
        assert_owned::<StatsCompileCacheEntry>();
        assert_owned::<StatsCompileCache>();
        assert_owned::<crate::commands::build::config::CompileOutput>();
        assert_owned::<crate::commands::build::config::CompileError>();
        assert_owned::<crate::commands::build::config::FileProfile>();
    }
}
