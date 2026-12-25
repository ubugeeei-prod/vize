//! Genuine file-owned DOM entry: literals need no framework binding access.

use vize_ir_l2::{expr::ExprRef, file::L2Ir, resolution::Occurrence};
use vize_ir_l3::decision::{DomL2IrAnalysis, dom::DomAnalysis, template::TemplateDomAnalysis};
use vize_shared_lib::id::NodeId;

use super::expression::ExpressionWriter;
use super::{DomError, DomErrorKind, encode};
use crate::expr::{
    AccessError, AccessProvider, AccessSpelling, EmitError, EmitErrorKind, write_expression,
};
use crate::write::{LinkSink, Writer};

/// Emit a render declaration from the sole checked file owner.
///
/// Static structure, retained literals and genuine bounded click bodies are
/// supported. Handler facts supply only event-parameter access. Declarations and
/// lexical visibility do not authorize Vue access, so every expression with
/// references is explicitly refused until its genuine runtime provider exists.
/// If/For and whole-SFC producer completeness remain separate prerequisites.
/// No partial writer is returned on any refusal. The immutable analysis keeps
/// the source, semantic diagnostics, factory scopes and original ASTs alive.
///
/// A caller cannot substitute a bare analysis or supply a context policy:
/// ```compile_fail
/// use vize_ir_l3::decision::DecisionAnalysis;
/// use vize_compiler_emitter::{targets::dom::emit_file, write::NoLinks};
/// fn substitute(analysis: &DecisionAnalysis<'_, '_>) { let _ = emit_file::<NoLinks>(analysis); }
/// ```
pub fn emit_file<L: LinkSink>(analysis: &DomL2IrAnalysis<'_, '_>) -> Result<Writer<L>, DomError> {
    encode(
        analysis.artifact().source(),
        analysis.policy(),
        analysis.tables(),
        analysis.dom(),
        FileExpressions {
            l2ir: analysis.l2ir(),
            facts: analysis.dom(),
        },
    )
}

/// Emit the original selected template through its moved completion view.
///
/// The same owner supplies File, artifact and existing sole-walk DOM facts.
/// No neutral analysis is extracted or rebuilt. Ordinary static structure is
/// supported, including the bounded owner-joined click body family; File
/// expressions retain the literal-only checks below. This
/// supplies no Vue read policy, script emission or whole-SFC completion.
///
/// A neutral File analysis cannot stand in for selected-root completion:
/// ```compile_fail
/// use vize_ir_l3::decision::DomL2IrAnalysis;
/// use vize_compiler_emitter::{targets::dom::emit_template, write::NoLinks};
/// fn substitute(analysis: &DomL2IrAnalysis<'_, '_>) {
///     let _ = emit_template::<NoLinks>(analysis);
/// }
/// ```
pub fn emit_template<L: LinkSink>(
    analysis: &TemplateDomAnalysis<'_, '_>,
) -> Result<Writer<L>, DomError> {
    encode(
        analysis.artifact().source(),
        analysis.policy(),
        analysis.tables(),
        analysis.dom(),
        FileExpressions {
            l2ir: analysis.l2ir(),
            facts: analysis.dom(),
        },
    )
}

// Constructed only by the two typed owner entries above. Callers cannot pair
// an arbitrary File with DOM rows or discard the selected completion wrapper.
struct FileExpressions<'s, 'owner, 'arena> {
    l2ir: &'owner L2Ir<'arena>,
    facts: Option<&'s DomAnalysis<'owner, 'arena>>,
}

impl ExpressionWriter for FileExpressions<'_, '_, '_> {
    fn write_handler<L: LinkSink>(
        &self,
        writer: &mut Writer<L>,
        node: NodeId,
        on: &vize_ir_l2::op::OnOp<'_>,
    ) -> Result<(), DomError> {
        super::handler::write(writer, self.l2ir, self.facts, node, on)
    }
    fn write<L: LinkSink>(
        &self,
        writer: &mut Writer<L>,
        node: NodeId,
        expression: ExprRef<'_>,
    ) -> Result<(), DomError> {
        let fail = |kind| DomError {
            node: Some(node),
            span: expression.span(),
            kind,
        };
        let ExprRef::Js(expression) = expression else {
            return Err(fail(DomErrorKind::UnsupportedExpression));
        };
        let row = self
            .facts
            .and_then(|facts| facts.file_expression(node))
            .ok_or_else(|| fail(DomErrorKind::MissingFileExpression))?;
        let resolution = row.resolution();
        if !core::ptr::eq(resolution.l2ir(), self.l2ir) || resolution.node() != node {
            return Err(fail(DomErrorKind::FileOwnerMismatch));
        }
        if !resolution.scope().is_some_and(|scope| {
            self.l2ir
                .scopes()
                .get(scope.index() as usize)
                .is_some_and(|record| record.id == scope)
        }) {
            return Err(fail(DomErrorKind::MissingFileScope));
        }
        let table = resolution
            .table()
            .ok_or_else(|| fail(DomErrorKind::MissingFileExpression))?;
        let retained = table.expression();
        let coordinates = match (retained.coordinates, expression.coordinates) {
            (None, None) => true,
            (Some(left), Some(right)) => core::ptr::eq(left, right),
            _ => false,
        };
        if !core::ptr::eq(retained.ast, expression.ast)
            || !core::ptr::eq(retained.source, expression.source)
            || retained.span != expression.span
            || !coordinates
        {
            return Err(fail(DomErrorKind::Expression(EmitError {
                span: expression.span,
                kind: EmitErrorKind::SourceMismatch,
            })));
        }
        if !expression.ast.is_literal() || !table.occurrences().is_empty() {
            return Err(fail(DomErrorKind::RuntimeAccessUnavailable));
        }
        // This policy is private and rejects every access. The real retained
        // literal and complete empty table were checked above, so it supplies
        // no context/ref/prop fallback and is never consulted for a binding.
        write_expression(writer, self.l2ir.artifact().source(), table, &NoReferences).map_err(
            |error| DomError {
                node: Some(node),
                span: error.span,
                kind: DomErrorKind::Expression(error),
            },
        )
    }
}

struct NoReferences;

impl AccessProvider for NoReferences {
    fn spelling(&self, _: &Occurrence<'_>) -> Result<AccessSpelling<'_>, AccessError> {
        Err(AccessError::MissingBinding)
    }
}

#[cfg(test)]
mod tests;
