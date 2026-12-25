//! Finds the TypeScript syntax the generator wrote and spells it as JSDoc.

use std::ops::Range;

use oxc_ast::ast::{
    BindingPattern, Expression, FormalParameters, Function, Program, TSThisParameter,
    TSTypeAliasDeclaration, TSTypeAnnotation, TSTypeParameterDeclaration,
    TSTypeParameterInstantiation,
};
use oxc_ast_visit::Visit;
use oxc_span::{GetSpan, Span};
use vize_carton::cstr;

use super::super::tsx_syntax::rewrite::{Part, Splice};

mod declarations;
mod documentation;
mod scopes;
mod templates;
mod visit;
pub(super) use declarations::export_private_types;
use scopes::Scopes;

const ANY_VALUE: &str = " = /** @type {any} */ (null)";

/// What becomes of the types that the generated module does not export.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum PrivateTypes {
    /// Declared where they are used, so they stay private.
    Scoped,
    /// Left at the top level, where a declaration file can name them.
    Exported,
}

pub(super) struct Collector<'s> {
    code: &'s str,
    /// Sorted and disjoint.
    authored: Vec<Range<usize>>,
    /// Sorted.
    comments: Vec<Range<usize>>,
    splices: Vec<Splice>,
    /// A method's comment belongs before its key, not before its parameters.
    method_start: Option<u32>,
    scopes: Scopes,
    unsupported: bool,
}

impl<'s> Collector<'s> {
    pub(super) fn new(
        code: &'s str,
        authored: Vec<Range<usize>>,
        comments: Vec<Range<usize>>,
    ) -> Self {
        Self {
            code,
            authored,
            comments,
            splices: Vec::new(),
            method_start: None,
            scopes: Scopes::default(),
            unsupported: false,
        }
    }

    /// The edits and the old comments.
    pub(super) fn collect(
        mut self,
        program: &Program<'_>,
        private: PrivateTypes,
    ) -> Option<(Vec<Splice>, Vec<Range<usize>>)> {
        if private == PrivateTypes::Scoped {
            self.scope_private_types(program);
        }
        self.visit_program(program);
        self.hoist_imports(&program.body);
        self.unsupported |= self.moves_multiline_template(program);
        (!self.unsupported).then_some((self.splices, self.comments))
    }

    fn is_authored(&self, span: Span) -> bool {
        let index = self
            .authored
            .partition_point(|range| range.start <= span.start as usize);
        index
            .checked_sub(1)
            .and_then(|index| self.authored.get(index))
            .is_some_and(|range| span.end as usize <= range.end)
    }

    /// An authored script may end without a semicolon, and a comment at the
    /// start of the next statement is followed by a parenthesis that would call
    /// its last expression. `first` is the first splice of that statement.
    fn separate(&mut self, start: u32, first: usize) {
        let start = start as usize;
        let same = |splice: &Splice| splice.old.start == start;
        if let Some(index) = self.splices.iter().skip(first).position(same) {
            self.splices.insert(
                first + index,
                Splice {
                    old: start..start,
                    parts: vec![Part::text(";")],
                },
            );
        }
    }

    fn insert(&mut self, at: u32, parts: Vec<Part>) {
        self.replace(at, at, parts);
    }

    fn replace(&mut self, start: u32, end: u32, parts: Vec<Part>) {
        self.splices.push(Splice {
            old: start as usize..end as usize,
            parts,
        });
    }

    fn text(&self, span: Span) -> &'s str {
        self.code
            .get(span.start as usize..span.end as usize)
            .unwrap_or_default()
    }

    /// Syntax this pass has no JSDoc form for. Authored syntax is not its own.
    fn refuse(&mut self, span: Span) {
        self.unsupported |= !self.is_authored(span);
    }

    /// `/** @type {T} */ (` before `expression`, and `)` in place of what
    /// follows it in `whole`.
    fn cast(&mut self, whole: Span, expression: &Expression<'_>, mut parts: Vec<Part>) {
        parts.push(Part::text("} */ ("));
        self.insert(expression.span().start, parts);
        self.visit_expression(expression);
        self.replace(expression.span().end, whole.end, vec![Part::text(")")]);
    }

    /// `callee<T>` becomes `/** @type {typeof callee<T>} */ (callee)`.
    fn instantiate(&mut self, callee: &Expression<'_>, arguments: &TSTypeParameterInstantiation) {
        if self.is_authored(arguments.span) {
            return self.visit_expression(callee);
        }
        if !is_entity_name(callee) {
            self.unsupported = true;
            return;
        }
        self.insert(
            callee.span().start,
            vec![
                Part::text("/** @type {typeof "),
                Part::Text(self.text(callee.span()).into()),
                Part::Type(range(arguments.span)),
                Part::text("} */ ("),
            ],
        );
        self.replace(
            arguments.span.start,
            arguments.span.end,
            vec![Part::text(")")],
        );
    }

    fn templates(&self, declaration: Option<&TSTypeParameterDeclaration>, parts: &mut Vec<Part>) {
        for parameter in declaration.into_iter().flat_map(|it| &it.params) {
            parts.push(Part::text("@template "));
            if let Some(constraint) = &parameter.constraint {
                parts.push(Part::text("{"));
                parts.push(Part::Type(range(constraint.span())));
                parts.push(Part::text("} "));
            }
            if parameter.r#const {
                parts.push(Part::text("const "));
            }
            let name = parameter.name.name.as_str();
            if let Some(default) = &parameter.default {
                parts.push(Part::Text(cstr!("[{name}=")));
                parts.push(Part::Type(range(default.span())));
                parts.push(Part::text("] "));
            } else {
                parts.push(Part::Text(cstr!("{name} ")));
            }
        }
    }

    /// A typedef. TypeScript reads one only from a comment that leads its line
    /// and a statement, so it ends in an empty one.
    fn typedef(&mut self, whole: Span, alias: &TSTypeAliasDeclaration<'_>) {
        let line = self
            .code
            .get(..whole.start as usize)
            .and_then(|before| before.rsplit('\n').next())
            .unwrap_or_default();
        let mut parts = Vec::new();
        if !line.trim().is_empty() {
            parts.push(Part::text("\n"));
        }
        parts.extend(self.typedef_parts(alias));
        self.replace(whole.start, whole.end, parts);
    }

    fn typedef_parts(&self, alias: &TSTypeAliasDeclaration<'_>) -> Vec<Part> {
        let mut parts = vec![Part::text("/** ")];
        self.templates(alias.type_parameters.as_deref(), &mut parts);
        if let Some(properties) = self.documented_properties(&alias.type_annotation) {
            parts.push(Part::Text(cstr!("@typedef {{object}} {}", alias.id.name)));
            parts.extend(properties);
            parts.push(Part::text("\n */ void 0;"));
        } else {
            parts.push(Part::text("@typedef {"));
            parts.push(Part::Type(range(alias.type_annotation.span())));
            parts.push(Part::Text(cstr!("}} {} */ void 0;", alias.id.name)));
        }
        parts
    }

    fn signature(
        &mut self,
        at: u32,
        type_parameters: Option<&TSTypeParameterDeclaration<'_>>,
        this: Option<&TSThisParameter<'_>>,
        params: &FormalParameters<'_>,
        returns: Option<&TSTypeAnnotation<'_>>,
    ) {
        let type_parameters = type_parameters.filter(|it| !self.is_authored(it.span));
        let this = this.filter(|it| !self.is_authored(it.span));
        let returns = returns.filter(|it| !self.is_authored(it.span));
        // An inline `@type {T=}` does not make its argument optional, so an
        // optional parameter is named in a bracketed `@param` instead.
        let mut optional = Vec::new();
        for parameter in &params.items {
            let Some(annotation) = parameter
                .type_annotation
                .as_deref()
                .filter(|annotation| parameter.optional && !self.is_authored(annotation.span))
            else {
                continue;
            };
            match &parameter.pattern {
                BindingPattern::BindingIdentifier(id) => {
                    optional.push((id.name.as_str(), annotation))
                }
                _ => self.unsupported = true,
            }
        }
        if type_parameters.is_none() && this.is_none() && returns.is_none() && optional.is_empty() {
            return;
        }
        let mut parts = vec![Part::text("/** ")];
        self.templates(type_parameters, &mut parts);
        if let Some(annotation) = this.and_then(|this| this.type_annotation.as_deref()) {
            parts.push(Part::text("@this {"));
            parts.push(Part::Type(range(annotation.type_annotation.span())));
            parts.push(Part::text("} "));
        }
        for (name, annotation) in optional {
            parts.push(Part::text("@param {"));
            parts.push(Part::Type(range(annotation.type_annotation.span())));
            parts.push(Part::Text(cstr!("}} [{name}] ")));
        }
        if let Some(returns) = returns {
            parts.push(Part::text("@returns {"));
            parts.push(Part::Type(range(returns.type_annotation.span())));
            parts.push(Part::text("} "));
        }
        parts.push(Part::text("*/ "));
        self.insert(at, parts);
        if let Some(type_parameters) = type_parameters {
            let span = type_parameters.span;
            self.replace(span.start, span.end, Vec::new());
        }
        if let Some(this) = this {
            let next = params
                .items
                .first()
                .map(|item| item.span.start)
                .or_else(|| params.rest.as_ref().map(|rest| rest.span.start));
            self.replace(this.span.start, next.unwrap_or(this.span.end), Vec::new());
        }
        if let Some(returns) = returns {
            self.replace(returns.span.start, returns.span.end, Vec::new());
        }
    }

    /// The overload signatures of one function become one typed constant.
    fn overloads(&mut self, functions: &[&Function<'_>]) {
        let mut parts = vec![Part::text("const /** @type {{ ")];
        let mut name = None;
        for function in functions.iter().filter(|it| it.body.is_none()) {
            name = name.or(function.id.as_ref().map(|id| id.name.as_str()));
            let start = function
                .type_parameters
                .as_ref()
                .map_or(function.params.span.start, |it| it.span.start);
            let end = function
                .return_type
                .as_ref()
                .map_or(function.params.span.end, |it| it.span.end);
            parts.push(Part::Type(start as usize..end as usize));
            parts.push(Part::text("; "));
        }
        let (Some(name), Some((first, rest))) = (name, functions.split_first()) else {
            self.unsupported = true;
            return;
        };
        parts.push(Part::Text(cstr!("}}}} */ {name}{ANY_VALUE};")));
        self.replace(first.span.start, first.span.end, parts);
        for function in rest {
            self.replace(function.span.start, function.span.end, Vec::new());
        }
    }
}

fn range(span: Span) -> Range<usize> {
    span.start as usize..span.end as usize
}

fn is_entity_name(expression: &Expression<'_>) -> bool {
    match expression {
        Expression::Identifier(_) => true,
        Expression::StaticMemberExpression(member) => {
            !member.optional && is_entity_name(&member.object)
        }
        _ => false,
    }
}
