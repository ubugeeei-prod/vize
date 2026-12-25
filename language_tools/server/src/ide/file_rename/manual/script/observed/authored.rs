//! Collect file-absolute occurrences directly into the editor's response.
use super::{AuthoredProgram, ScriptModuleSpecifier, ScriptQueryProducts, Span};
use crate::ast_hooks::{self, Next, Node};
use oxc_ast::ast::{Argument, Expression, Program, StringLiteral};

struct AuthoredSpecifiers<'a> {
    out: &'a mut ScriptQueryProducts,
    start: u32,
}

impl AuthoredSpecifiers<'_> {
    fn push(&mut self, literal: &StringLiteral<'_>) {
        self.out.module_specifiers.push(ScriptModuleSpecifier {
            span: Span::new(
                self.start + literal.span.start + 1,
                self.start + literal.span.end - 1,
            ),
            specifier: literal.value.as_str().into(),
        });
    }
}

impl AuthoredSpecifiers<'_> {
    fn on(&mut self, node: Node<'_, '_>) -> Next {
        match node {
            Node::Import(expression) => {
                if let Expression::StringLiteral(literal) = &expression.source {
                    self.push(literal);
                }
            }
            Node::Call(call) => {
                if let Expression::Identifier(identifier) = &call.callee
                    && identifier.name.as_str() == "require"
                    && let Some(Argument::StringLiteral(literal)) = call.arguments.first()
                {
                    self.push(literal);
                }
            }
            Node::TsImportType(import) => self.push(&import.source),
            _ => {}
        }
        Next::Children
    }
}

impl ScriptQueryProducts {
    pub(crate) fn read_authored_specifiers(&mut self, syntax: &AuthoredProgram<'_>) {
        self.read_retained_specifiers(
            &syntax.parsed().program,
            syntax.block().start(),
            !Self::static_specifiers_only(syntax),
        );
    }

    pub(crate) fn read_retained_specifiers(
        &mut self,
        program: &Program<'_>,
        base: u32,
        visit_nested: bool,
    ) {
        for statement in &program.body {
            self.read_static_specifier(base, statement);
        }
        if visit_nested {
            let mut specifiers = AuthoredSpecifiers {
                out: self,
                start: base,
            };
            ast_hooks::walk_program(program, &mut |node, _| specifiers.on(node));
        }
    }
}
