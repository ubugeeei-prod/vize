//! Admit the actual private factory resolution, without another AST walk.

use super::{DomBuilder, DomExpressionAnalysis, DomUnsupported, ValueKind};
use crate::decision::dom::file::{DomL2IrExpression, matches_expression};
use crate::decision::dom::vue::policy::FileReads;
use crate::decision::dom::vue::{VueReadKind, VueRenderExpression, VueRenderRead};
use alloc::vec::Vec;
use vize_ir_l2::{expr::JsExpr, file::Namespace};
use vize_shared_lib::id::NodeId;

impl<'owner, 'arena, F: DomExpressionAnalysis, R: FileReads<'owner, 'arena>>
    DomBuilder<'_, 'owner, 'arena, F, R>
{
    pub(super) fn file_value(
        &mut self,
        node: NodeId,
        expression: &JsExpr<'arena>,
    ) -> Option<ValueKind> {
        let file = self.file?;
        let Some(resolution) = file
            .expression(node)
            .filter(|row| matches_expression(*row, expression))
        else {
            self.reject(node, expression.span, DomUnsupported::FileExpression);
            return None;
        };
        if !resolution.scope().is_some_and(|scope| {
            file.scopes()
                .get(scope.index() as usize)
                .is_some_and(|record| record.id == scope)
        }) {
            self.reject(node, expression.span, DomUnsupported::FileScope);
            return None;
        };
        if let Some(rejected) = refusal::refusal(file, node, expression, R::SELECTED_SETUP) {
            self.reject(rejected.node, rejected.span, rejected.reason);
            return None;
        }
        if self.in_original_for_body()
            && expression
                .ast
                .get_identifier_reference()
                .is_some_and(|identifier| expression.source != identifier.name.as_str())
        {
            self.reject(node, expression.span, DomUnsupported::ForBody);
            return None;
        }
        let table = resolution.table()?;
        // These identities were resolved by the actual minting factory. Check
        // recorded declarations only, rather than rerunning scope/name lookup.
        let mut reads = Vec::new();
        for occurrence in table.occurrences() {
            let Some(binding) = resolution
                .binding(occurrence.binding)
                .filter(|binding| resolution.accepts(*binding))
            else {
                self.reject(node, expression.span, DomUnsupported::FileBinding);
                return None;
            };
            let script = binding.declaration().is_some_and(|declaration| {
                declaration.namespace == Namespace::Value && declaration.name == occurrence.name
            });
            let original_alias = if script {
                None
            } else {
                self.for_alias(resolution, expression, occurrence, binding)
            };
            if !script && original_alias.is_none() {
                self.reject(node, expression.span, DomUnsupported::FileBinding);
                return None;
            }
            if R::RECORD {
                let Some(kind) =
                    original_alias.or_else(|| self.reads.classify(occurrence, binding))
                else {
                    self.reject(node, expression.span, DomUnsupported::VueReadAccess);
                    return None;
                };
                reads.push(VueRenderRead {
                    occurrence,
                    binding,
                    kind,
                });
            }
        }
        if self.in_original_for_body()
            && !(expression.ast.is_identifier_reference()
                && matches!(reads.as_slice(), [read] if matches!(read.kind, VueReadKind::ForValue | VueReadKind::ForKey)))
        {
            self.reject(node, expression.span, DomUnsupported::ForBody);
            return None;
        }
        // A direct identifier has no call/member descendants whose behavior
        // could vary despite immutable reads. Complete read lists alone do not
        // prove purity or constant evaluation of a compound expression.
        let constant_read = expression.ast.is_identifier_reference()
            && matches!(reads.as_slice(), [read] if read.kind == VueReadKind::SetupConst);
        let value = if expression.ast.is_literal() || constant_read {
            ValueKind::LiteralConstant
        } else if !table.occurrences().is_empty() {
            ValueKind::FileDependent
        } else {
            self.reject(node, expression.span, DomUnsupported::Expression);
            return None;
        };
        self.facts
            .file_expressions
            .insert(node, DomL2IrExpression { resolution });
        if R::RECORD {
            self.facts.vue_expressions.insert(
                node,
                VueRenderExpression {
                    resolution,
                    reads,
                    value,
                },
            );
        }
        Some(value)
    }
}

mod refusal;
