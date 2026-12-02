//! A retained-AST guard: authored host TypeScript is never copied as JavaScript.
use oxc_ast::{AstKind, ast};
use oxc_ast_visit::{Visit, walk};
use vize_l0::ensure_sufficient_stack;

/// Whether host syntax requires type erasure, excluding separately owned render roots.
pub fn contains_typescript(expression: &ast::Expression<'_>) -> bool {
    let mut visitor = TypeScript(false);
    ensure_sufficient_stack(|| visitor.visit_expression(expression));
    visitor.0
}

struct TypeScript(bool);

impl<'a> Visit<'a> for TypeScript {
    fn enter_node(&mut self, kind: AstKind<'a>) {
        self.0 |= match kind {
            AstKind::FormalParameter(param) => {
                param.optional
                    || param.readonly
                    || param.r#override
                    || param.accessibility.is_some()
            }
            AstKind::Class(class) => class.declare || class.r#abstract,
            AstKind::PropertyDefinition(property) => {
                property.r#type == ast::PropertyDefinitionType::TSAbstractPropertyDefinition
                    || property.declare
                    || property.definite
                    || property.readonly
                    || property.r#override
                    || property.optional
                    || property.accessibility.is_some()
            }
            AstKind::MethodDefinition(method) => {
                method.r#override
                    || method.optional
                    || method.accessibility.is_some()
                    || method.r#type.is_abstract()
            }
            AstKind::AccessorProperty(property) => {
                property.r#type.is_abstract()
                    || property.r#override
                    || property.definite
                    || property.accessibility.is_some()
            }
            AstKind::VariableDeclarator(declaration) => declaration.definite,
            _ => false,
        };
    }

    fn visit_expression(&mut self, expression: &ast::Expression<'a>) {
        if expression.is_typescript_syntax() {
            self.0 = true;
        } else if !self.0 {
            ensure_sufficient_stack(|| walk::walk_expression(self, expression));
        }
    }

    fn visit_statement(&mut self, statement: &ast::Statement<'a>) {
        if statement.is_typescript_syntax() {
            self.0 = true;
        } else if !self.0 {
            ensure_sufficient_stack(|| walk::walk_statement(self, statement));
        }
    }

    fn visit_ts_type_parameter_declaration(&mut self, _: &ast::TSTypeParameterDeclaration<'a>) {
        self.0 = true;
    }
    fn visit_ts_type_parameter_instantiation(&mut self, _: &ast::TSTypeParameterInstantiation<'a>) {
        self.0 = true;
    }
    fn visit_ts_type(&mut self, _: &ast::TSType<'a>) {
        self.0 = true;
    }
    fn visit_ts_this_parameter(&mut self, _: &ast::TSThisParameter<'a>) {
        self.0 = true;
    }
    fn visit_ts_class_implements(&mut self, _: &ast::TSClassImplements<'a>) {
        self.0 = true;
    }
    fn visit_decorator(&mut self, _: &ast::Decorator<'a>) {
        self.0 = true;
    }
    // A replacement's syntax is handled by its own lowerer/emitter.
    fn visit_jsx_element(&mut self, _: &ast::JSXElement<'a>) {}
    fn visit_jsx_fragment(&mut self, _: &ast::JSXFragment<'a>) {}
}

#[cfg(test)]
mod tests {
    #[test]
    fn ordinary_nested_statements_preserve_host_typescript_admission() {
        let allocator = vize_l0::Allocator::default();
        let opening = "if (item) {".repeat(16);
        let closing = "}".repeat(16);
        for (body, expected) in [
            ("return <i title={item as number}/>;", false),
            ("const read = () => item as number; return <i/>;", true),
            ("interface Item { id: number } return <i/>;", true),
        ] {
            let source = vize_l0::cstr!("item => {{ {opening} {body} {closing} return <b/>; }}");
            let expression =
                oxc_parser::Parser::new(allocator.as_oxc(), &source, oxc_span::SourceType::tsx())
                    .parse_expression()
                    .unwrap();
            assert_eq!(super::contains_typescript(&expression), expected, "{body}");
        }
    }
}
