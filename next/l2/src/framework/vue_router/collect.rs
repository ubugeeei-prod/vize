//! Original route/addRoute demand, including every unaccounted occurrence.

use alloc::vec::Vec;
use oxc_ast::ast::{CallExpression, Expression, ImportDeclaration, ImportDeclarationSpecifier};
use oxc_ast_visit::{Visit, walk};
use oxc_span::GetSpan;

use super::project::Project;
use super::script::{Imported, Script};
use super::{OpenReason, RouterTree, extract};

pub(super) fn trees(project: &Project<'_, '_>) -> Vec<RouterTree> {
    let mut trees = Vec::new();
    let mut global_open = Vec::new();
    for (module, input) in project.modules.iter().enumerate() {
        let source = input.source.source();
        let names_router = source.contains("createRouter");
        if !names_router && !source.contains("addRoute") {
            continue;
        }
        let whole = input.source.whole_block().span();
        if let Some(script) = project.script(module) {
            let mut finder = Finder {
                project,
                module,
                script,
                trees: Vec::new(),
                open: Vec::new(),
                accounted: 0,
            };
            finder.visit_program(script.program);
            let accounted = finder.accounted == source.matches("createRouter").count();
            trees.extend(finder.trees);
            global_open.extend(finder.open);
            if !accounted {
                global_open.push(OpenReason::DynamicRoutes {
                    module,
                    span: whole,
                });
            }
        } else if names_router {
            global_open.push(OpenReason::DynamicRoutes {
                module,
                span: whole,
            });
        } else {
            global_open.push(OpenReason::AddRoute {
                module,
                span: whole,
            });
        }
    }
    for tree in &mut trees {
        tree.open.extend(global_open.iter().copied());
    }
    trees
}

struct Finder<'s, 'r, 'a> {
    project: &'s Project<'r, 'a>,
    module: usize,
    script: &'s Script<'a>,
    trees: Vec<RouterTree>,
    open: Vec<OpenReason>,
    accounted: usize,
}

impl<'a> Finder<'_, '_, 'a> {
    fn is_create_router(&self, callee: &Expression<'a>) -> bool {
        match callee.get_inner_expression() {
            Expression::Identifier(ident) => self.script.import(ident).is_some_and(|import| {
                import.source == "vue-router" && import.imported == Imported::Named("createRouter")
            }),
            Expression::StaticMemberExpression(member) => {
                member.property.name == "createRouter"
                    && matches!(member.object.get_inner_expression(),
                        Expression::Identifier(object) if self.script.import(object)
                            .is_some_and(|import| import.source == "vue-router"
                                && import.imported == Imported::Namespace))
            }
            _ => false,
        }
    }
}

impl<'a> Visit<'a> for Finder<'_, '_, 'a> {
    fn visit_import_declaration(&mut self, declaration: &ImportDeclaration<'a>) {
        if declaration.source.value != "vue-router" {
            return;
        }
        for specifier in declaration.specifiers.iter().flatten() {
            if let ImportDeclarationSpecifier::ImportSpecifier(named) = specifier
                && named.imported.name() == "createRouter"
            {
                self.accounted += self
                    .script
                    .text(specifier.span())
                    .matches("createRouter")
                    .count();
            }
        }
    }

    fn visit_call_expression(&mut self, call: &CallExpression<'a>) {
        if self.is_create_router(&call.callee) {
            self.accounted += self
                .script
                .text(call.callee.span())
                .matches("createRouter")
                .count();
            self.trees.push(extract::router(
                self.project,
                self.module,
                self.script,
                call,
            ));
        } else if let Some(member) = call.callee.get_inner_expression().as_member_expression()
            && member.static_property_name() == Some("addRoute")
        {
            self.open.push(OpenReason::AddRoute {
                module: self.module,
                span: self.script.span(call.span),
            });
        }
        walk::walk_call_expression(self, call);
    }
}
