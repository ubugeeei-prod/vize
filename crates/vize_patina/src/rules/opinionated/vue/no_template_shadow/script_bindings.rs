//! Component bindings visible above every template-local scope.

use crate::context::LintContext;
use crate::linter::sfc_scripts::BlockSemantic;
use crate::rules::script::vue_object::VueObjects;
use crate::script_pass::{NodeRule, Root, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{
    ArrayExpressionElement, BindingPattern, Expression, ImportDeclarationSpecifier,
    ObjectExpression, ObjectPropertyKind, Program, PropertyKey, Statement,
};
use oxc_ast::{AstKind, AstType};
use oxc_semantic::SemanticBuilderReturn;
use vize_l0::{CompactString, FxHashSet};

pub(super) fn collect(ctx: &LintContext<'_>) -> FxHashSet<CompactString> {
    let mut names = FxHashSet::default();
    if let Some(analysis) = ctx.analysis() {
        names.extend(analysis.macros.props().iter().map(|prop| prop.name.clone()));
    }
    let Some(scripts) = ctx.sfc_scripts() else {
        return names;
    };
    let descriptor = ctx.sfc_descriptor();
    if let Some(parsed) = scripts.script_setup() {
        collect_setup(&parsed.program, &mut names);
        if let Some(source) = descriptor
            .and_then(|descriptor| descriptor.script_setup.as_ref())
            .map(|block| block.content.as_ref())
        {
            collect_vue_objects(
                &parsed.program,
                source,
                ctx.script_semantic_of(&parsed.program),
                ctx.script_index_of(&parsed.program),
                &mut names,
            );
        }
    }
    if let Some(parsed) = scripts.script()
        && let Some(source) = descriptor
            .and_then(|descriptor| descriptor.script.as_ref())
            .map(|block| block.content.as_ref())
    {
        collect_vue_objects(
            &parsed.program,
            source,
            ctx.script_semantic_of(&parsed.program),
            ctx.script_index_of(&parsed.program),
            &mut names,
        );
    }
    names
}

fn collect_setup(program: &Program<'_>, names: &mut FxHashSet<CompactString>) {
    for statement in &program.body {
        match statement {
            Statement::VariableDeclaration(declaration) if !declaration.declare => {
                for declarator in &declaration.declarations {
                    collect_pattern(&declarator.id, names);
                }
            }
            Statement::FunctionDeclaration(function) if !function.declare => {
                if let Some(identifier) = &function.id {
                    names.insert(CompactString::new(identifier.name.as_str()));
                }
            }
            Statement::ClassDeclaration(class) if !class.declare => {
                if let Some(identifier) = &class.id {
                    names.insert(CompactString::new(identifier.name.as_str()));
                }
            }
            Statement::ImportDeclaration(import) if !import.import_kind.is_type() => {
                for specifier in import.specifiers.iter().flatten() {
                    let local = match specifier {
                        ImportDeclarationSpecifier::ImportSpecifier(specifier)
                            if !specifier.import_kind.is_type() =>
                        {
                            &specifier.local
                        }
                        ImportDeclarationSpecifier::ImportDefaultSpecifier(specifier) => {
                            &specifier.local
                        }
                        ImportDeclarationSpecifier::ImportNamespaceSpecifier(specifier) => {
                            &specifier.local
                        }
                        _ => continue,
                    };
                    names.insert(CompactString::new(local.name.as_str()));
                }
            }
            _ => {}
        }
    }
}

fn collect_pattern(pattern: &BindingPattern<'_>, names: &mut FxHashSet<CompactString>) {
    match pattern {
        BindingPattern::BindingIdentifier(identifier) => {
            names.insert(CompactString::new(identifier.name.as_str()));
        }
        BindingPattern::ObjectPattern(object) => {
            for property in &object.properties {
                collect_pattern(&property.value, names);
            }
            if let Some(rest) = &object.rest {
                collect_pattern(&rest.argument, names);
            }
        }
        BindingPattern::ArrayPattern(array) => {
            for element in array.elements.iter().flatten() {
                collect_pattern(element, names);
            }
            if let Some(rest) = &array.rest {
                collect_pattern(&rest.argument, names);
            }
        }
        BindingPattern::AssignmentPattern(assignment) => collect_pattern(&assignment.left, names),
    }
}

fn collect_vue_objects<'a>(
    program: &'a Program<'a>,
    source: &str,
    shared: Option<&'a SemanticBuilderReturn<'a>>,
    index: Option<&'a crate::script_index::ProgramIndex<'a>>,
    names: &mut FxHashSet<CompactString>,
) {
    let built = BlockSemantic::of(shared, program, true);
    let objects = VueObjects::collect(program, index, source, &built.semantic, true);
    ScriptPass::visit_in(
        index,
        VueObjectBindingCollector {
            objects: &objects,
            names,
        },
        Root::Program(program),
    );
}

pub(crate) struct VueObjectBindingCollector<'o, 'n> {
    objects: &'o VueObjects,
    names: &'n mut FxHashSet<CompactString>,
}

impl<'a> VueObjectBindingCollector<'_, '_> {
    fn on_object_expression(&mut self, object: &ObjectExpression<'a>) {
        if self.objects.contains(object) {
            collect_options_object(object, self.names);
        }
    }
}

impl<'a> NodeRule<'a> for VueObjectBindingCollector<'_, '_> {
    const ENTER: &'static [AstType] = &[AstType::ObjectExpression];
    const TYPES: TypeSyntax = TypeSyntax::RuntimeOnly;

    fn enter(
        &mut self,
        kind: AstKind<'a>,
        _result: &mut crate::rules::script::ScriptLintResult,
    ) -> Walk {
        if let AstKind::ObjectExpression(it) = kind {
            self.on_object_expression(it);
        }
        Walk::Children
    }
}

fn collect_options_object(object: &ObjectExpression<'_>, names: &mut FxHashSet<CompactString>) {
    for property in &object.properties {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            continue;
        };
        if property.computed {
            continue;
        }
        match property_key_name(&property.key) {
            Some("props" | "inject") => collect_array_or_object(&property.value, names),
            Some("computed" | "methods") => collect_object_keys(&property.value, names),
            Some("data" | "asyncData" | "setup") => {
                if let Some(returned) = returned_object(&property.value) {
                    collect_object_keys_from_object(returned, names);
                }
            }
            _ => {}
        }
    }
}

fn collect_array_or_object(expression: &Expression<'_>, names: &mut FxHashSet<CompactString>) {
    match expression.without_parentheses() {
        Expression::ArrayExpression(array) => {
            for element in &array.elements {
                if let ArrayExpressionElement::StringLiteral(literal) = element {
                    names.insert(CompactString::new(literal.value.as_str()));
                }
            }
        }
        Expression::ObjectExpression(object) => collect_object_keys_from_object(object, names),
        _ => {}
    }
}

fn collect_object_keys(expression: &Expression<'_>, names: &mut FxHashSet<CompactString>) {
    if let Some(object) = object_expression(expression) {
        collect_object_keys_from_object(object, names);
    }
}

fn collect_object_keys_from_object(
    object: &ObjectExpression<'_>,
    names: &mut FxHashSet<CompactString>,
) {
    for property in &object.properties {
        let ObjectPropertyKind::ObjectProperty(property) = property else {
            continue;
        };
        if !property.computed
            && let Some(name) = property_key_name(&property.key)
        {
            names.insert(CompactString::new(name));
        }
    }
}

fn returned_object<'a>(expression: &'a Expression<'a>) -> Option<&'a ObjectExpression<'a>> {
    match expression.without_parentheses() {
        Expression::FunctionExpression(function) => function
            .body
            .as_ref()?
            .statements
            .iter()
            .find_map(returned_object_statement),
        Expression::ArrowFunctionExpression(arrow) if arrow.expression => {
            let Statement::ExpressionStatement(statement) = arrow.body.statements.first()? else {
                return None;
            };
            object_expression(&statement.expression)
        }
        Expression::ArrowFunctionExpression(arrow) => arrow
            .body
            .statements
            .iter()
            .find_map(returned_object_statement),
        _ => None,
    }
}

fn returned_object_statement<'a>(statement: &'a Statement<'a>) -> Option<&'a ObjectExpression<'a>> {
    let Statement::ReturnStatement(statement) = statement else {
        return None;
    };
    object_expression(statement.argument.as_ref()?)
}

fn object_expression<'a>(expression: &'a Expression<'a>) -> Option<&'a ObjectExpression<'a>> {
    match expression.without_parentheses() {
        Expression::ObjectExpression(object) => Some(object),
        _ => None,
    }
}

fn property_key_name<'a>(key: &'a PropertyKey<'a>) -> Option<&'a str> {
    match key {
        PropertyKey::StaticIdentifier(identifier) => Some(identifier.name.as_str()),
        PropertyKey::StringLiteral(literal) => Some(literal.value.as_str()),
        _ => None,
    }
}
