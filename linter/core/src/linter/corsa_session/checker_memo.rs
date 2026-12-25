//! Checker answers shared by every fact family of one document.
//!
//! Promise, detail, shape, type-node and relation facts ask the checker the
//! same questions about the same types (union constituents, base constraints,
//! contextual types). Answers about types, symbols and signatures come from
//! the snapshot's [`SnapshotAnswers`]; answers about this document's own
//! syntax nodes live here.
use super::snapshot_answers::{CheckerClient, PropertySummary, SharedSource, SnapshotAnswers};
use corsa::api::{
    ManagedSnapshot, NodeHandle, ProjectHandle, ProjectSession, SignatureHandle, SignatureResponse,
    SymbolHandle, SymbolResponse, TypeHandle, TypeResponse,
};
use corsa::runtime::block_on;
use std::cell::{OnceCell, RefCell};
use vize_shared_lib::{FxHashMap, String as CompactString};

/// `TypeFlags.Object`. An object type is never a union or an intersection.
const OBJECT: u32 = 1 << 20;

/// One document's view of a [`ProjectSession`], answering repeated questions
/// from memory.
pub(in crate::linter) struct CheckerMemo<'a> {
    session: &'a ProjectSession,
    answers: &'a SnapshotAnswers,
    /// Wire path and syntax of the document itself, once it has been read.
    document: OnceCell<(CompactString, SharedSource)>,
    contextual: RefCell<FxHashMap<NodeHandle, Option<TypeResponse>>>,
    resolved_signatures: RefCell<FxHashMap<NodeHandle, Option<SignatureResponse>>>,
}

impl<'a> CheckerMemo<'a> {
    pub(in crate::linter) fn new(
        session: &'a ProjectSession,
        answers: &'a SnapshotAnswers,
    ) -> Self {
        Self {
            session,
            answers,
            document: OnceCell::new(),
            contextual: RefCell::default(),
            resolved_signatures: RefCell::default(),
        }
    }

    pub(in crate::linter) fn client(&self) -> CheckerClient<'a> {
        CheckerClient::new(self.session.client(), self.answers)
    }

    pub(in crate::linter) fn snapshot(&self) -> &'a ManagedSnapshot {
        self.session.snapshot()
    }

    pub(in crate::linter) fn project_handle(&self) -> ProjectHandle {
        self.session.project_handle()
    }

    /// The syntax of this document at its wire path `file`.
    pub(in crate::linter) async fn document_source(
        &self,
        file: &str,
    ) -> corsa::Result<Option<SharedSource>> {
        if let Some((_, source)) = self.document.get() {
            return Ok(Some(source.clone()));
        }
        let encoded = self
            .session
            .client()
            .get_source_file(self.snapshot().handle.clone(), self.project_handle(), file)
            .await?;
        Ok(encoded.map(|encoded| {
            let (_, source) = self
                .document
                .get_or_init(|| (CompactString::from(file), SharedSource::new(encoded)));
            source.clone()
        }))
    }

    /// The syntax of this document if it is the file declared at `path`.
    pub(in crate::linter) fn own_source(&self, path: &str) -> Option<&SharedSource> {
        let (file, source) = self.document.get()?;
        super::expression_facts::same_file(path, file).then_some(source)
    }

    /// The syntax of the file declared at `path`, which may be this document
    /// under the lower-cased path declaration handles carry.
    pub(in crate::linter) fn source_file(&self, path: &str) -> Option<SharedSource> {
        if let Some(source) = self.own_source(path) {
            return Some(source.clone());
        }
        self.answers.source_file(path, || {
            block_on(self.session.client().get_source_file(
                self.snapshot().handle.clone(),
                self.project_handle(),
                path,
            ))
        })
    }

    pub(in crate::linter) async fn get_signatures_of_type(
        &self,
        ty: TypeHandle,
        kind: i32,
    ) -> corsa::Result<Vec<SignatureResponse>> {
        self.client()
            .get_signatures_of_type(
                self.snapshot().handle.clone(),
                self.project_handle(),
                ty,
                kind,
            )
            .await
    }

    pub(in crate::linter) async fn get_return_type_of_signature(
        &self,
        signature: SignatureHandle,
    ) -> corsa::Result<Option<TypeResponse>> {
        self.client()
            .get_return_type_of_signature(
                self.snapshot().handle.clone(),
                self.project_handle(),
                signature,
            )
            .await
    }

    pub(in crate::linter) async fn get_type_of_symbol(
        &self,
        symbol: SymbolHandle,
    ) -> corsa::Result<Option<TypeResponse>> {
        self.client()
            .get_type_of_symbol(
                self.snapshot().handle.clone(),
                self.project_handle(),
                symbol,
            )
            .await
    }

    /// Types of `symbols`, in order.
    pub(in crate::linter) async fn get_types_of_symbols(
        &self,
        symbols: Vec<SymbolHandle>,
    ) -> corsa::Result<Vec<Option<TypeResponse>>> {
        self.answers
            .types_of_symbols(&symbols, |missing| {
                self.session.get_types_of_symbols(missing)
            })
            .await
    }

    /// Names and well-known members of the properties visible on `ty`.
    pub(in crate::linter) async fn properties(
        &self,
        ty: &TypeHandle,
    ) -> corsa::Result<PropertySummary> {
        self.answers
            .properties(ty, self.session.get_properties_of_type(ty.clone()))
            .await
    }

    /// Full symbols of the properties visible on `ty`. Most readers only need
    /// [`Self::properties`], which is remembered.
    pub(in crate::linter) async fn property_symbols(&self, ty: &TypeHandle) -> Vec<SymbolResponse> {
        self.session
            .get_properties_of_type(ty.clone())
            .await
            .unwrap_or_default()
    }

    /// Rendered type texts (the response's own texts, else `typeToString`).
    pub(in crate::linter) async fn render_type_texts(
        &self,
        ty: &TypeResponse,
    ) -> corsa::Result<Vec<CompactString>> {
        self.answers
            .texts(&ty.id, async {
                if ty.texts.iter().any(|text| !text.trim().is_empty()) {
                    return self.session.render_type_texts(ty).await;
                }
                let rendered = self.default_type_text(&ty.id).await?;
                let trimmed = rendered.trim();
                Ok(if trimmed.is_empty() {
                    Vec::new()
                } else {
                    vec![CompactString::from(trimmed)]
                })
            })
            .await
    }

    /// The checker's raw rendering without an enclosing node or format flags.
    /// Unlike the response's own texts, this is also used by literal and key
    /// shape facts.
    pub(in crate::linter) async fn default_type_text(
        &self,
        ty: &TypeHandle,
    ) -> corsa::Result<CompactString> {
        self.answers
            .default_type_text(ty, async {
                self.session
                    .type_to_string(ty.clone(), None, None)
                    .await
                    .map(CompactString::from)
            })
            .await
    }

    /// [`Self::render_type_texts`], empty when the checker cannot answer.
    pub(in crate::linter) async fn type_texts(&self, ty: &TypeResponse) -> Vec<CompactString> {
        self.render_type_texts(ty).await.unwrap_or_default()
    }

    /// `getTypesOfType`: union or intersection constituents (empty for other
    /// types, or when the checker cannot answer).
    pub(in crate::linter) async fn constituents(&self, ty: &TypeResponse) -> Vec<TypeResponse> {
        // The native checker panics on a type without constituents, and
        // answers with the stack trace.
        if ty.flags & OBJECT != 0 {
            return Vec::new();
        }
        self.client()
            .get_types_of_type_in_project(
                self.snapshot().handle.clone(),
                self.project_handle(),
                ty.id.clone(),
            )
            .await
            .unwrap_or_default()
    }

    /// `getBaseConstraintOfType`. `None` when the checker has none.
    pub(in crate::linter) async fn base_constraint(
        &self,
        ty: &TypeResponse,
    ) -> Option<TypeResponse> {
        self.client()
            .get_base_constraint_of_type(
                self.snapshot().handle.clone(),
                self.project_handle(),
                ty.id.clone(),
            )
            .await
            .ok()
            .flatten()
    }

    /// The checker's contextual type at `location`, if any.
    pub(in crate::linter) async fn contextual_type(
        &self,
        location: &NodeHandle,
    ) -> Option<TypeResponse> {
        if let Some(found) = self.contextual.borrow().get(location) {
            return found.clone();
        }
        let found = self
            .client()
            .get_contextual_type(
                self.snapshot().handle.clone(),
                self.project_handle(),
                location.clone(),
            )
            .await
            .ok()
            .flatten();
        self.contextual
            .borrow_mut()
            .insert(location.clone(), found.clone());
        found
    }

    /// The signature selected for a call-like node.
    pub(in crate::linter) async fn resolved_signature(
        &self,
        node: &NodeHandle,
    ) -> Option<SignatureResponse> {
        if let Some(found) = self.resolved_signatures.borrow().get(node) {
            return found.clone();
        }
        let found = self
            .client()
            .get_resolved_signature(
                self.snapshot().handle.clone(),
                self.project_handle(),
                node.clone(),
            )
            .await
            .ok()
            .flatten();
        self.resolved_signatures
            .borrow_mut()
            .insert(node.clone(), found.clone());
        found
    }

    /// The resolved parameter type at one argument position.
    pub(in crate::linter) async fn parameter_type(
        &self,
        signature: &SignatureHandle,
        index: i32,
    ) -> Option<TypeResponse> {
        self.client()
            .get_parameter_type(
                self.snapshot().handle.clone(),
                self.project_handle(),
                signature.clone(),
                index,
            )
            .await
            .ok()
            .flatten()
    }
}
