//! Checker answers shared by every document of one published snapshot.
//!
//! Type, symbol and signature handles stay valid, and mean the same thing,
//! until the next snapshot. Components of one project keep meeting the same
//! types (`Ref`, a store, an event), so an answer keyed by such a handle is
//! fetched once per snapshot and not once per document. Answers keyed by a
//! syntax node belong to one document and stay in its `CheckerMemo`.
use corsa::CorsaError;
use corsa::api::{
    ApiClient, EncodedPayload, IndexInfo, JsDocTagInfo, ProjectHandle, SignatureHandle,
    SignatureResponse, SnapshotHandle, SymbolHandle, SymbolResponse, TypeHandle, TypeResponse,
};
use std::future::Future;
use std::hash::Hash;
use std::ops::Deref;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use vize_shared_lib::{FxHashMap, String as CompactString};

/// Encoded syntax of one source file, shared by the documents that read it.
#[expect(
    clippy::disallowed_types,
    reason = "Documents on several reader threads hold one declaration file at a time"
)]
pub(in crate::linter) type SharedSource = std::sync::Arc<EncodedPayload>;

/// `None` until the file has been read, then whether the program has it.
#[expect(
    clippy::disallowed_types,
    reason = "A reader keeps its slot while others look up another file"
)]
type SourceSlot = std::sync::Arc<Mutex<Option<Option<SharedSource>>>>;

struct Answers<K, V>(Mutex<FxHashMap<K, V>>);

impl<K, V> Default for Answers<K, V> {
    fn default() -> Self {
        Self(Mutex::default())
    }
}

impl<K: Eq + Hash, V: Clone> Answers<K, V> {
    fn lock(&self) -> MutexGuard<'_, FxHashMap<K, V>> {
        // Entries are only ever inserted whole.
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn get(&self, key: &K) -> Option<V> {
        self.lock().get(key).cloned()
    }

    /// The known answer, else the one `ask` fetches. The lock is not held
    /// while asking, and a failed request is not remembered.
    async fn answer(
        &self,
        key: K,
        ask: impl Future<Output = corsa::Result<V>>,
    ) -> corsa::Result<V> {
        if let Some(known) = self.get(&key) {
            return Ok(known);
        }
        let found = ask.await?;
        self.lock().insert(key, found.clone());
        Ok(found)
    }
}

/// What the rules read off the property list of a type. The full symbol list
/// of a DOM element or a component instance is hundreds of kilobytes.
#[derive(Clone, Default)]
pub(in crate::linter) struct PropertySummary {
    /// Property names in checker order.
    pub names: Vec<CompactString>,
    /// Property symbols, aligned with `names`.
    pub symbols: Vec<SymbolHandle>,
    /// Whether each is a method, aligned with `names`. A method's type is a
    /// function without members of its own.
    pub methods: Vec<bool>,
    /// The `[Symbol.dispose]` member, named `__@dispose@<id>`.
    pub dispose: Option<SymbolHandle>,
    /// Declarations of `[Symbol.toPrimitive]`-like members.
    pub to_primitive: Vec<corsa::api::NodeHandle>,
}

/// `SymbolFlags.Method`.
const METHOD: u32 = 1 << 13;

impl PropertySummary {
    fn of(properties: &[SymbolResponse]) -> Self {
        let dispose = properties.iter().find(|property| {
            property
                .name
                .strip_prefix("__@dispose@")
                .is_some_and(|id| !id.is_empty())
        });
        Self {
            names: properties
                .iter()
                .map(|property| CompactString::from(property.name.as_str()))
                .collect(),
            symbols: properties
                .iter()
                .map(|property| property.id.clone())
                .collect(),
            methods: properties
                .iter()
                .map(|property| property.flags & METHOD != 0)
                .collect(),
            dispose: dispose.map(|property| property.id.clone()),
            to_primitive: properties
                .iter()
                .filter(|property| property.name.contains("toPrimitive"))
                .filter_map(|property| property.value_declaration.clone())
                .collect(),
        }
    }
}

macro_rules! shared_answers {
    ($($name:ident($($argument:ident: $kind:ty),+) -> $answer:ty;)*) => {
        /// Answers of one snapshot. Replaced as a whole when it is refreshed.
        #[derive(Default)]
        pub(in crate::linter) struct SnapshotAnswers {
            $($name: Answers<($($kind,)+), $answer>,)*
            property_of_type: Answers<(TypeHandle, CompactString), Option<SymbolResponse>>,
            texts: Answers<TypeHandle, Vec<CompactString>>,
            default_type_text: Answers<TypeHandle, CompactString>,
            properties: Answers<TypeHandle, PropertySummary>,
            symbol_types: Answers<SymbolHandle, TypeResponse>,
            sources: Answers<CompactString, SourceSlot>,
            tuple_types: Answers<TypeHandle, bool>,
            no_tuple_query: AtomicBool,
        }

        impl CheckerClient<'_> {
            $(
                pub(in crate::linter) async fn $name(
                    &self,
                    snapshot: SnapshotHandle,
                    project: ProjectHandle,
                    $($argument: $kind),+
                ) -> corsa::Result<$answer> {
                    let key = ($($argument.clone(),)+);
                    let ask = self.client.$name(snapshot, project, $($argument),+);
                    self.answers.$name.answer(key, ask).await
                }
            )*
        }
    };
}

shared_answers! {
    get_alias_symbol_of_type(ty: TypeHandle) -> Option<SymbolResponse>;
    get_alias_type_arguments_of_type(ty: TypeHandle) -> Vec<TypeResponse>;
    get_aliased_symbol(symbol: SymbolHandle) -> Option<SymbolResponse>;
    get_apparent_type(ty: TypeHandle) -> Option<TypeResponse>;
    get_base_constraint_of_type(ty: TypeHandle) -> Option<TypeResponse>;
    get_base_type_of_literal_type(ty: TypeHandle) -> Option<TypeResponse>;
    get_base_types(ty: TypeHandle) -> Vec<TypeResponse>;
    get_declared_type_of_symbol(symbol: SymbolHandle) -> Option<TypeResponse>;
    get_immediate_aliased_symbol(symbol: SymbolHandle) -> Option<SymbolResponse>;
    get_index_infos_of_type(ty: TypeHandle) -> Vec<IndexInfo>;
    get_js_doc_tags(symbol: SymbolHandle) -> Vec<JsDocTagInfo>;
    get_non_nullable_type(ty: TypeHandle) -> Option<TypeResponse>;
    get_parameter_type(signature: SignatureHandle, index: i32) -> Option<TypeResponse>;
    get_parameters_of_signature(signature: SignatureHandle) -> Vec<SymbolResponse>;
    get_return_type_of_signature(signature: SignatureHandle) -> Option<TypeResponse>;
    get_signatures_of_type(ty: TypeHandle, kind: i32) -> Vec<SignatureResponse>;
    get_symbol_of_type_in_project(ty: TypeHandle) -> Option<SymbolResponse>;
    get_target_of_type_in_project(ty: TypeHandle) -> Option<TypeResponse>;
    get_this_parameter_of_signature(signature: SignatureHandle) -> Option<SymbolResponse>;
    get_type_arguments(ty: TypeHandle) -> Vec<TypeResponse>;
    get_types_of_type_in_project(ty: TypeHandle) -> Vec<TypeResponse>;
    is_array_like_type(ty: TypeHandle) -> bool;
    is_array_type(ty: TypeHandle) -> bool;
    is_type_assignable_to(source: TypeHandle, target: TypeHandle) -> bool;
}

/// The checker client behind [`SnapshotAnswers`]. Queries about types, symbols
/// and signatures go through the methods here; every other request reaches the
/// client directly.
#[derive(Clone, Copy)]
pub(in crate::linter) struct CheckerClient<'a> {
    client: &'a ApiClient,
    answers: &'a SnapshotAnswers,
}

impl Deref for CheckerClient<'_> {
    type Target = ApiClient;

    fn deref(&self) -> &ApiClient {
        self.client
    }
}

impl<'a> CheckerClient<'a> {
    pub(in crate::linter) fn new(client: &'a ApiClient, answers: &'a SnapshotAnswers) -> Self {
        Self { client, answers }
    }

    /// The same apparent type as the batched symbol endpoint. The cache uses
    /// the full checker symbol handle and belongs to this snapshot.
    pub(in crate::linter) async fn get_type_of_symbol(
        &self,
        snapshot: SnapshotHandle,
        project: ProjectHandle,
        symbol: SymbolHandle,
    ) -> corsa::Result<Option<TypeResponse>> {
        let ask = self
            .client
            .get_type_of_symbol(snapshot, project, symbol.clone());
        self.answers.type_of_symbol(&symbol, ask).await
    }

    pub(in crate::linter) async fn get_property_of_type(
        &self,
        snapshot: SnapshotHandle,
        project: ProjectHandle,
        ty: TypeHandle,
        name: &str,
    ) -> corsa::Result<Option<SymbolResponse>> {
        let key = (ty.clone(), CompactString::from(name));
        let ask = self
            .client
            .get_property_of_type(snapshot, project, ty, name);
        self.answers.property_of_type.answer(key, ask).await
    }

    /// Some native runtimes do not implement `isTupleType`. The first refusal
    /// answers for the rest of the snapshot.
    pub(in crate::linter) async fn is_tuple_type(
        &self,
        snapshot: SnapshotHandle,
        project: ProjectHandle,
        ty: TypeHandle,
    ) -> corsa::Result<bool> {
        if self.answers.no_tuple_query.load(Ordering::Relaxed) {
            return Err(CorsaError::Unsupported("isTupleType"));
        }
        let ask = self.client.is_tuple_type(snapshot, project, ty.clone());
        let found = self.answers.tuple_types.answer(ty, ask).await;
        if let Err(CorsaError::Rpc(error)) = &found
            && error.message.contains("unknown API method")
        {
            self.answers.no_tuple_query.store(true, Ordering::Relaxed);
        }
        found
    }
}

impl SnapshotAnswers {
    pub(in crate::linter) async fn default_type_text(
        &self,
        ty: &TypeHandle,
        ask: impl Future<Output = corsa::Result<CompactString>>,
    ) -> corsa::Result<CompactString> {
        self.default_type_text.answer(ty.clone(), ask).await
    }

    pub(in crate::linter) async fn texts(
        &self,
        ty: &TypeHandle,
        ask: impl Future<Output = corsa::Result<Vec<CompactString>>>,
    ) -> corsa::Result<Vec<CompactString>> {
        self.texts.answer(ty.clone(), ask).await
    }

    pub(in crate::linter) async fn properties(
        &self,
        ty: &TypeHandle,
        ask: impl Future<Output = corsa::Result<Vec<SymbolResponse>>>,
    ) -> corsa::Result<PropertySummary> {
        let summary = async { ask.await.map(|found| PropertySummary::of(&found)) };
        self.properties.answer(ty.clone(), summary).await
    }

    /// An apparent symbol type from either endpoint. Absence is returned to
    /// this caller but cannot hide an answer from the other endpoint.
    async fn type_of_symbol(
        &self,
        symbol: &SymbolHandle,
        ask: impl Future<Output = corsa::Result<Option<TypeResponse>>>,
    ) -> corsa::Result<Option<TypeResponse>> {
        if let Some(known) = self.symbol_types.get(symbol) {
            return Ok(Some(known));
        }
        let found = ask.await?;
        if let Some(ty) = &found {
            self.symbol_types.lock().insert(symbol.clone(), ty.clone());
        }
        Ok(found)
    }

    /// Types of `symbols`, asking in one request for those not known yet.
    pub(in crate::linter) async fn types_of_symbols<F>(
        &self,
        symbols: &[SymbolHandle],
        ask: impl FnOnce(Vec<SymbolHandle>) -> F,
    ) -> corsa::Result<Vec<Option<TypeResponse>>>
    where
        F: Future<Output = corsa::Result<Vec<Option<TypeResponse>>>>,
    {
        let mut missing = Vec::new();
        {
            let known = self.symbol_types.lock();
            for symbol in symbols {
                if !known.contains_key(symbol) && !missing.contains(symbol) {
                    missing.push(symbol.clone());
                }
            }
        }
        let found = if missing.is_empty() {
            Vec::new()
        } else {
            let found = ask(missing.clone()).await?;
            if found.len() != missing.len() {
                return Err(CorsaError::Protocol("Incomplete symbol type batch".into()));
            }
            let mut known = self.symbol_types.lock();
            for (symbol, ty) in missing.iter().zip(&found) {
                if let Some(ty) = ty {
                    known.insert(symbol.clone(), ty.clone());
                }
            }
            found
        };
        let fresh = missing.iter().zip(found).collect::<FxHashMap<_, _>>();
        let known = self.symbol_types.lock();
        Ok(symbols
            .iter()
            .map(|symbol| {
                fresh
                    .get(symbol)
                    .cloned()
                    .unwrap_or_else(|| known.get(symbol).cloned())
            })
            .collect())
    }

    /// The syntax of a source file. Readers that want a file another reader
    /// is already fetching wait for it: `lib.dom.d.ts` alone is megabytes.
    pub(in crate::linter) fn source_file(
        &self,
        path: &str,
        ask: impl FnOnce() -> corsa::Result<Option<EncodedPayload>>,
    ) -> Option<SharedSource> {
        let slot = self
            .sources
            .lock()
            .entry(CompactString::from(path))
            .or_default()
            .clone();
        let mut source = slot.lock().unwrap_or_else(PoisonError::into_inner);
        if source.is_none() {
            *source = Some(ask().ok()?.map(SharedSource::new));
        }
        source.clone().flatten()
    }
}

#[cfg(test)]
mod tests {
    use super::{Answers, SnapshotAnswers};
    use corsa::{
        CorsaError,
        api::{EncodedPayload, SymbolHandle, TypeResponse},
        fast::ToCompactString as _,
        runtime::block_on,
    };
    use std::cell::Cell;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn an_answer_is_fetched_once_and_a_failure_is_asked_again() {
        let answers = Answers::<u32, u32>::default();
        let asked = Cell::new(0);
        let ask = |result: corsa::Result<u32>| async {
            asked.set(asked.get() + 1);
            result
        };
        let failure = CorsaError::Protocol("lost".into());
        assert!(block_on(answers.answer(1, ask(Err(failure)))).is_err());
        assert_eq!(block_on(answers.answer(1, ask(Ok(7)))).unwrap(), 7);
        assert_eq!(block_on(answers.answer(1, ask(Ok(8)))).unwrap(), 7);
        assert_eq!(asked.get(), 2);
    }

    #[test]
    fn concurrent_readers_fetch_one_source_file_once() {
        let answers = SnapshotAnswers::default();
        let fetched = AtomicUsize::new(0);
        std::thread::scope(|scope| {
            for _ in 0..8 {
                scope.spawn(|| {
                    let source = answers.source_file("/lib.d.ts", || {
                        fetched.fetch_add(1, Ordering::Relaxed);
                        std::thread::yield_now();
                        Ok(Some(EncodedPayload::new(vec![1, 2, 3])))
                    });
                    assert_eq!(source.unwrap().as_bytes(), [1, 2, 3]);
                });
            }
        });
        assert_eq!(fetched.load(Ordering::Relaxed), 1);
    }

    fn symbol_type(id: &str) -> TypeResponse {
        serde_json::from_value(serde_json::json!({"id":id,"flags":32})).unwrap()
    }

    #[test]
    fn symbol_type_batches_ask_only_for_unknown_symbols() {
        let answers = SnapshotAnswers::default();
        let ids = |ids: &[&str]| ids.iter().map(|&id| id.into()).collect::<Vec<_>>();
        let mut asked = Vec::new();
        for batch in [ids(&["1", "2", "1"]), ids(&["2", "3"]), ids(&["3", "1"])] {
            let types = block_on(answers.types_of_symbols(&batch, |missing| {
                asked.push(missing.clone());
                async move {
                    Ok(missing
                        .iter()
                        .map(|id| Some(symbol_type(id.as_str())))
                        .collect())
                }
            }))
            .unwrap();
            assert_eq!(
                types,
                batch
                    .iter()
                    .map(|id| Some(symbol_type(id.as_str())))
                    .collect::<Vec<_>>()
            );
        }
        assert_eq!(asked, [ids(&["1", "2"]), ids(&["3"])]);
    }

    #[test]
    fn single_and_batch_symbol_types_share_only_complete_answers() {
        let answers = SnapshotAnswers::default();
        let single = SymbolHandle::from("1");
        let other = SymbolHandle::from("2");
        let first = symbol_type("10");
        let second = symbol_type("20");
        assert_eq!(
            block_on(answers.type_of_symbol(&single, async {
                Err(CorsaError::Protocol("unavailable".into()))
            }))
            .unwrap_err()
            .to_compact_string(),
            "protocol error: unavailable"
        );
        assert_eq!(
            block_on(answers.type_of_symbol(&single, async { Ok(None) })).unwrap(),
            None
        );
        assert_eq!(
            block_on(answers.type_of_symbol(&single, async { Ok(Some(first.clone())) })).unwrap(),
            Some(first.clone())
        );
        let batch = vec![other.clone(), single.clone(), other.clone()];
        assert_eq!(
            block_on(answers.types_of_symbols(&batch, |missing| {
                assert_eq!(missing, [other.clone()]);
                async { Ok(Vec::new()) }
            }))
            .unwrap_err()
            .to_compact_string(),
            "protocol error: Incomplete symbol type batch"
        );
        assert_eq!(
            block_on(answers.types_of_symbols(&batch, |missing| {
                assert_eq!(missing, [other.clone()]);
                async { Ok(vec![None]) }
            }))
            .unwrap(),
            vec![None, Some(first.clone()), None]
        );
        assert_eq!(
            block_on(answers.types_of_symbols(&batch, |missing| {
                assert_eq!(missing, [other.clone()]);
                async { Ok(vec![Some(second.clone())]) }
            }))
            .unwrap(),
            vec![Some(second.clone()), Some(first), Some(second.clone())]
        );
        assert_eq!(
            block_on(answers.type_of_symbol(&other, async {
                Err(CorsaError::Protocol(
                    "cached type should not be queried".into(),
                ))
            }))
            .unwrap(),
            Some(second)
        );
    }
}
