//! Names and `defineEmits<T>()` types, resolved as upstream's merged program
//! sees them.
//!
//! vue-eslint-parser lints `<script>` and `<script setup>` as one program, so
//! a setup reference may resolve to a sibling-block declaration. Here each block
//! is its own parse: a reference unresolved in the linted block is looked up by
//! name among the sibling's top-level declarations. Sibling nodes carry no
//! references into this block's [`Semantic`], so they resolve by name only.
//!
//! Types follow upstream's `flattenTypeNodes` and `extractRuntimeEmits`.

use oxc_ast::{
    AstKind,
    ast::{
        BindingPattern, Declaration, Expression, FormalParameters, IdentifierReference, Program,
        PropertyKey, Statement, TSInterfaceDeclaration, TSLiteral, TSSignature, TSType,
        TSTypeAliasDeclaration, TSTypeName, VariableDeclarationKind,
    },
};
use oxc_semantic::Semantic;
use oxc_span::{GetSpan, Span};
use oxc_syntax::symbol::SymbolId;
use vize_l0::{CompactString, ToCompactString};

use super::declared::{Collect, Emits, define_value_into, param_spans, tail_span};

/// Which parse a node belongs to.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Block {
    Own,
    Sibling,
}

pub(super) struct Resolver<'s, 'a, 'c> {
    pub(super) semantic: &'s Semantic<'a>,
    pub(super) program: &'a Program<'a>,
    pub(super) sibling: Option<&'c Program<'c>>,
    pub(super) source: &'s str,
    pub(super) resolved_type_world: Option<&'s vize_croquis::types::ResolvedTypeWorld>,
}

impl Resolver<'_, '_, '_> {
    /// Upstream's `getObjectOrArray`: a literal, or a `const` bound to one.
    pub(super) fn object_or_array(
        &self,
        expression: &Expression<'_>,
        block: Block,
        depth: u8,
    ) -> Option<Emits> {
        let mut collect = Collect::default();
        self.object_or_array_into(expression, block, depth, &mut collect)
            .then(|| collect.finish())
    }

    /// [`Self::object_or_array`] into `collect`; `false` when unresolved.
    pub(super) fn object_or_array_into(
        &self,
        expression: &Expression<'_>,
        block: Block,
        depth: u8,
        collect: &mut Collect,
    ) -> bool {
        let Expression::Identifier(identifier) = expression.without_parentheses() else {
            collect.sibling = block == Block::Sibling;
            return define_value_into(expression, collect);
        };
        if depth > 8 {
            return false;
        }
        if block == Block::Own
            && let Some(symbol) = self.symbol(identifier)
        {
            if !self
                .semantic
                .scoping()
                .symbol_redeclarations(symbol)
                .is_empty()
            {
                return false;
            }
            let declaration = self.semantic.symbol_declaration(symbol);
            let AstKind::VariableDeclarator(declarator) = declaration.kind() else {
                return false;
            };
            if !matches!(
                self.semantic.nodes().parent_kind(declaration.id()),
                AstKind::VariableDeclaration(statement)
                    if statement.kind == VariableDeclarationKind::Const
            ) || !matches!(declarator.id, BindingPattern::BindingIdentifier(_))
            {
                return false;
            }
            let Some(init) = declarator.init.as_ref() else {
                return false;
            };
            return self.object_or_array_into(init, Block::Own, depth + 1, collect);
        }
        let name = identifier.name.as_str();
        if let Some(init) = self
            .sibling
            .and_then(|sibling| top_level_const(sibling, name))
        {
            return self.object_or_array_into(init, Block::Sibling, depth + 1, collect);
        }
        match block {
            Block::Sibling => match top_level_const(self.program, name) {
                Some(init) => self.object_or_array_into(init, Block::Own, depth + 1, collect),
                None => false,
            },
            Block::Own => false,
        }
    }

    /// The events a `defineEmits<T>()` type declares.
    pub(super) fn type_emits(&self, ty: &TSType<'_>) -> Emits {
        self.type_collect(ty).finish()
    }

    /// [`Self::type_emits`] with each declaring node.
    pub(super) fn type_collect(&self, ty: &TSType<'_>) -> Collect {
        let mut collect = Collect::default();
        self.collect_type(ty, Block::Own, &mut collect, &mut Vec::new());
        if collect.unknown
            && let Some(world) = self.resolved_type_world
            && let Some(type_source) = self
                .source
                .get(ty.span().start as usize..ty.span().end as usize)
        {
            // Upstream reports a type it resolves through TypeScript at the
            // type argument node.
            let resolved_events = world.resolve_events(type_source);
            let names = if resolved_events.complete && !resolved_events.events.is_empty() {
                resolved_events.events
            } else {
                let resolved = world.resolve_properties(type_source);
                if !resolved.complete || resolved.properties.is_empty() {
                    return collect;
                }
                resolved
                    .properties
                    .into_iter()
                    .map(|property| property.name)
                    .collect()
            };
            let mut resolved = Collect::default();
            for name in names {
                resolved.push(Some(name), ty.span());
            }
            return resolved;
        }
        collect
    }

    fn collect_type(
        &self,
        ty: &TSType<'_>,
        block: Block,
        collect: &mut Collect,
        aliases: &mut Vec<(bool, Span)>,
    ) {
        match ty {
            TSType::TSUnionType(union) => {
                for ty in &union.types {
                    self.collect_type(ty, block, collect, aliases);
                }
            }
            TSType::TSIntersectionType(intersection) => {
                for ty in &intersection.types {
                    self.collect_type(ty, block, collect, aliases);
                }
            }
            TSType::TSParenthesizedType(paren) => {
                self.collect_type(&paren.type_annotation, block, collect, aliases);
            }
            TSType::TSTypeLiteral(literal) => {
                collect.sibling = block == Block::Sibling;
                collect_members(&literal.members, collect);
            }
            TSType::TSFunctionType(function) => {
                if function.this_param.is_none() {
                    collect.sibling = block == Block::Sibling;
                    event_names(&function.params, function.span, collect);
                }
            }
            TSType::TSTypeReference(reference) => match &reference.type_name {
                TSTypeName::IdentifierReference(name) => {
                    self.collect_reference(name, block, collect, aliases);
                }
                _ => collect.unknown = true,
            },
            _ => collect.unknown = true,
        }
    }

    fn collect_reference(
        &self,
        name: &IdentifierReference<'_>,
        block: Block,
        collect: &mut Collect,
        aliases: &mut Vec<(bool, Span)>,
    ) {
        if block == Block::Own
            && let Some(symbol) = self.symbol(name)
        {
            if !self
                .semantic
                .scoping()
                .symbol_redeclarations(symbol)
                .is_empty()
            {
                collect.unknown = true;
                return;
            }
            match self.semantic.symbol_declaration(symbol).kind() {
                AstKind::TSInterfaceDeclaration(interface) => {
                    collect.sibling = false;
                    collect_members(&interface.body.body, collect);
                }
                AstKind::TSTypeAliasDeclaration(alias) => {
                    self.collect_alias(alias, Block::Own, collect, aliases);
                }
                _ => collect.unknown = true,
            }
            return;
        }
        let name = name.name.as_str();
        if let Some(sibling) = self.sibling
            && let Some(declaration) = top_level_type(sibling, name)
        {
            self.collect_declaration(declaration, Block::Sibling, collect, aliases);
            return;
        }
        match (block, top_level_type(self.program, name)) {
            (Block::Sibling, Some(declaration)) => {
                self.collect_declaration(declaration, Block::Own, collect, aliases);
            }
            _ => collect.unknown = true,
        }
    }

    fn collect_declaration(
        &self,
        declaration: TypeDeclaration<'_, '_>,
        block: Block,
        collect: &mut Collect,
        aliases: &mut Vec<(bool, Span)>,
    ) {
        match declaration {
            TypeDeclaration::Interface(interface) => {
                collect.sibling = block == Block::Sibling;
                collect_members(&interface.body.body, collect);
            }
            TypeDeclaration::Alias(alias) => self.collect_alias(alias, block, collect, aliases),
        }
    }

    fn collect_alias(
        &self,
        alias: &TSTypeAliasDeclaration<'_>,
        block: Block,
        collect: &mut Collect,
        aliases: &mut Vec<(bool, Span)>,
    ) {
        let key = (block == Block::Sibling, alias.span);
        if aliases.contains(&key) {
            collect.unknown = true;
            return;
        }
        aliases.push(key);
        self.collect_type(&alias.type_annotation, block, collect, aliases);
    }

    fn symbol(&self, identifier: &IdentifierReference<'_>) -> Option<SymbolId> {
        let scoping = self.semantic.scoping();
        scoping
            .get_reference(identifier.reference_id.get()?)
            .symbol_id()
    }
}

#[derive(Clone, Copy)]
enum TypeDeclaration<'b, 'x> {
    Interface(&'b TSInterfaceDeclaration<'x>),
    Alias(&'b TSTypeAliasDeclaration<'x>),
}

/// The only top-level interface or type alias named `name`.
fn top_level_type<'b, 'x>(program: &'b Program<'x>, name: &str) -> Option<TypeDeclaration<'b, 'x>> {
    let mut found = None;
    for statement in &program.body {
        let declaration = match statement {
            Statement::TSInterfaceDeclaration(interface) => TypeDeclaration::Interface(interface),
            Statement::TSTypeAliasDeclaration(alias) => TypeDeclaration::Alias(alias),
            Statement::ExportDeclaration(export) => match &export.declaration {
                Declaration::TSInterfaceDeclaration(interface) => {
                    TypeDeclaration::Interface(interface)
                }
                Declaration::TSTypeAliasDeclaration(alias) => TypeDeclaration::Alias(alias),
                _ => continue,
            },
            _ => continue,
        };
        let declared = match declaration {
            TypeDeclaration::Interface(interface) => interface.id.name.as_str(),
            TypeDeclaration::Alias(alias) => alias.id.name.as_str(),
        };
        if declared == name {
            if found.is_some() {
                return None;
            }
            found = Some(declaration);
        }
    }
    found
}

/// The initializer of a top-level `const name = ...`.
fn top_level_const<'b, 'x>(program: &'b Program<'x>, name: &str) -> Option<&'b Expression<'x>> {
    program.body.iter().find_map(|statement| {
        let declaration = match statement {
            Statement::VariableDeclaration(declaration) => declaration,
            Statement::ExportDeclaration(export) => match &export.declaration {
                Declaration::VariableDeclaration(declaration) => declaration,
                _ => return None,
            },
            _ => return None,
        };
        if declaration.kind != VariableDeclarationKind::Const {
            return None;
        }
        declaration
            .declarations
            .iter()
            .find_map(|declarator| match &declarator.id {
                BindingPattern::BindingIdentifier(id) if id.name == name => {
                    declarator.init.as_ref()
                }
                _ => None,
            })
    })
}

fn collect_members(members: &[TSSignature<'_>], collect: &mut Collect) {
    for member in members {
        match member {
            TSSignature::TSCallSignatureDeclaration(signature) => {
                if signature.this_param.is_none() {
                    event_names(&signature.params, signature.span, collect);
                }
            }
            TSSignature::TSPropertySignature(property) => {
                // `move: [x: number, y: number]` carries `y` beyond one payload.
                let payload = match property
                    .type_annotation
                    .as_ref()
                    .map(|annotation| &annotation.type_annotation)
                {
                    Some(TSType::TSTupleType(tuple)) => {
                        tail_span(tuple.element_types.iter().map(GetSpan::span), 1)
                    }
                    _ => None,
                };
                collect.push_payload(type_key(&property.key), property.span, payload);
            }
            TSSignature::TSMethodSignature(method) => collect.push_payload(
                type_key(&method.key),
                method.span,
                tail_span(param_spans(&method.params), 1),
            ),
            _ => {}
        }
    }
}

/// A type member key: upstream accepts any `Identifier` (even computed) or
/// `Literal` key.
fn type_key(key: &PropertyKey<'_>) -> Option<CompactString> {
    match key {
        PropertyKey::StaticIdentifier(identifier) => Some(identifier.name.to_compact_string()),
        PropertyKey::Identifier(identifier) => Some(identifier.name.to_compact_string()),
        PropertyKey::StringLiteral(literal) | PropertyKey::StaticStringLiteral(literal) => {
            Some(crate::string_literal::owned(literal))
        }
        PropertyKey::NumericLiteral(literal) | PropertyKey::StaticNumericLiteral(literal) => {
            Some(literal.value.to_compact_string())
        }
        PropertyKey::BooleanLiteral(literal) => Some(literal.value.to_compact_string()),
        PropertyKey::BigIntLiteral(literal) | PropertyKey::StaticBigIntLiteral(literal) => {
            Some(literal.value.to_compact_string())
        }
        PropertyKey::NullLiteral(_) => Some(CompactString::new("null")),
        _ => None,
    }
}

/// Upstream's `extractEventNames`: literal types of the first parameter. Any
/// other parameter type declares nothing, and is not unknown.
fn event_names(params: &FormalParameters<'_>, span: Span, collect: &mut Collect) {
    let Some(first) = params.items.first() else {
        return;
    };
    if !matches!(first.pattern, BindingPattern::BindingIdentifier(_)) {
        return;
    }
    let Some(annotation) = first.type_annotation.as_ref() else {
        return;
    };
    let mut ty = &annotation.type_annotation;
    while let TSType::TSParenthesizedType(paren) = ty {
        ty = &paren.type_annotation;
    }
    let types = match ty {
        TSType::TSUnionType(union) => union.types.iter().collect(),
        ty => vec![ty],
    };
    // `(e: 'move', x: number, y: number)` carries `y` beyond one payload.
    let payload = tail_span(param_spans(params), 2);
    for ty in types {
        if let Some(name) = literal_type(ty) {
            collect.push_payload(Some(name), span, payload);
        }
    }
}

fn literal_type(ty: &TSType<'_>) -> Option<CompactString> {
    let TSType::TSLiteralType(literal) = ty else {
        return None;
    };
    match &literal.literal {
        TSLiteral::StringLiteral(literal) => Some(crate::string_literal::owned(literal)),
        TSLiteral::NumericLiteral(literal) => Some(literal.value.to_compact_string()),
        TSLiteral::BooleanLiteral(literal) => Some(literal.value.to_compact_string()),
        TSLiteral::BigIntLiteral(literal) => Some(literal.value.to_compact_string()),
        _ => None,
    }
}
