//! Syntactic and runtime bindings share the genuine retained-region traversal.

use alloc::vec::Vec;
use oxc_ast::ast::{
    BindingIdentifier, Declaration, ExportDefaultDeclaration, ExportDefaultDeclarationKind,
    ImportDeclaration, ImportOrExportKind, ImportSpecifier, MethodDefinition, PropertyDefinition,
    PropertyDefinitionType, TSGlobalDeclaration, TSImportEqualsDeclaration, TSModuleDeclaration,
    TSModuleDeclarationName, TSTypeParameterInstantiation,
};
use oxc_ast_visit::{Visit, VisitJs, walk_js};
use vize_l0::Span;

use super::{Attribute, AttributeValue, Block, Child, Node, TagName, TsrxModule};

pub(super) fn collect<'a>(module: &TsrxModule<'a>, runtime_only: bool) -> Vec<(&'a str, Span)> {
    let mut bindings = Bindings {
        rows: Vec::new(),
        runtime_only,
    };
    if runtime_only {
        VisitJs::visit_program(&mut bindings, module.program());
    } else {
        Visit::visit_program(&mut bindings, module.program());
    }
    // Host placeholders contain no region AST. Each retained grammar region is
    // visited independently, so nested placeholders cannot hide declarations.
    for region in module.regions() {
        bindings.node(&region.node);
    }
    bindings.rows.sort_by_key(|(_, span)| span.start);
    bindings.rows
}

struct Bindings<'a> {
    rows: Vec<(&'a str, Span)>,
    runtime_only: bool,
}

// Full syntax keeps all original BindingIdentifier positions, including types.
impl<'a> Visit<'a> for Bindings<'a> {
    fn visit_binding_identifier(&mut self, it: &BindingIdentifier<'a>) {
        self.record(it);
    }
}

impl<'a> VisitJs<'a> for Bindings<'a> {
    fn visit_binding_identifier(&mut self, it: &BindingIdentifier<'a>) {
        self.record(it);
    }

    fn visit_declaration(&mut self, it: &Declaration<'a>) {
        let erased = match it {
            Declaration::VariableDeclaration(it) => it.declare,
            Declaration::FunctionDeclaration(it) => it.declare || it.body.is_none(),
            Declaration::ClassDeclaration(it) => it.declare,
            Declaration::TSEnumDeclaration(it) => it.declare,
            Declaration::TSModuleDeclaration(it) => it.declare,
            Declaration::TSGlobalDeclaration(_) => true,
            _ => false,
        };
        if !erased {
            walk_js::walk_declaration(self, it);
        }
    }

    fn visit_export_default_declaration(&mut self, it: &ExportDefaultDeclaration<'a>) {
        let erased = match &it.declaration {
            ExportDefaultDeclarationKind::FunctionDeclaration(it) => {
                it.declare || it.body.is_none()
            }
            ExportDefaultDeclarationKind::ClassDeclaration(it) => it.declare,
            _ => false,
        };
        if !erased {
            walk_js::walk_export_default_declaration(self, it);
        }
    }

    fn visit_import_declaration(&mut self, it: &ImportDeclaration<'a>) {
        if it.import_kind == ImportOrExportKind::Value {
            walk_js::walk_import_declaration(self, it);
        }
    }

    fn visit_import_specifier(&mut self, it: &ImportSpecifier<'a>) {
        if it.import_kind == ImportOrExportKind::Value {
            walk_js::walk_import_specifier(self, it);
        }
    }

    fn visit_ts_import_equals_declaration(&mut self, it: &TSImportEqualsDeclaration<'a>) {
        if it.import_kind == ImportOrExportKind::Value {
            walk_js::walk_ts_import_equals_declaration(self, it);
        }
    }

    fn visit_ts_global_declaration(&mut self, _: &TSGlobalDeclaration<'a>) {}

    fn visit_ts_module_declaration(&mut self, it: &TSModuleDeclaration<'a>) {
        if !it.declare && !matches!(it.id, TSModuleDeclarationName::StringLiteral(_)) {
            walk_js::walk_ts_module_declaration(self, it);
        }
    }

    fn visit_method_definition(&mut self, it: &MethodDefinition<'a>) {
        if it.value.body.is_some() {
            walk_js::walk_method_definition(self, it);
        }
    }

    fn visit_property_definition(&mut self, it: &PropertyDefinition<'a>) {
        if !it.declare && it.r#type != PropertyDefinitionType::TSAbstractPropertyDefinition {
            walk_js::walk_property_definition(self, it);
        }
    }
}

impl<'a> Bindings<'a> {
    fn record(&mut self, it: &BindingIdentifier<'a>) {
        self.rows
            .push((it.name.as_str(), Span::new(it.span.start, it.span.end)));
    }

    fn expression(&mut self, it: &oxc_ast::ast::Expression<'a>) {
        if self.runtime_only {
            VisitJs::visit_expression(self, it);
        } else {
            Visit::visit_expression(self, it);
        }
    }

    fn statement(&mut self, it: &oxc_ast::ast::Statement<'a>) {
        if self.runtime_only {
            VisitJs::visit_statement(self, it);
        } else {
            Visit::visit_statement(self, it);
        }
    }

    fn for_left(&mut self, it: &oxc_ast::ast::ForStatementLeft<'a>) {
        if self.runtime_only {
            VisitJs::visit_for_statement_left(self, it);
        } else {
            Visit::visit_for_statement_left(self, it);
        }
    }

    fn parameters(&mut self, it: &oxc_ast::ast::FormalParameters<'a>) {
        if self.runtime_only {
            VisitJs::visit_formal_parameters(self, it);
        } else {
            Visit::visit_formal_parameters(self, it);
        }
    }

    fn arguments(&mut self, it: &TSTypeParameterInstantiation<'a>) {
        if !self.runtime_only {
            Visit::visit_ts_type_parameter_instantiation(self, it);
        }
    }

    fn node(&mut self, node: &Node<'a>) {
        match node {
            Node::Element(element) => {
                if let TagName::Dynamic { expression, .. } = &element.name {
                    self.expression(expression);
                }
                if let Some(arguments) = &element.type_arguments {
                    self.arguments(arguments);
                }
                // Static tag/property names are spans, never BindingIdentifier nodes.
                for attribute in &element.attributes {
                    match attribute {
                        Attribute::Named {
                            value: Some(AttributeValue::Expression { expression, .. }),
                            ..
                        }
                        | Attribute::Shorthand { expression, .. }
                        | Attribute::Spread { expression, .. } => self.expression(expression),
                        _ => {}
                    }
                }
                self.children(&element.children);
            }
            Node::Fragment(fragment) => self.children(&fragment.children),
            Node::CodeBlock(block) => self.block(block),
            Node::If(conditional) => {
                for branch in &conditional.branches {
                    if let Some(test) = &branch.test {
                        self.expression(test);
                    }
                    self.block(&branch.body);
                }
            }
            Node::For(each) => {
                self.for_left(&each.left);
                self.expression(&each.right);
                if let Some(index) = &each.index {
                    self.record(index);
                }
                if let Some(key) = &each.key {
                    self.expression(key);
                }
                self.block(&each.body);
                if let Some(empty) = &each.empty {
                    self.block(empty);
                }
            }
            Node::Switch(switch) => {
                self.expression(&switch.discriminant);
                for case in &switch.cases {
                    if let Some(test) = &case.test {
                        self.expression(test);
                    }
                    self.block(&case.body);
                }
            }
            Node::Try(boundary) => {
                self.block(&boundary.body);
                if let Some(pending) = &boundary.pending {
                    self.block(pending);
                }
                if let Some(catch) = &boundary.catch {
                    if let Some(params) = &catch.params {
                        self.parameters(params);
                    }
                    self.block(&catch.body);
                }
            }
        }
    }

    fn children(&mut self, children: &[Child<'a>]) {
        for child in children {
            match child {
                Child::Expression(child) => {
                    if let Some(expression) = &child.expression {
                        self.expression(expression);
                    }
                }
                Child::Node(node) => self.node(node),
                Child::Text(_) | Child::Comment(_) => {}
            }
        }
    }

    fn block(&mut self, block: &Block<'a>) {
        for statement in &block.statements {
            self.statement(statement);
        }
        if let Some(render) = &block.render {
            self.node(render);
        }
    }
}

#[cfg(test)]
mod tests;
