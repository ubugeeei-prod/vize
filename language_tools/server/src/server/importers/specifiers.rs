//! Static module specifiers that can make an open script depend on a file.

use oxc_allocator::Allocator;
use oxc_ast::ast::{Expression, StringLiteral};
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_shared_lib::{String, ToCompactString};

use crate::ast_hooks::{self, Next, Node};

pub(super) fn collect(source: &str, source_type: SourceType) -> Vec<String> {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, source, source_type).parse();
    let mut collector = Collector::default();
    ast_hooks::walk_program(&parsed.program, &mut |node, _| collector.on(node));
    collector.specifiers
}

#[derive(Default)]
struct Collector {
    specifiers: Vec<String>,
}

impl Collector {
    fn push(&mut self, literal: &StringLiteral<'_>) {
        let value = literal.value.as_str();
        if !self.specifiers.iter().any(|known| known.as_str() == value) {
            self.specifiers.push(value.to_compact_string());
        }
    }
}

impl Collector {
    fn on(&mut self, node: Node<'_, '_>) -> Next {
        match node {
            Node::ImportDeclaration(declaration) => self.push(&declaration.source),
            Node::ExportNamed(declaration) => {
                if let Some(source) = &declaration.source {
                    self.push(source);
                }
            }
            Node::ExportAll(declaration) => self.push(&declaration.source),
            Node::Import(expression) => {
                if let Expression::StringLiteral(source) = &expression.source {
                    self.push(source);
                }
            }
            Node::Call(expression) => {
                if let Some(source) = expression.common_js_require() {
                    self.push(source);
                }
            }
            Node::TsImportType(import_type) => self.push(&import_type.source),
            Node::TsExternalModuleReference(reference) => self.push(&reference.expression),
            _ => {}
        }
        Next::Children
    }
}
