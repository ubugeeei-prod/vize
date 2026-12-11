//! AST-defined boolean contexts; expressions retain their authored ranges.
use crate::script_pass::{NodeRule, Root, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{
    ConditionalExpression, DoWhileStatement, Expression, ForStatement, IfStatement,
    LogicalExpression, UnaryExpression, WhileStatement,
};
use oxc_ast::{AstKind, AstType};
use oxc_span::GetSpan;
use oxc_syntax::operator::{LogicalOperator, UnaryOperator};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Condition {
    pub start: u32,
    pub end: u32,
}

pub(crate) struct Collector {
    pub(super) conditions: Vec<Condition>,
}

impl Collector {
    /// The conditions under `root`.
    pub(super) fn collect(root: Root<'_, '_>) -> Self {
        Self::continue_with(
            Self {
                conditions: Vec::new(),
            },
            root,
        )
    }

    /// Add the conditions under `root` to an existing collection.
    pub(super) fn continue_with(collector: Self, root: Root<'_, '_>) -> Self {
        match ScriptPass::walk(collector, root) {
            Some((collector, _)) => collector,
            None => Self {
                conditions: Vec::new(),
            },
        }
    }

    pub fn condition(&mut self, expression: &Expression<'_>) {
        match expression {
            Expression::ParenthesizedExpression(paren) => self.condition(&paren.expression),
            Expression::LogicalExpression(logical)
                if logical.operator != LogicalOperator::Coalesce =>
            {
                self.condition(&logical.left);
                self.condition(&logical.right);
            }
            Expression::UnaryExpression(unary) if unary.operator == UnaryOperator::LogicalNot => {
                self.condition(&unary.argument)
            }
            Expression::BinaryExpression(binary)
                if binary.operator.is_compare()
                    || binary.operator.is_equality()
                    || binary.operator.is_in()
                    || binary.operator.is_instance_of() => {}
            _ => {
                let span = expression.span();
                if span.end > span.start {
                    self.conditions.push(Condition {
                        start: span.start,
                        end: span.end,
                    });
                }
            }
        }
    }
}

impl<'a> Collector {
    fn on_if_statement(&mut self, node: &IfStatement<'a>) {
        self.condition(&node.test);
    }
    fn on_while_statement(&mut self, node: &WhileStatement<'a>) {
        self.condition(&node.test);
    }
    fn on_do_while_statement(&mut self, node: &DoWhileStatement<'a>) {
        self.condition(&node.test);
    }
    fn on_for_statement(&mut self, node: &ForStatement<'a>) {
        if let Some(test) = &node.test {
            self.condition(test);
        }
    }
    fn on_conditional_expression(&mut self, node: &ConditionalExpression<'a>) {
        self.condition(&node.test);
    }
    fn on_unary_expression(&mut self, node: &UnaryExpression<'a>) {
        if node.operator == UnaryOperator::LogicalNot {
            self.condition(&node.argument);
        }
    }
    fn on_logical_expression(&mut self, node: &LogicalExpression<'a>) {
        if node.operator != LogicalOperator::Coalesce {
            self.condition(&node.left);
        }
    }
}

impl<'a> NodeRule<'a> for Collector {
    const ENTER: &'static [AstType] = &[
        AstType::IfStatement,
        AstType::WhileStatement,
        AstType::DoWhileStatement,
        AstType::ForStatement,
        AstType::ConditionalExpression,
        AstType::UnaryExpression,
        AstType::LogicalExpression,
    ];
    const TYPES: TypeSyntax = TypeSyntax::All;

    fn enter(
        &mut self,
        kind: AstKind<'a>,
        _result: &mut crate::rules::script::ScriptLintResult,
    ) -> Walk {
        match kind {
            AstKind::IfStatement(it) => self.on_if_statement(it),
            AstKind::WhileStatement(it) => self.on_while_statement(it),
            AstKind::DoWhileStatement(it) => self.on_do_while_statement(it),
            AstKind::ForStatement(it) => self.on_for_statement(it),
            AstKind::ConditionalExpression(it) => self.on_conditional_expression(it),
            AstKind::UnaryExpression(it) => self.on_unary_expression(it),
            AstKind::LogicalExpression(it) => self.on_logical_expression(it),
            _ => {}
        }
        Walk::Children
    }
}
