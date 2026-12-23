//! Keeps a type the generator did not export out of the module's exports.
//!
//! TypeScript exports every typedef at the top level of a JavaScript module,
//! so `export *` of the component would clash with a project type of the same
//! name. A typedef inside a function or a block is local to it. Each private
//! type is therefore declared inside every function that names it. Constants
//! that name one become `var`s of a block, which the module still sees, and an
//! exported type that names one is the return type of a function.

use oxc_ast::ast::{
    BindingPattern, Declaration, ExportNamedDeclaration, Expression, IdentifierReference, Program,
    Statement, TSType, TSTypeAliasDeclaration, TSTypeQueryExprName, VariableDeclaration,
};
use oxc_ast_visit::Visit;
use oxc_span::{GetSpan, Span};
use vize_carton::{FxHashMap, FxHashSet, String as CompactString, cstr};

use super::super::super::tsx_syntax::rewrite::Part;
use super::Collector;

#[derive(Default)]
pub(super) struct Scopes {
    /// The private types an exported type names, by the start of its statement.
    types: FxHashMap<u32, Vec<Part>>,
    /// Starts of the constants that moved into a block, and their names.
    constants: FxHashMap<u32, CompactString>,
    /// Starts of the private types that left the top level.
    moved: FxHashSet<u32>,
}

enum Scope {
    /// The body of a function starts here.
    Function(u32),
    /// The constants from the first to the last one share a block.
    Block(Span),
    /// An exported type starts here.
    Type(u32),
}

struct PrivateType<'p, 'a> {
    alias: &'p TSTypeAliasDeclaration<'a>,
    /// Private types its own text names.
    names: Vec<usize>,
    /// Some statement that cannot hold a typedef names it.
    exposed: bool,
    declared: bool,
}

/// The private types some syntax names, in source order.
struct Names<'n> {
    private: &'n FxHashMap<&'n str, usize>,
    found: Vec<usize>,
}

impl<'a> Visit<'a> for Names<'_> {
    fn visit_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        if let Some(&index) = self.private.get(it.name.as_str()) {
            self.found.push(index);
        }
    }
}

fn close(types: &[PrivateType<'_, '_>], mut found: Vec<usize>) -> Vec<usize> {
    let mut closed = Vec::new();
    while let Some(index) = found.pop() {
        if !closed.contains(&index) {
            closed.push(index);
            found.extend(types.get(index).into_iter().flat_map(|it| &it.names));
        }
    }
    closed.sort_unstable();
    closed
}

/// The one name `statement` declares, when it has an explicit type.
fn typed_constant<'s>(statement: &'s Statement<'_>) -> Option<&'s str> {
    let Statement::VariableDeclaration(variable) = statement else {
        return None;
    };
    match variable.declarations.as_slice() {
        [only] if only.type_annotation.is_some() => match &only.id {
            BindingPattern::BindingIdentifier(id) => Some(id.name.as_str()),
            _ => None,
        },
        _ => None,
    }
}

fn is_exported_type(statement: &Statement<'_>) -> bool {
    matches!(
        statement,
        Statement::ExportNamedDeclaration(export) if matches!(
            &export.declaration,
            Some(Declaration::TSTypeAliasDeclaration(alias)) if alias.type_parameters.is_none()
        )
    )
}

impl Collector<'_> {
    /// Move the private types of `program` into the scopes that name them.
    pub(super) fn scope_private_types(&mut self, program: &Program<'_>) {
        let mut types = Vec::new();
        let mut private = FxHashMap::default();
        for statement in &program.body {
            if let Statement::TSTypeAliasDeclaration(alias) = statement
                && !self.is_authored(alias.span)
            {
                private.insert(alias.id.name.as_str(), types.len());
                types.push(PrivateType {
                    alias,
                    names: Vec::new(),
                    exposed: false,
                    declared: false,
                });
            }
        }
        if types.is_empty() {
            return;
        }
        let names = |visit: &mut dyn FnMut(&mut Names<'_>)| {
            let mut names = Names {
                private: &private,
                found: Vec::new(),
            };
            visit(&mut names);
            names.found
        };
        for item in &mut types {
            item.names = names(&mut |it| it.visit_ts_type_alias_declaration(item.alias));
        }
        let mut scopes: Vec<(Scope, Vec<usize>)> = Vec::new();
        let mut exposed = Vec::new();
        // The last scope is a block that the next constant can join.
        let mut open = false;
        for statement in &program.body {
            let span = statement.span();
            match statement {
                Statement::TSTypeAliasDeclaration(alias) if !self.is_authored(alias.span) => {
                    continue;
                }
                Statement::FunctionDeclaration(function) => {
                    exposed.extend(names(&mut |it| {
                        if let Some(parameters) = &function.type_parameters {
                            it.visit_ts_type_parameter_declaration(parameters);
                        }
                        it.visit_formal_parameters(&function.params);
                        if let Some(returns) = &function.return_type {
                            it.visit_ts_type_annotation(returns);
                        }
                    }));
                    if let Some(body) = &function.body {
                        let found = names(&mut |it| it.visit_function_body(body));
                        scopes.push((Scope::Function(body.span.start + 1), found));
                    }
                }
                _ => {
                    let found = names(&mut |it| it.visit_statement(statement));
                    if let Some(name) = typed_constant(statement).filter(|_| !found.is_empty()) {
                        self.scopes.constants.insert(span.start, name.into());
                        if let Some((Scope::Block(block), all)) = scopes.last_mut().filter(|_| open)
                        {
                            block.end = span.end;
                            all.extend(found);
                        } else {
                            scopes.push((Scope::Block(span), found));
                        }
                        open = true;
                        continue;
                    } else if is_exported_type(statement) {
                        scopes.push((Scope::Type(span.start), found));
                    } else {
                        exposed.extend(found);
                    }
                }
            }
            open = false;
        }
        for index in close(&types, exposed) {
            if let Some(item) = types.get_mut(index) {
                item.exposed = true;
            }
        }
        for (scope, found) in scopes {
            let mut parts = Vec::new();
            for index in close(&types, found) {
                let Some(item) = types.get_mut(index).filter(|item| !item.exposed) else {
                    continue;
                };
                parts.push(Part::text("\n"));
                let first = !std::mem::replace(&mut item.declared, true);
                parts.extend(
                    self.typedef_parts(item.alias)
                        .into_iter()
                        .map(|part| match part {
                            Part::Type(moved) if !first => Part::Copy(moved),
                            part => part,
                        }),
                );
            }
            match scope {
                Scope::Function(start) => self.insert(start, parts),
                Scope::Block(block) => {
                    parts.insert(0, Part::text("{"));
                    parts.push(Part::text("\n"));
                    self.insert(block.start, parts);
                    self.insert(block.end, vec![Part::text("\n}")]);
                }
                Scope::Type(start) if !parts.is_empty() => {
                    self.scopes.types.insert(start, parts);
                }
                Scope::Type(_) => {}
            }
        }
        for item in types.iter().filter(|item| !item.exposed) {
            self.replace(item.alias.span.start, item.alias.span.end, Vec::new());
            self.scopes.moved.insert(item.alias.span.start);
        }
    }

    pub(super) fn is_in_block(&self, it: &VariableDeclaration<'_>) -> bool {
        self.scopes.constants.contains_key(&it.span.start)
    }

    /// `const a: typeof b = null as any`, where a block declares `b`. A
    /// declaration file cannot name `b`, so `a` takes its type from the value.
    pub(super) fn repeats_block_constant(&self, it: &VariableDeclaration<'_>) -> Option<&str> {
        let declarator = it.declarations.first()?;
        let TSType::TSTypeQuery(query) = &declarator.type_annotation.as_deref()?.type_annotation
        else {
            return None;
        };
        let TSTypeQueryExprName::IdentifierReference(name) = &query.expr_name else {
            return None;
        };
        if let Some(value) = &declarator.init {
            let Expression::TSAsExpression(value) = value else {
                return None;
            };
            if !matches!(value.type_annotation, TSType::TSAnyKeyword(_)) {
                return None;
            }
        }
        self.scopes
            .constants
            .iter()
            .find(|(start, constant)| **start < it.span.start && constant.as_str() == name.name)
            .map(|(_, constant)| constant.as_str())
    }

    /// An exported type keeps its name: the function declares it under the
    /// same one, so messages still print it.
    pub(super) fn scoped_type(
        &mut self,
        it: &ExportNamedDeclaration<'_>,
        alias: &TSTypeAliasDeclaration<'_>,
    ) -> bool {
        let Some(mut parts) = self.scopes.types.remove(&it.span.start) else {
            return false;
        };
        let name = alias.id.name.as_str();
        let function = cstr!("__vize_type_{name}");
        parts.insert(0, Part::Text(cstr!("function {function}() {{")));
        parts.push(Part::text("\n"));
        parts.extend(self.typedef_parts(alias));
        parts.push(Part::Text(cstr!(
            "\nreturn /** @type {{{name}}} */ (/** @type {{any}} */ (null));\n}}\n/** @typedef {{ReturnType<typeof {function}>}} {name} */ void 0;"
        )));
        self.replace(it.span.start, it.span.end, parts);
        true
    }

    pub(super) fn is_moved(&self, alias: Span) -> bool {
        self.scopes.moved.contains(&alias.start)
    }
}
