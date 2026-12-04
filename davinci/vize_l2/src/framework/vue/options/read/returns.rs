//! Resolve returned names against the actual function's declarations. The
//! ordinary direct-object path needs no scope storage or additional parse.

use super::{Authored, Reads, Target, wrapped};
use alloc::vec::Vec;
use oxc_ast::ast::{
    BindingPattern, Expression, ForStatementInit, ForStatementLeft, FormalParameters,
    ObjectExpression, Statement, VariableDeclaration, VariableDeclarationKind,
};

impl<'a> Reads<'a> {
    pub(super) fn returned(
        &mut self,
        value: &Expression<'a>,
        authored: Authored<'_>,
        out: &mut Vec<Target<'a>>,
    ) {
        let (statements, params, name) = match wrapped(value) {
            Expression::ArrowFunctionExpression(arrow) if arrow.expression => {
                if let Some(Statement::ExpressionStatement(body)) = arrow.body.statements.first() {
                    if let Expression::Identifier(id) = &body.expression {
                        if !parameter_binds(&arrow.params, id.name.as_str()) {
                            out.push(Target::Binding(id.name.as_str()));
                        }
                    } else {
                        self.candidate(&body.expression, authored, out);
                    }
                }
                return;
            }
            Expression::ArrowFunctionExpression(arrow) => {
                (&arrow.body.statements, &arrow.params, None)
            }
            Expression::FunctionExpression(function) => match &function.body {
                Some(body) => (&body.statements, &function.params, function.id.as_ref()),
                None => return,
            },
            Expression::ObjectExpression(object) => {
                out.push(Target::Object(self.object(object, false, authored)));
                return;
            }
            Expression::Identifier(id) => {
                out.push(Target::Binding(id.name.as_str()));
                return;
            }
            _ => return,
        };
        // A tail-name method normally has one direct return. The scope lookup
        // reads that body once; an earlier return selects the original loop.
        if statements.len() > 1
            && name.is_none()
            && params.items.is_empty()
            && params.rest.is_none()
            && let Some(Statement::ReturnStatement(ret)) = statements.last()
            && let Some(Expression::Identifier(id)) = &ret.argument
        {
            match local_object(statements, id.name.as_str(), id.span.start, true) {
                Ok(None) => {
                    out.push(Target::Binding(id.name.as_str()));
                    return;
                }
                Ok(Some(object)) => {
                    let (index, complete) = self.object_with_keys(object, false, authored);
                    if complete {
                        out.push(Target::Object(index));
                    }
                    return;
                }
                Err(LocalError::Unknown) => return,
                Err(LocalError::EarlierReturn) => {}
            }
        }
        for statement in statements {
            if let Statement::ReturnStatement(ret) = statement
                && let Some(argument) = &ret.argument
            {
                if let Expression::Identifier(id) = argument {
                    if name.is_some_and(|name| name.name == id.name)
                        || parameter_binds(params, id.name.as_str())
                    {
                        return;
                    }
                    if statements.len() == 1 {
                        out.push(Target::Binding(id.name.as_str()));
                    } else {
                        match local_object(statements, id.name.as_str(), id.span.start, false) {
                            Ok(None) => out.push(Target::Binding(id.name.as_str())),
                            Ok(Some(object)) => {
                                let (index, complete) =
                                    self.object_with_keys(object, false, authored);
                                if !complete {
                                    return;
                                }
                                out.push(Target::Object(index));
                            }
                            Err(_) => return,
                        }
                    }
                } else {
                    // Preserve the original direct-object path, including
                    // arbitrarily many unrelated local declarations.
                    self.candidate(argument, authored, out);
                }
            }
        }
    }

    fn candidate(
        &mut self,
        expression: &Expression<'a>,
        authored: Authored<'_>,
        out: &mut Vec<Target<'a>>,
    ) {
        if let Expression::Identifier(id) = expression {
            out.push(Target::Binding(id.name.as_str()));
        } else if let Expression::ObjectExpression(object) = wrapped(expression) {
            out.push(Target::Object(self.object(object, false, authored)));
        }
    }
}

fn parameter_binds(params: &FormalParameters<'_>, name: &str) -> bool {
    let mut found = false;
    for param in &params.items {
        param.pattern.all_binding_identifiers(&mut |id| {
            found |= id.name == name;
            !found
        });
        if found {
            return true;
        }
    }
    if let Some(rest) = &params.rest {
        rest.rest.argument.all_binding_identifiers(&mut |id| {
            found |= id.name == name;
            !found
        });
    }
    found
}

#[derive(Clone, Copy)]
enum LocalError {
    Unknown,
    EarlierReturn,
}

/// A lazy lookup borrows the original declaration; it does not collect names,
/// invent L2 scopes or visit initializer subtrees that are not returned.
#[inline(never)]
fn local_object<'s, 'a>(
    statements: &'s [Statement<'a>],
    name: &str,
    reference_at: u32,
    require_first_return: bool,
) -> Result<Option<&'s ObjectExpression<'a>>, LocalError> {
    let mut selected: Option<(&VariableDeclaration<'a>, usize, usize)> = None;
    let mut unknown = false;
    let mut returned_at = None;
    for (at, statement) in statements.iter().enumerate() {
        match statement {
            Statement::VariableDeclaration(declaration) => {
                for (index, declarator) in declaration.declarations.iter().enumerate() {
                    let found = match &declarator.id {
                        BindingPattern::BindingIdentifier(id) => id.name == name,
                        pattern => {
                            let mut found = false;
                            pattern.all_binding_identifiers(&mut |id| {
                                found |= id.name == name;
                                !found
                            });
                            found
                        }
                    };
                    if found {
                        unknown |= selected.is_some();
                        selected = Some((declaration, at, index));
                    }
                }
            }
            Statement::FunctionDeclaration(function) => {
                if function.id.as_ref().is_some_and(|id| id.name == name) {
                    unknown = true;
                }
            }
            Statement::ClassDeclaration(class) => {
                if class.id.as_ref().is_some_and(|id| id.name == name) {
                    unknown = true;
                }
            }
            Statement::ReturnStatement(ret) => {
                if let Some(Expression::Identifier(id)) = &ret.argument
                    && id.span.start == reference_at
                {
                    returned_at = Some(at);
                } else if require_first_return && ret.span.start < reference_at {
                    return Err(LocalError::EarlierReturn);
                }
            }
            other => unknown |= hoisted_var_binds(other, name),
        }
    }
    if unknown {
        return Err(LocalError::Unknown);
    }
    let returned_at = returned_at.ok_or(LocalError::Unknown)?;
    let Some((declaration, at, index)) = selected else {
        return Ok(None);
    };
    let declarator = declaration
        .declarations
        .get(index)
        .ok_or(LocalError::Unknown)?;
    let before = statements.get(..at).ok_or(LocalError::Unknown)?;
    let after = at.checked_add(1).ok_or(LocalError::Unknown)?;
    let intervening = statements
        .get(after..returned_at)
        .ok_or(LocalError::Unknown)?;
    // A known local is an initialized, direct const object with no later
    // declarator or intervening effect. Parameters, aliases, mutations,
    // hoisted undefined values and TDZs cannot become module facts.
    if declaration.kind != VariableDeclarationKind::Const
        || !matches!(declarator.id, BindingPattern::BindingIdentifier(_))
        || declarator.span.end > reference_at
        || index.checked_add(1) != Some(declaration.declarations.len())
        || at >= returned_at
        || before.iter().any(|statement| {
            !matches!(
                statement,
                Statement::VariableDeclaration(_)
                    | Statement::FunctionDeclaration(_)
                    | Statement::EmptyStatement(_)
            )
        })
        || intervening.iter().any(|statement| {
            !matches!(
                statement,
                Statement::FunctionDeclaration(_) | Statement::EmptyStatement(_)
            )
        })
    {
        return Err(LocalError::Unknown);
    }
    match declarator.init.as_ref().map(wrapped) {
        Some(Expression::ObjectExpression(object)) => Ok(Some(object)),
        _ => Err(LocalError::Unknown),
    }
}

/// Only `var` crosses a nested statement scope. Expressions, types, functions
/// and classes are never visited: their declarations cannot escape here.
fn hoisted_var_binds(statement: &Statement<'_>, name: &str) -> bool {
    vize_l0::ensure_sufficient_stack(|| {
        let body_binds = |body: &[Statement<'_>]| {
            body.iter()
                .any(|statement| hoisted_var_binds(statement, name))
        };
        match statement {
            Statement::VariableDeclaration(declaration) => var_binds(declaration, name),
            Statement::BlockStatement(block) => body_binds(&block.body),
            Statement::IfStatement(branch) => {
                hoisted_var_binds(&branch.consequent, name)
                    || branch
                        .alternate
                        .as_ref()
                        .is_some_and(|statement| hoisted_var_binds(statement, name))
            }
            Statement::WhileStatement(loop_) => hoisted_var_binds(&loop_.body, name),
            Statement::DoWhileStatement(loop_) => hoisted_var_binds(&loop_.body, name),
            Statement::ForStatement(loop_) => {
                let head = matches!(&loop_.init, Some(ForStatementInit::VariableDeclaration(declaration)) if var_binds(declaration, name));
                head || hoisted_var_binds(&loop_.body, name)
            }
            Statement::ForInStatement(loop_) => {
                for_left_binds(&loop_.left, name) || hoisted_var_binds(&loop_.body, name)
            }
            Statement::ForOfStatement(loop_) => {
                for_left_binds(&loop_.left, name) || hoisted_var_binds(&loop_.body, name)
            }
            Statement::TryStatement(try_) => {
                body_binds(&try_.block.body)
                    || try_
                        .handler
                        .as_ref()
                        .is_some_and(|handler| body_binds(&handler.body.body))
                    || try_
                        .finalizer
                        .as_ref()
                        .is_some_and(|finalizer| body_binds(&finalizer.body))
            }
            Statement::SwitchStatement(switch) => {
                switch.cases.iter().any(|case| body_binds(&case.consequent))
            }
            Statement::LabeledStatement(label) => hoisted_var_binds(&label.body, name),
            Statement::WithStatement(with) => hoisted_var_binds(&with.body, name),
            _ => false,
        }
    })
}

fn for_left_binds(left: &ForStatementLeft<'_>, name: &str) -> bool {
    matches!(left, ForStatementLeft::VariableDeclaration(declaration) if var_binds(declaration, name))
}

fn var_binds(declaration: &VariableDeclaration<'_>, name: &str) -> bool {
    declaration.kind == VariableDeclarationKind::Var
        && declaration.declarations.iter().any(|declarator| {
            let mut found = false;
            declarator.id.all_binding_identifiers(&mut |id| {
                found |= id.name == name;
                !found
            });
            found
        })
}
