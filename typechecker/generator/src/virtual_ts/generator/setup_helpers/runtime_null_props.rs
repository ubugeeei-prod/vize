//! Keep proven literal-null prop types on the setup macro's actual result.
//! The shared helper ABI and all other runtime constructor paths stay intact.
use oxc_allocator::Allocator;
use oxc_ast::ast::{
    ArrayExpression, ArrayExpressionElement, CallExpression, Expression, ObjectExpression,
    ObjectPropertyKind, Program, PropertyKey, TSType,
};
use oxc_ast_visit::{Visit, walk};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType};
use vize_carton::{CompactString, FxHashSet, append};
use vize_semantic::Croquis;

/// Prop names, as unions of string literals, whose runtime type spells `null`.
#[derive(Default)]
pub(super) struct NullPropKeys {
    /// `type: null` accepts any value.
    any: CompactString,
    /// `type: [null]` accepts only `null`.
    only_null: CompactString,
    /// `type: [String, null]` accepts `null` beside its constructors.
    nullable: CompactString,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum NullType {
    Any,
    OnlyNull,
    Nullable,
}

impl NullPropKeys {
    fn new(names: Vec<(CompactString, NullType)>) -> Option<Self> {
        if names.is_empty() {
            return None;
        }
        let mut keys = Self::default();
        for (name, null_type) in names {
            let union = match null_type {
                NullType::Any => &mut keys.any,
                NullType::OnlyNull => &mut keys.only_null,
                NullType::Nullable => &mut keys.nullable,
            };
            let key = serde_json::to_string(name.as_str()).ok()?;
            if !union.is_empty() {
                union.push_str(" | ");
            }
            union.push_str(&key);
        }
        Some(keys)
    }
}

/// The props of an Options API `props` value that accept `null` beside their constructors.
pub(in crate::virtual_ts::generator) fn nullable_keys(source: &str) -> CompactString {
    if !source.contains("null") {
        return CompactString::default();
    }
    let allocator = Allocator::default();
    Parser::new(&allocator, source, SourceType::ts())
        .parse_expression()
        .ok()
        .and_then(|value| NullPropKeys::new(owned_null_keys(object(&value)?)))
        .map(|keys| keys.nullable)
        .unwrap_or_default()
}

/// `shape` with `null` added to the props named by `keys`.
pub(in crate::virtual_ts::generator) fn nullable_shape(shape: &str, keys: &str) -> CompactString {
    vize_carton::cstr!("{{ [K in keyof {shape}]: {shape}[K] | (K extends {keys} ? null : never) }}")
}

pub(super) fn keys(program: &Program<'_>, summary: &Croquis) -> Option<NullPropKeys> {
    let call = summary.macros.define_props()?;
    if call.type_args.is_some() || !call.runtime_args.as_deref()?.contains("null") {
        return None;
    }
    let mut visitor = NullProps {
        start: call.start,
        end: call.end,
        names: Vec::new(),
    };
    for statement in &program.body {
        let span = statement.span();
        if span.start <= call.start && call.end <= span.end {
            visitor.visit_statement(statement);
        }
    }
    NullPropKeys::new(visitor.names)
}

struct NullProps {
    start: u32,
    end: u32,
    names: Vec<(CompactString, NullType)>,
}
impl<'a> Visit<'a> for NullProps {
    fn visit_call_expression(&mut self, call: &CallExpression<'a>) {
        if call.span.start == self.start && call.span.end == self.end {
            if call.type_arguments.is_none()
                && call.arguments.len() == 1
                && matches!(&call.callee, Expression::Identifier(id) if id.name == "defineProps")
                && let Some(argument) = call.arguments.first().and_then(|arg| arg.as_expression())
                && let Some(object) = object(argument)
            {
                self.names = owned_null_keys(object);
            }
        } else if call.span.start <= self.start && self.end <= call.span.end {
            walk::walk_call_expression(self, call);
        }
    }
}

fn object<'a, 'b>(value: &'b Expression<'a>) -> Option<&'b ObjectExpression<'a>> {
    match value {
        Expression::ObjectExpression(object) => Some(object),
        Expression::ParenthesizedExpression(inner) => object(&inner.expression),
        Expression::TSAsExpression(inner) if is_const(&inner.type_annotation) => {
            object(&inner.expression)
        }
        Expression::TSSatisfiesExpression(inner) => object(&inner.expression),
        Expression::TSNonNullExpression(inner) => object(&inner.expression),
        _ => None,
    }
}
fn is_const(annotation: &TSType<'_>) -> bool {
    matches!(annotation, TSType::TSTypeReference(reference) if reference.type_arguments.is_none()
        && matches!(&reference.type_name, oxc_ast::ast::TSTypeName::IdentifierReference(name) if name.name == "const"))
}

fn name<'a>(key: &'a PropertyKey<'_>, computed: bool) -> Option<&'a str> {
    match key {
        PropertyKey::StaticIdentifier(id) if !computed => Some(id.name.as_str()),
        PropertyKey::StringLiteral(value) => Some(value.value.as_str()),
        PropertyKey::TemplateLiteral(template) => {
            template.single_quasi().map(|value| value.as_str())
        }
        _ => None,
    }
}
fn null(value: &Expression<'_>) -> bool {
    match value {
        Expression::NullLiteral(_) => true,
        Expression::ParenthesizedExpression(inner) => null(&inner.expression),
        Expression::TSAsExpression(inner) => {
            let mut annotation = &inner.type_annotation;
            while let TSType::TSParenthesizedType(paren) = annotation {
                annotation = &paren.type_annotation;
            }
            (is_const(annotation) || matches!(annotation, TSType::TSAnyKeyword(_)))
                && null(&inner.expression)
        }
        Expression::TSSatisfiesExpression(inner) => null(&inner.expression),
        _ => false,
    }
}
fn array<'a, 'b>(value: &'b Expression<'a>) -> Option<&'b ArrayExpression<'a>> {
    match value {
        Expression::ArrayExpression(array) => Some(array),
        Expression::ParenthesizedExpression(inner) => array(&inner.expression),
        Expression::TSAsExpression(inner) if is_const(&inner.type_annotation) => {
            array(&inner.expression)
        }
        Expression::TSSatisfiesExpression(inner) => array(&inner.expression),
        _ => None,
    }
}
/// How the constructors of one prop spell `null`. An asserted `PropType` owns its type.
fn null_type(value: &Expression<'_>) -> Option<NullType> {
    if null(value) {
        return Some(NullType::Any);
    }
    let elements = &array(value)?.elements;
    let is_null = |element: &ArrayExpressionElement<'_>| {
        element
            .as_expression()
            .is_some_and(|value| matches!(value.without_parentheses(), Expression::NullLiteral(_)))
    };
    if !elements.iter().any(is_null) {
        None
    } else if elements.iter().all(is_null) {
        Some(NullType::OnlyNull)
    } else {
        Some(NullType::Nullable)
    }
}
fn null_option(value: &Expression<'_>) -> Option<NullType> {
    if let Some(null_type) = null_type(value) {
        return Some(null_type);
    }
    let options = object(value)?;
    for item in options.properties.iter().rev() {
        let ObjectPropertyKind::ObjectProperty(prop) = item else {
            return None;
        };
        if name(&prop.key, prop.computed)? == "type" {
            return null_type(&prop.value);
        }
    }
    None
}
fn owned_null_keys(object: &ObjectExpression<'_>) -> Vec<(CompactString, NullType)> {
    let mut seen = FxHashSet::default();
    let mut keys = Vec::new();
    for item in object.properties.iter().rev() {
        let ObjectPropertyKind::ObjectProperty(prop) = item else {
            break;
        };
        let Some(key) = name(&prop.key, prop.computed) else {
            break;
        };
        if seen.insert(key)
            && let Some(null_type) = null_option(&prop.value)
        {
            keys.push((key.into(), null_type));
        }
    }
    keys.reverse();
    keys
}

pub(super) fn emit(
    ts: &mut crate::virtual_ts::TextBuf,
    keys: &NullPropKeys,
    hoisted: bool,
    generic: bool,
) {
    let boolean_keys = if generic {
        "$DefinePropsBooleanKeys"
    } else {
        "$BooleanKey"
    };
    let extract = crate::virtual_ts::generated_names::lib("Extract");
    let record = crate::virtual_ts::generated_names::lib("Record");
    let typed = vize_carton::cstr!(
        "__DefineProps<__LooseRequired<_T>, {extract}<{boolean_keys}<_T>, keyof __LooseRequired<_T>>>"
    );
    let shape = "__RuntimePropShape<_T>";
    let mut runtime = if keys.nullable.is_empty() {
        CompactString::new(shape)
    } else {
        nullable_shape(shape, &keys.nullable)
    };
    for (names, value) in [(&keys.any, "any"), (&keys.only_null, "null")] {
        if !names.is_empty() {
            append!(
                runtime,
                " & {{ readonly [K in keyof _T & ({names})]: {value} }}"
            );
        }
    }
    if hoisted {
        append!(
            *ts,
            "  const defineProps = __vize_defineProps as {{\n    <_T = unknown>(): {typed};\n    <const _T extends readonly string[]>(_props: _T): {{ [K in _T[number]]?: any }};\n    <const _T extends {record}<string, any>>(_props: _T): {runtime};\n  }};\n"
        );
    } else {
        append!(
            *ts,
            "  function defineProps<_T = unknown>(): {typed};\n  function defineProps<const _T extends readonly string[]>(_props: _T): {{ [K in _T[number]]?: any }};\n  function defineProps<const _T extends {record}<string, any>>(_props: _T): {runtime};\n  function defineProps(_props?: any) {{ void _props; return undefined as any; }}\n"
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxc_ast::ast::Statement;

    #[test]
    fn only_final_literal_null_owners_override_a_runtime_prop_type() {
        for (input, expected) in [
            ("{ target: null }", vec!["target"]),
            ("{ target: null } as const", vec!["target"]),
            ("({ target: null })!", vec!["target"]),
            ("{ target: null! }", vec![]),
            ("{ target: { type: null as any } }", vec!["target"]),
            ("{ target: { type: null as (any) } }", vec!["target"]),
            ("{ target: { type: null as (Alias) } }", vec![]),
            ("{ target: null, [`other`]: Number }", vec!["target"]),
            ("{ target: null, [`target`]: Number }", vec![]),
            ("{ target: null, [`${key}`]: Number }", vec![]),
            ("{ target: { type: null } as const }", vec!["target"]),
            (
                "{ target: null } satisfies Record<string, unknown>",
                vec!["target"],
            ),
            (
                "{ target: { type: (null), required: true } }",
                vec!["target"],
            ),
            ("{ target: null, target: Number }", vec![]),
            ("{ target: Number, target: null }", vec!["target"]),
            ("{ target: null, ...options }", vec![]),
            ("{ ...options, target: null }", vec!["target"]),
            ("{ target: null, [key]: Number }", vec![]),
            ("{ [key]: Number, target: null }", vec!["target"]),
            ("{ before: null, ...options, after: null }", vec!["after"]),
            ("{ target: { type: null, type: String } }", vec![]),
            ("{ target: { type: null, ...options } }", vec![]),
            ("{ target: { ...options, type: null } }", vec!["target"]),
            (
                "{ target: { type: null as unknown as import('vue').PropType<number> } }",
                vec![],
            ),
        ] {
            let source = format!("const props = ({input});");
            let allocator = Allocator::default();
            let parsed = Parser::new(&allocator, &source, SourceType::ts()).parse();
            assert!(parsed.diagnostics.is_empty(), "{input}");
            let Some(Statement::VariableDeclaration(declaration)) = parsed.program.body.first()
            else {
                panic!("variable fixture");
            };
            let expression = declaration.declarations[0].init.as_ref().unwrap();
            let names = owned_null_keys(object(expression).unwrap())
                .into_iter()
                .filter(|(_, null_type)| *null_type == NullType::Any)
                .map(|(name, _)| name)
                .collect::<Vec<_>>();
            assert_eq!(
                names,
                expected
                    .into_iter()
                    .map(CompactString::new)
                    .collect::<Vec<_>>(),
                "{input}"
            );
        }
    }

    #[test]
    fn a_null_beside_constructors_is_not_any() {
        for (input, expected) in [
            ("{ target: [String, null] }", Some(NullType::Nullable)),
            (
                "{ target: { type: [String, null] } }",
                Some(NullType::Nullable),
            ),
            (
                "{ target: { type: [String, (null)] as const } }",
                Some(NullType::Nullable),
            ),
            (
                "{ target: { type: [...shared, null] } }",
                Some(NullType::Nullable),
            ),
            ("{ target: { type: [null] } }", Some(NullType::OnlyNull)),
            ("{ target: { type: [String, Number] } }", None),
            ("{ target: { type: [] } }", None),
            ("{ target: { type: String, default: null } }", None),
            (
                "{ target: { type: [Object, null] as PropType<User> } }",
                None,
            ),
            ("{ target: { type: [String, null], ...options } }", None),
        ] {
            let source = format!("const props = ({input});");
            let allocator = Allocator::default();
            let parsed = Parser::new(&allocator, &source, SourceType::ts()).parse();
            assert!(parsed.diagnostics.is_empty(), "{input}");
            let Some(Statement::VariableDeclaration(declaration)) = parsed.program.body.first()
            else {
                panic!("variable fixture");
            };
            let expression = declaration.declarations[0].init.as_ref().unwrap();
            let actual = owned_null_keys(object(expression).unwrap());
            let expected = expected.map(|null_type| (CompactString::new("target"), null_type));
            assert_eq!(actual, Vec::from_iter(expected), "{input}");
        }
    }
}
