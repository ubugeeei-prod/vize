//! Keep proven literal-null prop types on the setup macro's actual result.
//! The shared helper ABI and all other runtime constructor paths stay intact.
use oxc_ast::ast::{
    CallExpression, Expression, ObjectExpression, ObjectPropertyKind, Program, PropertyKey, TSType,
};
use oxc_ast_visit::{Visit, walk};
use oxc_span::GetSpan;
use vize_carton::{CompactString, FxHashSet, append};
use vize_croquis::Croquis;

pub(super) fn keys(program: &Program<'_>, summary: &Croquis) -> Option<CompactString> {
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
    let mut keys = CompactString::default();
    for name in visitor.names {
        let key = serde_json::to_string(name.as_str()).ok()?;
        if !keys.is_empty() {
            keys.push_str(" | ");
        }
        keys.push_str(&key);
    }
    (!keys.is_empty()).then_some(keys)
}

struct NullProps {
    start: u32,
    end: u32,
    names: Vec<CompactString>,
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
fn null_option(value: &Expression<'_>) -> bool {
    if null(value) {
        return true;
    }
    let Some(options) = object(value) else {
        return false;
    };
    for item in options.properties.iter().rev() {
        let ObjectPropertyKind::ObjectProperty(prop) = item else {
            return false;
        };
        let Some(key) = name(&prop.key, prop.computed) else {
            return false;
        };
        if key == "type" {
            return null(&prop.value);
        }
    }
    false
}
fn owned_null_keys(object: &ObjectExpression<'_>) -> Vec<CompactString> {
    let mut seen = FxHashSet::default();
    let mut keys = Vec::new();
    for item in object.properties.iter().rev() {
        let ObjectPropertyKind::ObjectProperty(prop) = item else {
            break;
        };
        let Some(key) = name(&prop.key, prop.computed) else {
            break;
        };
        if seen.insert(key) && null_option(&prop.value) {
            keys.push(key.into());
        }
    }
    keys.reverse();
    keys
}

pub(super) fn emit(ts: &mut crate::virtual_ts::TextBuf, keys: &str, hoisted: bool, generic: bool) {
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
    let runtime = vize_carton::cstr!(
        "__RuntimePropShape<_T> & {{ readonly [K in keyof _T & ({keys})]: any }}"
    );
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
    use oxc_allocator::Allocator;
    use oxc_ast::ast::Statement;
    use oxc_parser::Parser;
    use oxc_span::SourceType;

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
            ("{ target: { type: [String, null] } }", vec![]),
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
            let names = owned_null_keys(object(expression).unwrap());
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
}
