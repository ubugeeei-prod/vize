//! Cached checker queries shared by the relation replies.
mod lookups;
use super::super::boolean::checker_node_text;
use super::super::checker_memo::CheckerMemo;
use super::super::snapshot_answers::SharedSource;
use corsa::api::{
    NodeHandle, SignatureResponse, SymbolHandle, SymbolResponse, TypeHandle, TypeResponse,
};
use vize_shared_lib::{FxHashMap, String as CompactString};

/// TypeScript 7 `TypeFlags`, from microsoft/typescript-go internal/checker/types.go.
pub(in crate::linter) mod flags {
    pub const ANY: u32 = 1;
    pub const UNKNOWN: u32 = 1 << 1;
    pub const UNDEFINED: u32 = 1 << 2;
    pub const NULL: u32 = 1 << 3;
    pub const VOID: u32 = 1 << 4;
    pub const STRING: u32 = 1 << 5;
    pub const NUMBER: u32 = 1 << 6;
    pub const BOOLEAN: u32 = 1 << 8;
    pub const STRING_LITERAL: u32 = 1 << 10;
    pub const NUMBER_LITERAL: u32 = 1 << 11;
    pub const BIGINT_LITERAL: u32 = 1 << 12;
    pub const BOOLEAN_LITERAL: u32 = 1 << 13;
    pub const ENUM_LITERAL: u32 = 1 << 15;
    pub const ENUM: u32 = 1 << 16;
    pub const NON_PRIMITIVE: u32 = 1 << 17;
    pub const TYPE_PARAMETER: u32 = 1 << 19;
    pub const OBJECT: u32 = 1 << 20;
    pub const INDEX: u32 = 1 << 21;
    pub const INDEXED_ACCESS: u32 = 1 << 25;
    pub const UNION: u32 = 1 << 27;
    pub const INTERSECTION: u32 = 1 << 28;
    /// `isTypeLiteralType(t) || isBooleanLiteralType(t)`.
    pub const LITERAL: u32 = STRING_LITERAL | NUMBER_LITERAL | BIGINT_LITERAL | BOOLEAN_LITERAL;
    /// `TypeFlags.NumberLike`.
    pub const NUMBER_LIKE: u32 = NUMBER | NUMBER_LITERAL | ENUM;
    /// `TypeFlags.StringLike`: with template literal and string mapping types.
    pub const STRING_LIKE: u32 = STRING | STRING_LITERAL | (1 << 22) | (1 << 23);
    /// `TypeFlags.EnumLike`.
    pub const ENUM_LIKE: u32 = ENUM | ENUM_LITERAL;
    /// `TypeFlags.TypeVariable | TypeFlags.Index`.
    pub const TYPE_VARIABLE: u32 = TYPE_PARAMETER | INDEXED_ACCESS | INDEX;
    /// Types `getBaseConstraintOfType` can resolve to something other than
    /// themselves: type variables, template/mapping types, and compositions.
    pub const INSTANTIABLE: u32 = TYPE_PARAMETER
        | INDEX
        | (1 << 22)
        | (1 << 23)
        | (1 << 24)
        | INDEXED_ACCESS
        | (1 << 26)
        | INTERSECTION;
    /// `isNullableType`: any, unknown, null, undefined or void.
    pub const NULLABLE: u32 = ANY | UNKNOWN | NULL | UNDEFINED | VOID;
}

/// `SignatureKind.Call` / `SignatureKind.Construct`.
pub(super) const CALL: i32 = 0;
pub(super) const CONSTRUCT: i32 = 1;

/// Whether `text` has `@deprecated`, or a tag name with an escape in it: the
/// checker reads `@\u0064eprecated` as the same tag.
fn may_have_deprecated_tag(text: &str) -> bool {
    text.split('@').skip(1).any(|tag| {
        tag.starts_with("deprecated")
            || tag
                .trim_start_matches(|c: char| c.is_ascii_alphanumeric())
                .starts_with('\\')
    })
}

pub(super) struct Checker<'a> {
    session: &'a CheckerMemo<'a>,
    properties: FxHashMap<TypeHandle, Vec<SymbolResponse>>,
    deprecations: FxHashMap<SymbolHandle, Option<CompactString>>,
    /// Whether this document's text rules out a `@deprecated` tag.
    document_is_untagged: Option<bool>,
    pub(super) enum_mismatches: FxHashMap<(TypeHandle, TypeHandle), bool>,
    pub(super) enum_names: FxHashMap<TypeHandle, Vec<CompactString>>,
    pub(super) enum_constituents: FxHashMap<TypeHandle, Vec<TypeResponse>>,
    pub(super) generic_types: FxHashMap<TypeHandle, bool>,
    /// Enum key types an object's computed member access is checked against.
    pub(super) computed_keys: FxHashMap<TypeHandle, Vec<TypeResponse>>,
}

impl<'a> Checker<'a> {
    pub(super) fn new(session: &'a CheckerMemo<'a>) -> Self {
        Self {
            session,
            properties: FxHashMap::default(),
            deprecations: FxHashMap::default(),
            document_is_untagged: None,
            enum_mismatches: FxHashMap::default(),
            enum_names: FxHashMap::default(),
            enum_constituents: FxHashMap::default(),
            generic_types: FxHashMap::default(),
            computed_keys: FxHashMap::default(),
        }
    }

    pub(super) fn session(&self) -> &'a CheckerMemo<'a> {
        self.session
    }

    pub(super) async fn type_texts(&self, ty: &TypeResponse) -> Vec<CompactString> {
        self.session.type_texts(ty).await
    }

    pub(super) async fn resolved_signature(&self, node: &NodeHandle) -> Option<SignatureResponse> {
        self.session.resolved_signature(node).await
    }

    pub(super) async fn parameter_type(
        &self,
        signature: &corsa::api::SignatureHandle,
        index: i32,
    ) -> Option<TypeResponse> {
        self.session.parameter_type(signature, index).await
    }

    /// `checker.getApparentType(type)`. Among object types only a mapped type
    /// can have an apparent type other than itself.
    pub(super) async fn apparent(&mut self, ty: &TypeResponse) -> TypeResponse {
        const MAPPED: u32 = 1 << 5;
        if ty.flags & flags::OBJECT != 0 && ty.object_flags.is_some_and(|flags| flags & MAPPED == 0)
        {
            return ty.clone();
        }
        self.session
            .client()
            .get_apparent_type(
                self.session.snapshot().handle.clone(),
                self.session.project_handle(),
                ty.id.clone(),
            )
            .await
            .ok()
            .flatten()
            .unwrap_or_else(|| ty.clone())
    }

    /// Encoded syntax of a declaring file.
    pub(super) fn source_file(&self, path: &str) -> Option<SharedSource> {
        self.session.source_file(path)
    }

    /// The text of a symbol's `@deprecated` JSDoc tag, once per symbol.
    pub(super) async fn deprecation_tag(
        &mut self,
        symbol: &SymbolResponse,
    ) -> Option<CompactString> {
        if let Some(known) = self.deprecations.get(&symbol.id) {
            return known.clone();
        }
        if self.is_untagged_local(symbol) {
            return None;
        }
        let found = self
            .session
            .client()
            .get_js_doc_tags(
                self.session.snapshot().handle.clone(),
                self.session.project_handle(),
                symbol.id.clone(),
            )
            .await
            .unwrap_or_default()
            .into_iter()
            .find(|tag| tag.name == "deprecated")
            .map(|tag| CompactString::from(tag.text.trim()));
        self.deprecations.insert(symbol.id.clone(), found.clone());
        found
    }

    /// Whether `symbol` is a variable, function or import declared only in
    /// this document, whose text has no `@deprecated`. An import has its own
    /// tags, not its target's. Members are left out: they inherit the tags of
    /// the members they implement.
    fn is_untagged_local(&mut self, symbol: &SymbolResponse) -> bool {
        const BLOCK_SCOPED_VARIABLE: u32 = 1 << 1;
        const FUNCTION: u32 = 1 << 4;
        const ALIAS: u32 = 1 << 21;
        const LOCAL: u32 = BLOCK_SCOPED_VARIABLE | FUNCTION | ALIAS;
        if symbol.flags & LOCAL == 0 || symbol.flags & !LOCAL != 0 || symbol.declarations.is_empty()
        {
            return false;
        }
        let session = self.session;
        let mut document = None;
        for declaration in &symbol.declarations {
            let Some(path) = declaration.declaring_path() else {
                return false;
            };
            document = session.own_source(path.as_str());
            if document.is_none() {
                return false;
            }
        }
        let untagged = &mut self.document_is_untagged;
        document.is_some_and(|source| {
            *untagged.get_or_insert_with(|| {
                checker_node_text(source.as_bytes(), 1)
                    .is_ok_and(|(text, _, _)| !may_have_deprecated_tag(text))
            })
        })
    }

    pub(super) async fn aliased_symbol(
        &mut self,
        symbol: &SymbolResponse,
    ) -> Option<SymbolResponse> {
        self.session
            .client()
            .get_aliased_symbol(
                self.session.snapshot().handle.clone(),
                self.session.project_handle(),
                symbol.id.clone(),
            )
            .await
            .ok()
            .flatten()
    }

    pub(super) async fn immediate_aliased_symbol(
        &mut self,
        symbol: &SymbolResponse,
    ) -> Option<SymbolResponse> {
        self.session
            .client()
            .get_immediate_aliased_symbol(
                self.session.snapshot().handle.clone(),
                self.session.project_handle(),
                symbol.id.clone(),
            )
            .await
            .ok()
            .flatten()
    }

    pub(super) async fn shorthand_value_symbol(
        &mut self,
        node: &NodeHandle,
    ) -> Option<SymbolResponse> {
        self.session
            .client()
            .get_shorthand_assignment_value_symbol(
                self.session.snapshot().handle.clone(),
                self.session.project_handle(),
                node.clone(),
            )
            .await
            .ok()
            .flatten()
    }

    /// `checker.getSymbolAtLocation` for many nodes in one request.
    pub(super) async fn symbols_at(
        &mut self,
        nodes: Vec<NodeHandle>,
    ) -> Vec<Option<SymbolResponse>> {
        let count = nodes.len();
        let mut symbols = self
            .session
            .client()
            .get_symbols_at_locations(
                self.session.snapshot().handle.clone(),
                self.session.project_handle(),
                nodes,
            )
            .await
            .unwrap_or_default();
        symbols.resize(count, None);
        symbols
    }

    /// typescript-eslint `no-unnecessary-type-arguments`' comparison: the same
    /// type, or references to the same target with the same type arguments.
    pub(super) async fn same_type(&mut self, left: &TypeResponse, right: &TypeResponse) -> bool {
        if left.id == right.id {
            return true;
        }
        let (Some(left_target), Some(right_target)) = (&left.target, &right.target) else {
            return false;
        };
        if left_target != right_target || left.flags & flags::OBJECT == 0 {
            return false;
        }
        let left_arguments = self.reference_arguments(left).await;
        let right_arguments = self.reference_arguments(right).await;
        left_arguments.len() == right_arguments.len()
            && left_arguments
                .iter()
                .zip(&right_arguments)
                .all(|(left, right)| left.id == right.id)
    }

    async fn reference_arguments(&mut self, ty: &TypeResponse) -> Vec<TypeResponse> {
        self.session
            .client()
            .get_type_arguments(
                self.session.snapshot().handle.clone(),
                self.session.project_handle(),
                ty.id.clone(),
            )
            .await
            .unwrap_or_default()
    }

    /// Union or intersection constituents; empty for any other type.
    pub(super) async fn parts(&mut self, ty: &TypeResponse) -> Vec<TypeResponse> {
        if ty.flags & (flags::UNION | flags::INTERSECTION) == 0 {
            return Vec::new();
        }
        self.session.constituents(ty).await
    }

    /// `tsutils.unionConstituents(type)`.
    pub(super) async fn union_parts(&mut self, ty: &TypeResponse) -> Vec<TypeResponse> {
        if ty.flags & flags::UNION == 0 {
            return vec![ty.clone()];
        }
        let parts = self.parts(ty).await;
        if parts.is_empty() {
            vec![ty.clone()]
        } else {
            parts
        }
    }

    /// `getTypeFlags`: flags of every union constituent combined.
    pub(super) async fn union_flags(&mut self, ty: &TypeResponse) -> u32 {
        self.union_parts(ty)
            .await
            .iter()
            .fold(0, |combined, part| combined | part.flags)
    }

    /// `checker.getBaseConstraintOfType(type)`.
    pub(super) async fn base_constraint(&mut self, ty: &TypeResponse) -> Option<TypeResponse> {
        self.session.base_constraint(ty).await
    }

    pub(super) async fn contextual(&mut self, node: &NodeHandle) -> Option<TypeResponse> {
        self.session.contextual_type(node).await
    }

    /// `checker.getNonNullableType(type)`.
    pub(super) async fn non_nullable(&mut self, ty: &TypeResponse) -> Option<TypeResponse> {
        if ty.flags & (flags::UNION | flags::NULLABLE) == 0 {
            return Some(ty.clone());
        }
        self.session
            .client()
            .get_non_nullable_type(
                self.session.snapshot().handle.clone(),
                self.session.project_handle(),
                ty.id.clone(),
            )
            .await
            .ok()
            .flatten()
    }

    /// `checker.isTypeAssignableTo(source, target)`.
    pub(super) async fn assignable(
        &mut self,
        source: &TypeResponse,
        target: &TypeResponse,
    ) -> bool {
        self.session
            .client()
            .is_type_assignable_to(
                self.session.snapshot().handle.clone(),
                self.session.project_handle(),
                source.id.clone(),
                target.id.clone(),
            )
            .await
            .unwrap_or(false)
    }
}
