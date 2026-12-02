//! Template-expression projection through the L4 emission document (P4-5b).
//!
//! Template value expressions are emitted by the JS [`ExprDialect`]
//! into one [`EmitDocument`]. The document's links are the [`ProjectionMapping`]
//! rows, so the projection has no mapping model of its own. [`ExprRef::Opaque`]
//! keeps the pessimal answers: nothing is enumerated, it is not constant, it
//! is emitted verbatim, and every inner range maps to the whole expression.

use oxc_ast::ast::{ArrowFunctionExpression, Class, Expression, Function, IdentifierReference};
use oxc_ast_visit::Visit;
use oxc_ast_visit::walk::{walk_arrow_function_expression, walk_class, walk_function};
use oxc_syntax::scope::ScopeFlags;
use vize_atelier_core::codegen::document::EmitDocument;
use vize_carton::{Allocator, Span, String};
use vize_l1_to_l2::lower;
use vize_l2::expr::{ExprDialect, ExprRef};
use vize_l2::op::{DynamicName, Op, Region};

mod bindings;
mod render_expr;
mod slot_probe;
use bindings::project_bindings;

use crate::virtual_ts::ProjectionMapping;

/// Project `source`'s template expressions into mapping rows.
pub fn project_template_expressions(source: &str) -> ProjectionMapping {
    let allocator = Allocator::new();
    let (tree, errors) = vize_l1::markup::parse(&allocator, source);
    let lowered = lower(&allocator, &tree, &errors);
    let document = project_template_expression_document(&lowered.artifact.root);
    ProjectionMapping::from_emit_document(&document)
}

/// Emit expression text and authored links from an already lowered L2 region.
///
/// Callers that own the L2 tree can reuse it instead of parsing and lowering
/// the template again. The document contains expression projections only;
/// it is not yet the checker's complete virtual TypeScript module.
pub fn project_template_expression_document(region: &Region<'_>) -> EmitDocument {
    let mut document = EmitDocument::new(true);
    project_region(&mut document, &JsDialect, region);
    document
}

fn project_region<D: ExprDialect>(document: &mut EmitDocument, dialect: &D, region: &Region<'_>) {
    for op in &region.ops {
        project_op(document, dialect, op);
    }
}

fn project_op<D: ExprDialect>(document: &mut EmitDocument, dialect: &D, op: &Op<'_>) {
    match op {
        Op::Element(element) => {
            project_bindings(document, dialect, &element.bindings);
            project_region(document, dialect, &element.children);
        }
        Op::Component(component) => {
            slot_probe::project_callee(document, dialect, component);
            project_bindings(document, dialect, &component.bindings);
            project_region(document, dialect, &component.children);
        }
        Op::Interpolation(interpolation) | Op::ChildValue(interpolation) => {
            project_expr(document, dialect, interpolation.expression);
        }
        Op::If(if_op) => {
            for branch in &if_op.branches {
                if let Some(condition) = branch.condition {
                    project_expr(document, dialect, condition);
                }
                project_region(document, dialect, &branch.region);
            }
        }
        Op::And(and) => {
            project_expr(document, dialect, and.left);
            project_region(document, dialect, &and.region);
        }
        Op::RenderExpr(host) => render_expr::project(document, dialect, host),
        Op::SlotProbeLate(probe) | Op::SlotProbeOnce(probe) => {
            slot_probe::project(document, dialect, probe)
        }
        Op::RenderSlotProbeOnce(host) => render_expr::project(document, dialect, host),
        Op::DefaultSlotValue(host) | Op::SlotObjectProperties(host) => {
            render_expr::project(document, dialect, host)
        }
        Op::For(for_op) => {
            project_expr(document, dialect, for_op.binding.source);
            for region in for_op.regions() {
                project_region(document, dialect, region);
            }
        }
        // Original head expressions remain with their File owner.
        Op::OriginalFor(for_op) => project_region(document, dialect, &for_op.region),
        Op::Slot(slot) => {
            project_name(document, dialect, Some(slot.name));
            project_bindings(document, dialect, &slot.bindings);
            project_region(document, dialect, &slot.fallback);
        }
        Op::Text(_) | Op::Comment(_) => {}
    }
}

/// Dynamic names are expressions; static names are syntax, not references.
fn project_name<D: ExprDialect>(
    document: &mut EmitDocument,
    dialect: &D,
    name: Option<DynamicName<'_>>,
) {
    if let Some(DynamicName::Dynamic(expr)) = name {
        project_expr(document, dialect, expr);
    }
}

/// Emit one expression and record the authored range [`ExprDialect::map_span`]
/// answers for the emitted text.
fn project_expr<D: ExprDialect>(document: &mut EmitDocument, dialect: &D, expr: ExprRef<'_>) {
    let mut generated = String::default();
    if dialect.emit(expr, &mut generated).is_err() || generated.is_empty() {
        return;
    }
    let inner_end = u32::try_from(generated.len()).unwrap_or(u32::MAX);
    let authored = dialect.map_span(expr, Span::new(0, inner_end));
    if authored.is_empty() {
        return;
    }
    if !document.is_empty() {
        document.push_str("\n");
    }
    document.push_linked(&generated, authored);
}

/// The JS expression dialect. Opaque answers are the pessimal laws and are
/// not refined from the text.
struct JsDialect;

impl ExprDialect for JsDialect {
    fn enumerate_bindings(&self, expr: ExprRef<'_>, each: &mut dyn FnMut(&str)) {
        let ExprRef::Js(js) = expr else {
            return;
        };
        let mut names = Names { each, depth: 0 };
        names.visit_expression(js.ast);
    }

    fn bindings_are_exact(&self, expr: ExprRef<'_>) -> bool {
        let ExprRef::Js(js) = expr else {
            return false;
        };
        let mut probe = ScopeProbe { found: false };
        probe.visit_expression(js.ast);
        !probe.found
    }

    fn is_constant(&self, expr: ExprRef<'_>) -> bool {
        match expr {
            ExprRef::Js(js) => is_constant_expr(js.ast),
            ExprRef::Opaque(_) | ExprRef::Filter(_) | ExprRef::Foreign(_) => false,
        }
    }

    fn map_span(&self, expr: ExprRef<'_>, inner: Span) -> Span {
        let span = expr.span();
        // An opaque expression has no structure to localize inside.
        if matches!(expr, ExprRef::Opaque(_)) {
            return span;
        }
        let Some(len) = u32::try_from(expr.source().len()).ok() else {
            return span;
        };
        if len == span.len() && inner.start <= inner.end && inner.end <= len {
            Span::new(span.start + inner.start, span.start + inner.end)
        } else {
            span
        }
    }

    fn emit(
        &self,
        expr: ExprRef<'_>,
        out: &mut dyn core::fmt::Write,
    ) -> Result<(), core::fmt::Error> {
        match expr {
            ExprRef::Js(js) => out.write_str(js.source),
            ExprRef::Filter(filter) => out.write_str(filter.source),
            // Pessimal law 5: verbatim, or refusal. Never a fixed-up spelling.
            ExprRef::Opaque(opaque) => out.write_str(opaque.source),
            ExprRef::Foreign(_) => Err(core::fmt::Error),
        }
    }
}

fn is_constant_expr(expr: &Expression<'_>) -> bool {
    match expr {
        Expression::BooleanLiteral(_)
        | Expression::NullLiteral(_)
        | Expression::NumericLiteral(_)
        | Expression::StringLiteral(_)
        | Expression::BigIntLiteral(_) => true,
        Expression::TemplateLiteral(template) => template.expressions.is_empty(),
        Expression::ParenthesizedExpression(inner) => is_constant_expr(&inner.expression),
        _ => false,
    }
}

struct Names<'a> {
    each: &'a mut dyn FnMut(&str),
    depth: u32,
}

impl Visit<'_> for Names<'_> {
    fn visit_identifier_reference(&mut self, ident: &IdentifierReference<'_>) {
        if self.depth == 0 {
            (self.each)(ident.name.as_str());
        }
    }

    fn visit_function(&mut self, function: &Function<'_>, flags: ScopeFlags) {
        self.depth += 1;
        walk_function(self, function, flags);
        self.depth -= 1;
    }

    fn visit_arrow_function_expression(&mut self, arrow: &ArrowFunctionExpression<'_>) {
        self.depth += 1;
        walk_arrow_function_expression(self, arrow);
        self.depth -= 1;
    }

    fn visit_class(&mut self, class: &Class<'_>) {
        self.depth += 1;
        walk_class(self, class);
        self.depth -= 1;
    }
}

struct ScopeProbe {
    found: bool,
}

impl Visit<'_> for ScopeProbe {
    fn visit_function(&mut self, function: &Function<'_>, flags: ScopeFlags) {
        self.found = true;
        walk_function(self, function, flags);
    }

    fn visit_arrow_function_expression(&mut self, arrow: &ArrowFunctionExpression<'_>) {
        self.found = true;
        walk_arrow_function_expression(self, arrow);
    }

    fn visit_class(&mut self, class: &Class<'_>) {
        self.found = true;
        walk_class(self, class);
    }
}

#[cfg(test)]
mod tests;
