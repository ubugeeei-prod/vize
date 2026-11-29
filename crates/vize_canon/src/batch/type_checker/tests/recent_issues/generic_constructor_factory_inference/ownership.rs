//! Source-predicted roles; Actions retains the complete actual protocol packet.
use std::ops::Range;

use oxc_ast::ast::{
    BindingPattern, Expression, NewExpression, ObjectExpression, ObjectPropertyKind, PropertyKind,
    VariableDeclaration, VariableDeclarationKind,
};
use oxc_ast_visit::{Visit, walk};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType, Span};

use crate::batch::ContentMapperTransform;

const FACTORY_IGNORE: &str =
    "// @ts-ignore Inference-only callback prop; mapped prop owner checks diagnostics.";

/// This child is exclusive to this test inside the existing fresh run/cohort root.
pub(super) fn retain(source: &str, output: &ContentMapperTransform) {
    let Some(root) = std::env::var_os("VIZE_IMPORTED_RAW_CAPTURE") else {
        return;
    };
    let root = std::path::PathBuf::from(root);
    std::fs::create_dir_all(&root).unwrap();
    let child = root.join(format!(
        "constructor-inert-ownership-{}",
        std::process::id()
    ));
    std::fs::create_dir(&child).unwrap();
    std::fs::write(child.join("App.vue"), source).unwrap();
    std::fs::write(
        child.join("transform.json"),
        serde_json::to_vec_pretty(output).unwrap(),
    )
    .unwrap();
    // Protocol spans have no raw parent/subspan field. Do not invent that data.
    eprintln!("constructor-inert-ownership-packet {}", child.display());
}

#[derive(Debug)]
struct Role {
    parent: Range<usize>,
    key: Range<usize>,
    value: Range<usize>,
}

fn range(span: Span) -> Range<usize> {
    span.start as usize..span.end as usize
}

fn format_role(object: &ObjectExpression<'_>, text: &str, callback: &str) -> Role {
    let fields: Vec<_> = object
        .properties
        .iter()
        .filter_map(|property| match property {
            ObjectPropertyKind::ObjectProperty(property)
                if property.key.static_name().as_deref() == Some("format") =>
            {
                Some(property)
            }
            _ => None,
        })
        .collect();
    assert_eq!(fields.len(), 1, "one actual format property");
    let field = fields[0];
    assert_eq!(field.kind, PropertyKind::Init);
    assert!(!field.computed && !field.method && !field.shorthand);
    assert!(matches!(
        field.value.get_inner_expression(),
        Expression::ArrowFunctionExpression(_)
    ));
    let role = Role {
        parent: range(field.span),
        key: range(field.key.span()),
        value: range(field.value.span()),
    };
    assert_eq!(&text[role.key.clone()], "\"format\"");
    assert_eq!(&text[role.value.clone()], callback);
    role
}

struct Owners<'s> {
    text: &'s str,
    callback: &'s str,
    factory: Vec<Role>,
    canonical: Vec<Role>,
    constructors: Vec<(Range<usize>, Range<usize>, Role)>,
    factory_constructor: Vec<Range<usize>>,
    canonical_constructor: Vec<Range<usize>>,
    canonical_resolver: Vec<Range<usize>>,
}

impl<'a> Visit<'a> for Owners<'_> {
    fn visit_variable_declaration(&mut self, declaration: &VariableDeclaration<'a>) {
        for binding in &declaration.declarations {
            let BindingPattern::BindingIdentifier(name) = &binding.id else {
                continue;
            };
            match name.name.as_str() {
                "__vize_emit_props_0" => {
                    assert_eq!(declaration.kind, VariableDeclarationKind::Const);
                    let Expression::CallExpression(pair) =
                        binding.init.as_ref().unwrap().get_inner_expression()
                    else {
                        panic!("the emitted pair is an actual call");
                    };
                    assert_eq!(pair.arguments.len(), 2);
                    let Expression::CallExpression(factory) = pair.arguments[0]
                        .as_expression()
                        .unwrap()
                        .get_inner_expression()
                    else {
                        panic!("the first pair argument is the original factory call");
                    };
                    assert!(matches!(factory.callee.get_inner_expression(),
                        Expression::Identifier(name) if name.name == "undefined"));
                    assert_eq!(factory.arguments.len(), 1);
                    let Expression::ObjectExpression(props) = factory.arguments[0]
                        .as_expression()
                        .unwrap()
                        .get_inner_expression()
                    else {
                        panic!("the original factory has its actual props argument");
                    };
                    assert_eq!(props.properties.len(), 2);
                    let fields: Vec<_> = props
                        .properties
                        .iter()
                        .map(|property| {
                            let ObjectPropertyKind::ObjectProperty(property) = property else {
                                panic!("the original factory has exactly its two authored props");
                            };
                            (
                                property.key.static_name().unwrap(),
                                &self.text[range(property.value.span())],
                            )
                        })
                        .collect();
                    assert_eq!(
                        fields
                            .iter()
                            .map(|(key, value)| (key.as_ref(), *value))
                            .collect::<Vec<_>>(),
                        [("value", "'one'"), ("format", self.callback)]
                    );
                    self.factory
                        .push(format_role(props, self.text, self.callback));
                    let Expression::NewExpression(constructor) = pair.arguments[1]
                        .as_expression()
                        .unwrap()
                        .get_inner_expression()
                    else {
                        panic!("the second pair argument is the direct constructor");
                    };
                    self.factory_constructor.push(range(constructor.span));
                }
                "__vize_resolved_NativeChild_props_0" => {
                    let Expression::CallExpression(resolved) =
                        binding.init.as_ref().unwrap().get_inner_expression()
                    else {
                        panic!("the canonical resolver has its actual context call");
                    };
                    assert_eq!(resolved.arguments.len(), 1);
                    let Expression::CallExpression(pair) = resolved.arguments[0]
                        .as_expression()
                        .unwrap()
                        .get_inner_expression()
                    else {
                        panic!("the canonical context contains its actual resolved pair");
                    };
                    assert_eq!(pair.arguments.len(), 2);
                    let Expression::NewExpression(constructor) = pair.arguments[1]
                        .as_expression()
                        .unwrap()
                        .get_inner_expression()
                    else {
                        panic!("the second canonical pair argument is the direct constructor");
                    };
                    self.canonical_constructor.push(range(constructor.span));
                    self.canonical_resolver
                        .push(range(binding.init.as_ref().unwrap().span()));
                }
                "__vize_prop_check_0_format" => {
                    assert_eq!(declaration.kind, VariableDeclarationKind::Const);
                    let value = binding.init.as_ref().unwrap();
                    assert!(matches!(value, Expression::ArrowFunctionExpression(_)));
                    assert_eq!(&self.text[range(value.span())], self.callback);
                    self.canonical.push(Role {
                        parent: range(declaration.span),
                        key: range(name.span),
                        value: range(value.span()),
                    });
                }
                _ => {}
            }
        }
        walk::walk_variable_declaration(self, declaration);
    }

    fn visit_new_expression(&mut self, call: &NewExpression<'a>) {
        let prefix = "new (undefined as unknown as typeof NativeChild)(";
        if self.text[range(call.span)].starts_with(prefix) {
            assert_eq!(call.arguments.len(), 1);
            let Expression::ObjectExpression(props) = call.arguments[0]
                .as_expression()
                .unwrap()
                .get_inner_expression()
            else {
                panic!("the native witness has its actual props object");
            };
            self.constructors.push((
                range(call.span),
                range(props.span),
                format_role(props, self.text, self.callback),
            ));
        }
        walk::walk_new_expression(self, call);
    }
}

fn previous_line(text: &str, start: usize) -> &str {
    let line_start = text[..start].rfind('\n').map_or(0, |at| at + 1);
    text[..line_start]
        .trim_end()
        .lines()
        .next_back()
        .unwrap()
        .trim()
}

pub(super) fn assert_roles(
    source: &str,
    output: &ContentMapperTransform,
    callback: &str,
    constructor_comment: &str,
    calls: &[usize],
) {
    let allocator = vize_carton::Allocator::default();
    let parsed = Parser::new(&allocator, &output.text, SourceType::tsx()).parse();
    assert!(!parsed.panicked);
    assert!(parsed.diagnostics.is_empty(), "{:#?}", parsed.diagnostics);
    let mut owners = Owners {
        text: &output.text,
        callback,
        factory: Vec::new(),
        canonical: Vec::new(),
        constructors: Vec::new(),
        factory_constructor: Vec::new(),
        canonical_constructor: Vec::new(),
        canonical_resolver: Vec::new(),
    };
    owners.visit_program(&parsed.program);
    assert_eq!((owners.factory.len(), owners.canonical.len()), (1, 1));
    assert_eq!(owners.constructors.len(), 2);
    assert_eq!(
        (
            owners.factory_constructor.len(),
            owners.canonical_constructor.len(),
            owners.canonical_resolver.len()
        ),
        (1, 1, 1)
    );
    // Root-usage checks can relocate the canonical constructor before the
    // inference buffer. Bind each exact node to its symbolic AST ancestor.
    assert_ne!(
        owners.factory_constructor[0],
        owners.canonical_constructor[0]
    );
    for owner in [
        &owners.factory_constructor[0],
        &owners.canonical_constructor[0],
    ] {
        let matches: Vec<_> = owners
            .constructors
            .iter()
            .filter(|(call, _, _)| call == owner)
            .collect();
        assert_eq!(
            matches.len(),
            1,
            "one constructor node per exact symbolic owner"
        );
        let (call, argument, _) = matches[0];
        assert!(call.start <= argument.start && argument.end <= call.end);
    }
    let resolver = &owners.canonical_resolver[0];
    let constructor = &owners.canonical_constructor[0];
    assert!(resolver.start <= constructor.start && constructor.end <= resolver.end);
    let (factory, canonical) = (&owners.factory[0], &owners.canonical[0]);
    assert_eq!(
        previous_line(&output.text, factory.parent.start),
        FACTORY_IGNORE
    );
    assert_eq!(
        previous_line(&output.text, canonical.parent.start)
            .split_whitespace()
            .nth(1),
        Some("@vize-map:")
    );
    assert_eq!(
        &output.text[canonical.key.clone()],
        "__vize_prop_check_0_format"
    );
    assert!(
        factory.parent.end <= canonical.parent.start
            || canonical.parent.end <= factory.parent.start
    );
    let original = source.find(callback).unwrap();
    let directives = &output.diagnostic_directives.as_ref().unwrap().directives;
    let mut constructors: Vec<_> = owners.constructors.iter().collect();
    constructors.sort_by_key(|(call, _, _)| call.start);
    for ((_, argument, role), &comment) in constructors.into_iter().zip(calls) {
        assert_eq!(
            previous_line(&output.text, argument.start),
            constructor_comment
        );
        assert!(comment < argument.start && argument.start < role.value.start);
        for span in &output.mappings {
            let end = span.0[0] + span.0[1];
            assert!(span.0[1] == 0 || end <= argument.start || argument.end <= span.0[0]);
        }
        let key = source.find(":format=").unwrap() + 1;
        let expected = [key, "format".len(), role.key.start, role.key.end, 0, 0];
        assert!(directives.iter().any(|row| row.0 == expected));
    }
    // Every authored-overlap row participates, including partial/Atom/Alias rows.
    let actual: Vec<_> = output
        .mappings
        .iter()
        .filter(|row| row.0[2] < original + callback.len() && original < row.0[2] + row.0[3])
        .map(|row| row.0)
        .collect();
    let mut expected = [
        [
            factory.value.start,
            callback.len(),
            original,
            callback.len(),
            0,
            0,
        ],
        [
            canonical.value.start,
            callback.len(),
            original,
            callback.len(),
            0,
            (1 << 20) - 1,
        ],
    ];
    expected.sort_by_key(|row| row[0]);
    assert_eq!(
        actual, expected,
        "complete source-owned callback roles; {output:#?}"
    );
    for role in [factory, canonical] {
        assert!(!directives.iter().any(|row| row.0[4] == 0
            && row.0[2] <= role.value.start
            && role.value.end <= row.0[3]));
    }
}
