//! Resolve returned names against the actual function's declarations. The
//! ordinary direct-object path needs no scope storage or additional parse.

use super::{Authored, Reads, Target, wrapped};
use alloc::vec::Vec;
use oxc_ast::ast::{
    BindingPattern, Expression, ForStatementInit, ForStatementLeft, FormalParameters,
    ObjectExpression, ObjectPropertyKind, PropertyKey, PropertyKind, Statement,
    VariableDeclaration, VariableDeclarationKind,
};

impl<'a> Reads<'a> {
    pub(super) fn returned<const TRACK: bool>(
        &mut self,
        value: &Expression<'a>,
        authored: Authored<'_>,
        out: &mut Vec<Target<'a>>,
        selection_unproven: &mut bool,
    ) {
        let (statements, params, name) = match wrapped(value) {
            Expression::ArrowFunctionExpression(arrow) if arrow.expression => {
                if let Some(Statement::ExpressionStatement(body)) = arrow.body.statements.first() {
                    if let Expression::Identifier(id) = &body.expression {
                        if !parameter_binds(&arrow.params, id.name.as_str()) {
                            out.push(Target::Binding(id.name.as_str()));
                        }
                    } else {
                        self.candidate::<TRACK>(
                            &body.expression,
                            authored,
                            out,
                            selection_unproven,
                        );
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
                out.push(Target::Object(
                    self.object::<TRACK>(object, false, authored),
                ));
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
            match local_object::<TRACK>(
                statements,
                id.name.as_str(),
                id.span.start,
                true,
                selection_unproven,
            ) {
                Ok(None) => {
                    out.push(Target::Binding(id.name.as_str()));
                    return;
                }
                Ok(Some(object)) => {
                    let index = self.object::<TRACK>(object, false, authored);
                    if self
                        .objects
                        .get(index.index::<TRACK>())
                        .is_some_and(|read| read.keys.len() == object.properties.len())
                    {
                        out.push(Target::Object(index));
                    }
                    return;
                }
                Err(LocalError::Unknown) => return,
                Err(LocalError::EarlierReturn) => {}
            }
        }
        for statement in statements {
            if TRACK && !selection_transparent(statement) {
                *selection_unproven = true;
            }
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
                        match local_object::<TRACK>(
                            statements,
                            id.name.as_str(),
                            id.span.start,
                            false,
                            selection_unproven,
                        ) {
                            Ok(None) => out.push(Target::Binding(id.name.as_str())),
                            Ok(Some(object)) => {
                                let index = self.object::<TRACK>(object, false, authored);
                                if !self
                                    .objects
                                    .get(index.index::<TRACK>())
                                    .is_some_and(|read| read.keys.len() == object.properties.len())
                                {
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
                    self.candidate::<TRACK>(argument, authored, out, selection_unproven);
                }
            }
        }
    }

    fn candidate<const TRACK: bool>(
        &mut self,
        expression: &Expression<'a>,
        authored: Authored<'_>,
        out: &mut Vec<Target<'a>>,
        selection_unproven: &mut bool,
    ) {
        if let Expression::Identifier(id) = expression {
            out.push(Target::Binding(id.name.as_str()));
        } else if let Expression::ObjectExpression(object) = wrapped(expression) {
            out.push(Target::Object(
                self.object::<TRACK>(object, false, authored),
            ));
        } else if TRACK {
            *selection_unproven = true;
        }
    }
}

fn selection_transparent(statement: &Statement<'_>) -> bool {
    match statement {
        Statement::VariableDeclaration(_)
        | Statement::FunctionDeclaration(_)
        | Statement::ClassDeclaration(_)
        | Statement::EmptyStatement(_) => true,
        Statement::ReturnStatement(ret) => ret.argument.is_some(),
        _ => false,
    }
}

#[inline]
fn parameter_binds(params: &FormalParameters<'_>, name: &str) -> bool {
    params
        .items
        .iter()
        .any(|param| binding_binds(&param.pattern, name))
        || params
            .rest
            .as_ref()
            .is_some_and(|rest| binding_binds(&rest.rest.argument, name))
}

/// Follow only actual binding positions. Keys, types and default expressions
/// are never bindings in this function's scope.
#[inline(never)]
fn binding_binds(mut pattern: &BindingPattern<'_>, name: &str) -> bool {
    loop {
        pattern = match pattern {
            BindingPattern::BindingIdentifier(id) => return id.name == name,
            BindingPattern::AssignmentPattern(assignment) => &assignment.left,
            BindingPattern::ArrayPattern(array) => match (array.elements.as_slice(), &array.rest) {
                ([Some(only)], None) => only,
                ([], Some(rest)) => &rest.argument,
                ([], None) => return false,
                _ => {
                    return array
                        .elements
                        .iter()
                        .flatten()
                        .any(|pattern| branching_pattern_binds(pattern, name))
                        || array
                            .rest
                            .as_ref()
                            .is_some_and(|rest| branching_pattern_binds(&rest.argument, name));
                }
            },
            BindingPattern::ObjectPattern(object) => {
                match (object.properties.as_slice(), &object.rest) {
                    ([only], None) => &only.value,
                    ([], Some(rest)) => &rest.argument,
                    ([], None) => return false,
                    _ => {
                        return object
                            .properties
                            .iter()
                            .any(|property| branching_pattern_binds(&property.value, name))
                            || object
                                .rest
                                .as_ref()
                                .is_some_and(|rest| branching_pattern_binds(&rest.argument, name));
                    }
                }
            }
        };
    }
}

#[inline(never)]
fn branching_pattern_binds(pattern: &BindingPattern<'_>, name: &str) -> bool {
    vize_shared_lib::ensure_sufficient_stack(|| binding_binds(pattern, name))
}

#[derive(Clone, Copy)]
enum LocalError {
    Unknown,
    EarlierReturn,
}

/// A lazy lookup borrows the original declaration; it does not collect names,
/// invent L2 scopes or visit initializer subtrees that are not returned.
#[inline(never)]
fn local_object<'s, 'a, const TRACK: bool>(
    statements: &'s [Statement<'a>],
    name: &str,
    reference_at: u32,
    require_first_return: bool,
    selection_unproven: &mut bool,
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
                        pattern => binding_binds(pattern, name),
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
            other => unknown |= hoisted_var_binds::<TRACK>(other, name, selection_unproven),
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
        Some(Expression::ObjectExpression(object)) if !has_prototype_setter(object) => {
            Ok(Some(object))
        }
        _ => Err(LocalError::Unknown),
    }
}

fn has_prototype_setter(object: &ObjectExpression<'_>) -> bool {
    object.properties.iter().any(|property| {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            return false;
        };
        property.kind == PropertyKind::Init
            && !property.computed
            && !property.method
            && !property.shorthand
            && match &property.key {
                PropertyKey::StaticIdentifier(id) => id.name == "__proto__",
                PropertyKey::StringLiteral(literal) => literal.value == "__proto__",
                _ => false,
            }
    })
}

/// Only `var` crosses a nested statement scope. Expressions, types, functions
/// and classes are never visited: their declarations cannot escape here.
fn hoisted_var_binds<const TRACK: bool>(
    mut statement: &Statement<'_>,
    name: &str,
    selection_unproven: &mut bool,
) -> bool {
    loop {
        statement = match statement {
            Statement::VariableDeclaration(declaration) => return var_binds(declaration, name),
            Statement::ReturnStatement(_) => {
                if TRACK {
                    *selection_unproven = true;
                }
                return false;
            }
            Statement::BlockStatement(block) => match block.body.as_slice() {
                [only] => only,
                body => return child_statements_bind::<TRACK>(body, name, selection_unproven),
            },
            Statement::IfStatement(branch) => {
                if let Some(alternate) = &branch.alternate {
                    return branching_statement_binds::<TRACK>(
                        &branch.consequent,
                        name,
                        selection_unproven,
                    ) || branching_statement_binds::<TRACK>(
                        alternate,
                        name,
                        selection_unproven,
                    );
                }
                &branch.consequent
            }
            Statement::WhileStatement(loop_) => &loop_.body,
            Statement::DoWhileStatement(loop_) => &loop_.body,
            Statement::ForStatement(loop_) => {
                if matches!(&loop_.init, Some(ForStatementInit::VariableDeclaration(declaration)) if var_binds(declaration, name))
                {
                    return true;
                }
                &loop_.body
            }
            Statement::ForInStatement(loop_) => {
                if for_left_binds(&loop_.left, name) {
                    return true;
                }
                &loop_.body
            }
            Statement::ForOfStatement(loop_) => {
                if for_left_binds(&loop_.left, name) {
                    return true;
                }
                &loop_.body
            }
            Statement::TryStatement(try_) => {
                return child_statements_bind::<TRACK>(&try_.block.body, name, selection_unproven)
                    || try_.handler.as_ref().is_some_and(|handler| {
                        child_statements_bind::<TRACK>(&handler.body.body, name, selection_unproven)
                    })
                    || try_.finalizer.as_ref().is_some_and(|finalizer| {
                        child_statements_bind::<TRACK>(&finalizer.body, name, selection_unproven)
                    });
            }
            Statement::SwitchStatement(switch) => {
                return switch.cases.iter().any(|case| {
                    child_statements_bind::<TRACK>(&case.consequent, name, selection_unproven)
                });
            }
            Statement::LabeledStatement(label) => &label.body,
            Statement::WithStatement(with) => &with.body,
            _ => return false,
        };
    }
}

fn child_statements_bind<const TRACK: bool>(
    body: &[Statement<'_>],
    name: &str,
    selection_unproven: &mut bool,
) -> bool {
    body.iter()
        .any(|statement| branching_statement_binds::<TRACK>(statement, name, selection_unproven))
}

/// Linear single-child scopes use the loop above. Only an actual branching
/// descent consumes another frame and needs stack headroom.
#[inline(never)]
fn branching_statement_binds<const TRACK: bool>(
    statement: &Statement<'_>,
    name: &str,
    selection_unproven: &mut bool,
) -> bool {
    vize_shared_lib::ensure_sufficient_stack(|| {
        hoisted_var_binds::<TRACK>(statement, name, selection_unproven)
    })
}

fn for_left_binds(left: &ForStatementLeft<'_>, name: &str) -> bool {
    matches!(left, ForStatementLeft::VariableDeclaration(declaration) if var_binds(declaration, name))
}

fn var_binds(declaration: &VariableDeclaration<'_>, name: &str) -> bool {
    declaration.kind == VariableDeclarationKind::Var
        && declaration
            .declarations
            .iter()
            .any(|declarator| match &declarator.id {
                BindingPattern::BindingIdentifier(id) => id.name == name,
                pattern => binding_binds(pattern, name),
            })
}
