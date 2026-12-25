//! Script bindings and undefined template names, read as fact groups.
//!
//! The checker still receives the drawn `Croquis`. These helpers are the
//! only way `virtual_ts` consults `Bindings` and `UndefinedRefs`, so the
//! struct fields stay producer storage.

use std::cell::{OnceCell, RefCell};

use vize_semantic::facts::{
    Analysis, AnalysisConsumer, Bindings, BindingsTable, CroquisFacts, Demand, UndefinedRefs,
};
use vize_semantic::{BindingType, Croquis, UndefinedRef};
use vize_shared_lib::analysis::AnalysisTable;

struct CanonBindings;

impl AnalysisConsumer for CanonBindings {
    const NAME: &'static str = "canon/virtual-ts-bindings";
    const DEMAND: Demand = Demand::NONE.with(Bindings::ID);
}

struct CanonUndefinedRefs;

impl AnalysisConsumer for CanonUndefinedRefs {
    const NAME: &'static str = "canon/virtual-ts-undefined-refs";
    const DEMAND: Demand = Demand::NONE.with(UndefinedRefs::ID);
}

struct CachedBindings {
    summary: *const Croquis,
    table: AnalysisTable<Bindings>,
    /// Prepared on the first undefined-name query of this projection.
    undefined_names: OnceCell<AnalysisTable<UndefinedRefs>>,
}

thread_local! {
    /// The current synchronous projection's bindings. Batch generation is
    /// parallel across threads, while every individual projection is
    /// synchronous, so a lexical thread-local scope gives each SFC one table
    /// without locking or widening dozens of hot function signatures.
    static CACHED_BINDINGS: RefCell<Option<CachedBindings>> = const { RefCell::new(None) };
}

#[cfg(test)]
fn preparation_count(increment: bool) -> usize {
    thread_local! {
        static COUNT: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    }
    COUNT.with(|count| {
        if increment {
            count.set(count.get() + 1);
        }
        count.get()
    })
}

/// Restores an outer projection's cache on normal return and unwinding.
pub(super) struct BindingsScope(Option<CachedBindings>);

impl Drop for BindingsScope {
    fn drop(&mut self) {
        CACHED_BINDINGS.with_borrow_mut(|cache| {
            *cache = self.0.take();
        });
    }
}

fn prepare_bindings(summary: &Croquis) -> Option<AnalysisTable<Bindings>> {
    #[cfg(test)]
    preparation_count(true);
    vize_shared_lib::micro_count!("canon.script_facts.prepare_bindings.calls", 1);
    let facts = CroquisFacts::new(summary);
    vize_shared_lib::micro_span!(
        "canon.script_facts.prepare_bindings",
        facts.prepare_owned::<CanonBindings, Bindings>().ok()
    )
}

/// Cache one bindings table until the returned projection scope is dropped.
pub(super) fn cache_bindings(summary: &Croquis) -> BindingsScope {
    let current = CachedBindings {
        summary: std::ptr::from_ref(summary),
        table: prepare_bindings(summary).unwrap_or_default(),
        undefined_names: OnceCell::new(),
    };
    let previous = CACHED_BINDINGS.with_borrow_mut(|cache| cache.replace(current));
    BindingsScope(previous)
}

/// [`cache_bindings`] unless this summary's table is already cached.
pub(super) fn ensure_bindings(summary: &Croquis) -> Option<BindingsScope> {
    let cached = CACHED_BINDINGS.with_borrow(|cache| {
        cache
            .as_ref()
            .is_some_and(|cached| std::ptr::eq(cached.summary, summary))
    });
    (!cached).then(|| cache_bindings(summary))
}

/// Borrowed `Bindings` table. Methods are inherent so callers do not import the trait.
///
/// `None` only if the fact manager refused the declared demand; every query
/// then answers as for a script without bindings.
#[derive(Clone, Copy)]
pub(super) struct ScriptBindings<'a>(Option<&'a AnalysisTable<Bindings>>);

impl ScriptBindings<'_> {
    pub(super) fn is_script_setup(&self) -> bool {
        self.0.is_some_and(BindingsTable::is_script_setup)
    }

    pub(super) fn typed(&self) -> impl Iterator<Item = (&str, BindingType)> {
        self.0.into_iter().flat_map(BindingsTable::typed)
    }

    pub(super) fn spans(&self) -> impl Iterator<Item = (&str, (u32, u32))> {
        self.0.into_iter().flat_map(BindingsTable::spans)
    }

    pub(super) fn contains_binding(&self, name: &str) -> bool {
        self.0.is_some_and(|table| table.contains_binding(name))
    }

    pub(super) fn binding_type(&self, name: &str) -> Option<BindingType> {
        self.0.and_then(|table| table.binding_type(name))
    }

    pub(super) fn span(&self, name: &str) -> Option<(u32, u32)> {
        self.0.and_then(|table| table.span(name))
    }
}

pub(super) fn with_bindings<T>(summary: &Croquis, body: impl FnOnce(ScriptBindings<'_>) -> T) -> T {
    vize_shared_lib::micro_count!("canon.script_facts.with_bindings.calls", 1);
    CACHED_BINDINGS.with_borrow(|cache| {
        if let Some(cached) = cache
            .as_ref()
            .filter(|cached| std::ptr::eq(cached.summary, summary))
        {
            return body(ScriptBindings(Some(&cached.table)));
        }
        let table = prepare_bindings(summary);
        body(ScriptBindings(table.as_ref()))
    })
}

pub(super) fn binding_type(summary: &Croquis, name: &str) -> Option<BindingType> {
    with_bindings(summary, |bindings| bindings.binding_type(name))
}

pub(super) fn contains_binding(summary: &Croquis, name: &str) -> bool {
    with_bindings(summary, |bindings| bindings.contains_binding(name))
}

pub(super) fn is_script_setup(summary: &Croquis) -> bool {
    with_bindings(summary, |bindings| bindings.is_script_setup())
}

pub(super) fn has_typed_bindings(summary: &Croquis) -> bool {
    with_bindings(summary, |bindings| bindings.typed().next().is_some())
}

pub(super) fn binding_span(summary: &Croquis, name: &str) -> Option<(u32, u32)> {
    with_bindings(summary, |bindings| bindings.span(name))
}

fn prepare_undefined_refs(summary: &Croquis) -> AnalysisTable<UndefinedRefs> {
    #[cfg(test)]
    undefined_preparation_count(true);
    CroquisFacts::new(summary)
        .prepare_owned::<CanonUndefinedRefs, UndefinedRefs>()
        .unwrap_or_default()
}

#[cfg(test)]
fn undefined_preparation_count(increment: bool) -> usize {
    thread_local! {
        static COUNT: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    }
    COUNT.with(|count| {
        if increment {
            count.set(count.get() + 1);
        }
        count.get()
    })
}

/// Whether the drawer reported an unresolved template read of exactly `name`.
///
/// Inside a projection scope the table is prepared once and borrowed.
pub(super) fn has_undefined_ref(summary: &Croquis, name: &str) -> bool {
    let contains = |refs: &AnalysisTable<UndefinedRefs>| {
        refs.iter()
            .any(|(_, reference)| reference.name.as_str() == name)
    };
    CACHED_BINDINGS.with_borrow(|cache| {
        match cache
            .as_ref()
            .filter(|cached| std::ptr::eq(cached.summary, summary))
        {
            Some(cached) => contains(
                cached
                    .undefined_names
                    .get_or_init(|| prepare_undefined_refs(summary)),
            ),
            None => contains(&prepare_undefined_refs(summary)),
        }
    })
}

pub(super) fn undefined_refs(summary: &Croquis) -> Vec<UndefinedRef> {
    let mut facts = CroquisFacts::new(summary);
    let view = facts.prepare::<CanonUndefinedRefs>();
    view.get::<UndefinedRefs>()
        .map(|refs| {
            refs.iter()
                .map(|(_, reference)| reference.clone())
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::{
        binding_type, cache_bindings, has_undefined_ref, preparation_count,
        undefined_preparation_count,
    };
    use vize_semantic::{BindingType, Croquis};

    #[test]
    fn one_projection_prepares_bindings_once_and_nested_scopes_restore_the_owner() {
        let mut outer = Croquis::new();
        outer.bindings.add("outer", BindingType::SetupRef);
        let mut inner = Croquis::new();
        inner.bindings.add("inner", BindingType::SetupConst);
        let before = preparation_count(false);

        {
            let _outer_scope = cache_bindings(&outer);
            for _ in 0..100 {
                assert_eq!(binding_type(&outer, "outer"), Some(BindingType::SetupRef));
            }
            {
                let _inner_scope = cache_bindings(&inner);
                assert_eq!(binding_type(&inner, "inner"), Some(BindingType::SetupConst));
                assert_eq!(binding_type(&inner, "outer"), None);
            }
            assert_eq!(binding_type(&outer, "outer"), Some(BindingType::SetupRef));
        }

        assert_eq!(preparation_count(false) - before, 2);
    }

    #[test]
    fn binding_generated_names_prepares_one_bindings_table() {
        let mut summary = Croquis::new();
        summary.bindings.add("Awaited", BindingType::SetupConst);
        let before = preparation_count(false);
        drop(crate::virtual_ts::generated_names::bind(None, &summary));
        assert_eq!(preparation_count(false) - before, 1);
        {
            let _scope = cache_bindings(&summary);
            drop(crate::virtual_ts::generated_names::bind(None, &summary));
        }
        assert_eq!(preparation_count(false) - before, 2);
    }

    #[test]
    fn one_projection_prepares_undefined_refs_once_with_exact_names() {
        let allocator = vize_carton::Allocator::new();
        let (root, _) = vize_parser::parse(&allocator, "<div>{{ missing }}</div>");
        let mut analyzer =
            vize_semantic::Analyzer::with_options(vize_semantic::AnalyzerOptions::full());
        analyzer.analyze_script_setup("");
        analyzer.analyze_template(&root);
        let summary = analyzer.finish();
        let before = undefined_preparation_count(false);
        {
            let _scope = cache_bindings(&summary);
            for _ in 0..100 {
                assert!(has_undefined_ref(&summary, "missing"));
                assert!(!has_undefined_ref(&summary, "missin"));
            }
        }
        assert_eq!(undefined_preparation_count(false) - before, 1);
        assert!(has_undefined_ref(&summary, "missing"));
        assert_eq!(undefined_preparation_count(false) - before, 2);
    }
}
