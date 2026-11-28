use super::{
    RefOperandVisitor,
    scope::{
        Binding, Frame, collect_function_scope, collect_scope_bindings, expression_binding,
        prime_scope_bindings, record_binding_names, record_declaration,
    },
};
use oxc_ast::ast::{
    AssignmentExpression, BinaryExpression, BlockStatement, CallExpression, CatchClause, Class,
    ComputedMemberExpression, ConditionalExpression, DoWhileStatement, Expression, ForInStatement,
    ForOfStatement, ForStatement, ForStatementLeft, Function, FunctionBody, IfStatement,
    LogicalExpression, Program, Statement, StaticBlock, StaticMemberExpression, SwitchStatement,
    TaggedTemplateExpression, TemplateLiteral, UnaryExpression, UpdateExpression, WhileStatement,
};
use oxc_ast_visit::{
    Visit,
    walk::{
        walk_assignment_expression, walk_binary_expression, walk_block_statement,
        walk_call_expression, walk_catch_clause, walk_class, walk_computed_member_expression,
        walk_conditional_expression, walk_do_while_statement, walk_for_in_statement,
        walk_for_of_statement, walk_for_statement, walk_function, walk_function_body,
        walk_if_statement, walk_logical_expression, walk_program, walk_static_block,
        walk_static_member_expression, walk_template_literal, walk_unary_expression,
        walk_update_expression, walk_while_statement,
    },
};

use oxc_syntax::scope::ScopeFlags;

impl<'a> Visit<'a> for RefOperandVisitor<'_> {
    fn visit_program(&mut self, it: &Program<'a>) {
        self.scopes
            .push(collect_function_scope(&it.body, &self.scopes));
        walk_program(self, it);
        self.scopes.pop();
    }

    fn visit_function(&mut self, it: &Function<'a>, flags: ScopeFlags) {
        // Parameters shadow outer bindings of the same name (a param is never a
        // ref binding for our purposes), as do the function body's own locals.
        let mut frame = Frame::default();
        if let Some(id) = &it.id {
            frame.insert(id.name.as_str().into(), Binding::Other);
        }
        for param in &it.params.items {
            record_binding_names(&param.pattern, Binding::Other, &mut frame);
        }
        if let Some(rest) = &it.params.rest {
            record_binding_names(&rest.rest.argument, Binding::Other, &mut frame);
        }
        self.scopes.push(frame);
        walk_function(self, it, flags);
        self.scopes.pop();
    }

    fn visit_function_body(&mut self, it: &FunctionBody<'a>) {
        // Parameters run before the body and cannot see its local declarations.
        self.scopes
            .push(collect_function_scope(&it.statements, &self.scopes));
        walk_function_body(self, it);
        self.scopes.pop();
    }

    fn visit_static_block(&mut self, it: &StaticBlock<'a>) {
        self.scopes
            .push(collect_function_scope(&it.body, &self.scopes));
        walk_static_block(self, it);
        self.scopes.pop();
    }

    fn visit_switch_statement(&mut self, it: &SwitchStatement<'a>) {
        self.check_operand(&it.discriminant);
        self.visit_expression(&it.discriminant);
        let mut frame = Frame::default();
        for case in &it.cases {
            prime_scope_bindings(&case.consequent, &mut frame);
        }
        for case in &it.cases {
            for statement in &case.consequent {
                if let Statement::VariableDeclaration(declaration) = statement {
                    record_declaration(declaration, &mut frame, &self.scopes);
                }
            }
        }
        self.scopes.push(frame);
        for case in &it.cases {
            self.visit_switch_case(case);
        }
        self.scopes.pop();
    }

    fn visit_class(&mut self, it: &Class<'a>) {
        let mut frame = Frame::default();
        if let Some(id) = &it.id {
            frame.insert(id.name.as_str().into(), Binding::Other);
        }
        self.scopes.push(frame);
        walk_class(self, it);
        self.scopes.pop();
    }

    fn visit_arrow_function_expression(&mut self, it: &oxc_ast::ast::ArrowFunctionExpression<'a>) {
        let mut frame = Frame::default();
        for param in &it.params.items {
            record_binding_names(&param.pattern, Binding::Other, &mut frame);
        }
        if let Some(rest) = &it.params.rest {
            record_binding_names(&rest.rest.argument, Binding::Other, &mut frame);
        }
        self.scopes.push(frame);
        oxc_ast_visit::walk::walk_arrow_function_expression(self, it);
        self.scopes.pop();
    }

    fn visit_block_statement(&mut self, it: &BlockStatement<'a>) {
        self.scopes
            .push(collect_scope_bindings(&it.body, &self.scopes));
        walk_block_statement(self, it);
        self.scopes.pop();
    }

    fn visit_catch_clause(&mut self, it: &CatchClause<'a>) {
        let mut frame = Frame::default();
        if let Some(param) = &it.param {
            record_binding_names(&param.pattern, Binding::Other, &mut frame);
        }
        self.scopes.push(frame);
        walk_catch_clause(self, it);
        self.scopes.pop();
    }

    fn visit_for_statement(&mut self, it: &ForStatement<'a>) {
        // A `for (let x = ...; ...)` header introduces a scope around the test,
        // update, and body. Collect any bindings declared in the init.
        let mut frame = Frame::default();
        if let Some(oxc_ast::ast::ForStatementInit::VariableDeclaration(declaration)) = &it.init {
            record_declaration(declaration, &mut frame, &self.scopes);
        }
        self.scopes.push(frame);
        if let Some(test) = &it.test {
            self.check_operand(test);
        }
        walk_for_statement(self, it);
        self.scopes.pop();
    }

    fn visit_for_in_statement(&mut self, it: &ForInStatement<'a>) {
        let mut frame = Frame::default();
        if let ForStatementLeft::VariableDeclaration(declaration) = &it.left {
            record_declaration(declaration, &mut frame, &self.scopes);
        }
        self.scopes.push(frame);
        walk_for_in_statement(self, it);
        self.scopes.pop();
    }

    fn visit_for_of_statement(&mut self, it: &ForOfStatement<'a>) {
        let mut frame = Frame::default();
        if let ForStatementLeft::VariableDeclaration(declaration) = &it.left {
            record_declaration(declaration, &mut frame, &self.scopes);
        }
        self.scopes.push(frame);
        walk_for_of_statement(self, it);
        self.scopes.pop();
    }

    // --- Operator contexts ---

    fn visit_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
        if !matches!(it.property.name.as_str(), "value" | "effect") {
            self.check_operand(&it.object);
        }
        walk_static_member_expression(self, it);
    }

    fn visit_computed_member_expression(&mut self, it: &ComputedMemberExpression<'a>) {
        // An unknown computed key may deliberately address the ref object.
        // Static keys follow the same value/effect exemptions as dot access.
        if it
            .static_property_name()
            .map(crate::string_literal::js_text)
            .is_some_and(|name| !matches!(name, "value" | "effect"))
            || matches!(&it.expression, Expression::NumericLiteral(_))
        {
            self.check_operand(&it.object);
        }
        walk_computed_member_expression(self, it);
    }

    fn visit_update_expression(&mut self, it: &UpdateExpression<'a>) {
        // `count++`, `--count`: the target is read and written as a value.
        if let oxc_ast::ast::SimpleAssignmentTarget::AssignmentTargetIdentifier(id) = &it.argument
            && self.is_ref(&id.name)
        {
            self.report(id.span, &id.name);
        }
        walk_update_expression(self, it);
    }

    fn visit_assignment_expression(&mut self, it: &AssignmentExpression<'a>) {
        if let oxc_ast::ast::AssignmentTarget::AssignmentTargetIdentifier(id) = &it.left
            && self.is_ref(&id.name)
        {
            let replacement_is_ref = self
                .scopes
                .split_last()
                .is_some_and(|(local, outer)| expression_binding(&it.right, local, outer).is_ref());
            // Replacing a ref binding with another ref is allowed. Assigning an
            // ordinary value must write through `.value`; compound assignments
            // always read and write the wrapped value.
            if !it.operator.is_assign() || !replacement_is_ref {
                self.report(id.span, &id.name);
            }
        }
        if !it.operator.is_assign() {
            self.check_operand(&it.right);
        }
        walk_assignment_expression(self, it);
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if matches!(&it.callee, Expression::Identifier(identifier)
            if self.emit_bindings.contains(identifier.name.as_str()))
        {
            for argument in it.arguments.iter().skip(1) {
                if let Some(expression) = argument.as_expression() {
                    self.check_operand(expression);
                }
            }
        }
        walk_call_expression(self, it);
    }

    fn visit_unary_expression(&mut self, it: &UnaryExpression<'a>) {
        // `typeof count === "number"` tests the ref object too, so every unary
        // operator is checked like eslint-plugin-vue does.
        self.check_operand(&it.argument);
        walk_unary_expression(self, it);
    }

    fn visit_binary_expression(&mut self, it: &BinaryExpression<'a>) {
        self.check_operand(&it.left);
        self.check_operand(&it.right);
        walk_binary_expression(self, it);
    }

    fn visit_logical_expression(&mut self, it: &LogicalExpression<'a>) {
        // Only the left operand is tested; the right one is the selected value
        // (`injected ?? fallback`). A `let` ref may hold a reassigned value.
        if let Expression::Identifier(id) = it.left.without_parentheses()
            && self.binding(&id.name) == Binding::Ref
        {
            self.report(id.span, &id.name);
        }
        walk_logical_expression(self, it);
    }

    fn visit_tagged_template_expression(&mut self, it: &TaggedTemplateExpression<'a>) {
        // The tag receives the ref objects themselves; nothing is stringified.
        self.visit_expression(&it.tag);
        for expression in &it.quasi.expressions {
            self.visit_expression(expression);
        }
    }

    fn visit_conditional_expression(&mut self, it: &ConditionalExpression<'a>) {
        self.check_operand(&it.test);
        walk_conditional_expression(self, it);
    }

    fn visit_template_literal(&mut self, it: &TemplateLiteral<'a>) {
        for expression in &it.expressions {
            self.check_operand(expression);
        }
        walk_template_literal(self, it);
    }

    fn visit_if_statement(&mut self, it: &IfStatement<'a>) {
        self.check_operand(&it.test);
        walk_if_statement(self, it);
    }

    fn visit_while_statement(&mut self, it: &WhileStatement<'a>) {
        self.check_operand(&it.test);
        walk_while_statement(self, it);
    }

    fn visit_do_while_statement(&mut self, it: &DoWhileStatement<'a>) {
        self.check_operand(&it.test);
        walk_do_while_statement(self, it);
    }
}
