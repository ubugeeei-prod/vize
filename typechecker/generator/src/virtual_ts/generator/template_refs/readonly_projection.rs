//! Conservative source proof for newly admitted readonly-wrapper shadows.
//! A const wrapper does not make an unwrapped ref value stable in a callback.
//! Unknown or mixed object/ref shapes keep lexical behavior; never guess a ref type.
use oxc_ast::ast::{
    BindingPattern, Expression, ImportDeclarationSpecifier, ImportOrExportKind, ObjectPropertyKind,
    Statement, TSSignature, TSType, VariableDeclarationKind, VariableDeclarator,
};
use vize_carton::{FxHashSet, String};
use vize_semantic::script_parser::ScriptParses;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Shape {
    Plain,
    Ref,
}

#[derive(Default)]
pub(super) struct Projections {
    pub reads: FxHashSet<String>,
    pub stable: FxHashSet<String>,
    pub written_unions: Vec<String>,
}

pub(super) fn collect(
    parses: Option<&ScriptParses<'_>>,
    script: Option<&str>,
    candidates: &FxHashSet<String>,
    reads: &FxHashSet<String>,
) -> Projections {
    let Some(script) = script.filter(|_| !candidates.is_empty()) else {
        return Default::default();
    };
    super::deferred_bindings::with_setup_parse(parses, script, |parsed| {
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            return Default::default();
        }
        let mut readonly_apis = FxHashSet::default();
        let mut ref_apis = FxHashSet::default();
        for statement in &parsed.program.body {
            let Statement::ImportDeclaration(import) = statement else {
                continue;
            };
            if import.import_kind == ImportOrExportKind::Type
                || !matches!(
                    import.source.value.as_str(),
                    "vue" | "@vue/runtime-core" | "@vue/runtime-dom"
                )
            {
                continue;
            }
            for specifier in import.specifiers.iter().flatten() {
                let ImportDeclarationSpecifier::ImportSpecifier(specifier) = specifier else {
                    continue;
                };
                if specifier.import_kind == ImportOrExportKind::Type {
                    continue;
                }
                match specifier.imported.name().as_str() {
                    "readonly" | "shallowReadonly" => {
                        readonly_apis.insert(specifier.local.name.as_str());
                    }
                    "ref" | "shallowRef" | "computed" | "toRef" | "customRef" => {
                        ref_apis.insert(specifier.local.name.as_str());
                    }
                    _ => {}
                }
            }
        }
        let declarations = parsed
            .program
            .body
            .iter()
            .filter_map(|statement| {
                let Statement::VariableDeclaration(declaration) = statement else {
                    return None;
                };
                (declaration.kind == VariableDeclarationKind::Const).then_some(declaration)
            })
            .flat_map(|declaration| &declaration.declarations)
            .filter_map(|declarator| {
                let BindingPattern::BindingIdentifier(identifier) = &declarator.id else {
                    return None;
                };
                declarator
                    .type_annotation
                    .is_none()
                    .then_some((identifier.name.as_str(), declarator))
            })
            .collect::<Vec<_>>();
        let mut refs = FxHashSet::default();
        for &(name, declaration) in &declarations {
            if direct_call(declaration, &ref_apis).is_some() {
                refs.insert(name);
            }
        }
        let mut result = Projections::default();
        for (name, declaration) in declarations {
            if !candidates.contains(name) {
                continue;
            }
            let Some(call) = direct_call(declaration, &readonly_apis) else {
                continue;
            };
            if call.type_arguments.is_some() || call.arguments.len() != 1 {
                continue;
            }
            let Some(argument) = call.arguments.first().and_then(|arg| arg.as_expression()) else {
                continue;
            };
            let Some(shape) = input_shape(argument, &refs, &ref_apis) else {
                continue;
            };
            if reads.contains(name) {
                result.reads.insert(name.into());
                if shape == Shape::Plain {
                    result.stable.insert(name.into());
                }
            } else if shape == Shape::Plain
                && let Expression::TSAsExpression(cast) = argument.without_parentheses()
                && let TSType::TSUnionType(union) = &cast.type_annotation
                && union
                    .types
                    .iter()
                    .all(|ty| matches!(ty, TSType::TSTypeLiteral(_)))
            {
                // Never treat an assignment to a ref as replacing its value.
                result.written_unions.push(name.into());
            }
        }
        result
    })
}

fn direct_call<'a, 'b>(
    declaration: &'b VariableDeclarator<'a>,
    apis: &FxHashSet<&str>,
) -> Option<&'b oxc_ast::ast::CallExpression<'a>> {
    let Expression::CallExpression(call) = declaration.init.as_ref()?.without_parentheses() else {
        return None;
    };
    let Expression::Identifier(callee) = &call.callee else {
        return None;
    };
    (!call.optional && apis.contains(callee.name.as_str())).then_some(call)
}

fn input_shape(
    expression: &Expression<'_>,
    refs: &FxHashSet<&str>,
    ref_apis: &FxHashSet<&str>,
) -> Option<Shape> {
    match expression.without_parentheses() {
        Expression::ObjectExpression(object) if object.properties.iter().all(|property| matches!(property,
            ObjectPropertyKind::ObjectProperty(property) if !property.computed && property.key.static_name().is_some_and(|name| name != "__proto__"))) => Some(Shape::Plain),
        Expression::TSAsExpression(inner) if plain_assertion(&inner.type_annotation) && input_shape(&inner.expression, refs, ref_apis) == Some(Shape::Plain) => Some(Shape::Plain),
        Expression::Identifier(identifier) if refs.contains(identifier.name.as_str()) => Some(Shape::Ref),
        Expression::CallExpression(call) if !call.optional && matches!(&call.callee, Expression::Identifier(callee) if ref_apis.contains(callee.name.as_str())) => Some(Shape::Ref),
        Expression::ConditionalExpression(conditional) => {
            let left = input_shape(&conditional.consequent, refs, ref_apis)?;
            let right = input_shape(&conditional.alternate, refs, ref_apis)?;
            // A mixed shadow cannot represent both volatile ref values and
            // stable object identities across callbacks. Keep the lexical binding.
            (left == right).then_some(left)
        }
        _ => None,
    }
}

fn plain_assertion(annotation: &TSType<'_>) -> bool {
    match annotation {
        TSType::TSTypeLiteral(literal) => literal.members.iter().all(|member| matches!(member,
            TSSignature::TSPropertySignature(property) if !property.computed && property.key.static_name().is_some_and(|name| name != "__proto__"))),
        TSType::TSUnionType(union) => union.types.iter().all(plain_assertion),
        TSType::TSTypeReference(reference) => reference.type_arguments.is_none() && matches!(&reference.type_name, oxc_ast::ast::TSTypeName::IdentifierReference(name) if name.name == "const"),
        TSType::TSParenthesizedType(inner) => plain_assertion(&inner.type_annotation),
        _ => false,
    }
}
