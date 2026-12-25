//! Route-name facts, following only original statically resolved expressions.

use alloc::vec::Vec;
use oxc_ast::ast::{
    Argument, ArrayExpressionElement, CallExpression, Expression, ObjectExpression,
    ObjectPropertyKind,
};
use oxc_span::GetSpan;
use vize_shared_lib::{Span, String};

use super::path::join_route_path;
use super::project::Project;
use super::script::{Export, Import, Imported, Script};
use super::{OpenReason, RouteRecord, RouterTree};

const MAX_DEPTH: u32 = 32;

enum Parent {
    Root,
    Known(u32, String),
    Unknown(u32),
}

impl Parent {
    fn index(&self) -> Option<u32> {
        match self {
            Self::Root => None,
            Self::Known(index, _) | Self::Unknown(index) => Some(*index),
        }
    }

    fn full_path(&self, path: &str) -> Option<String> {
        match self {
            Self::Root => Some(join_route_path(None, path)),
            Self::Known(_, parent) => Some(join_route_path(Some(parent), path)),
            Self::Unknown(_) => path.starts_with('/').then(|| String::new(path)),
        }
    }
}

enum Slot<T> {
    Absent,
    Known(T),
    Unknown,
}

pub(super) fn router<'a>(
    project: &Project<'_, 'a>,
    module: usize,
    script: &Script<'a>,
    call: &CallExpression<'a>,
) -> RouterTree {
    let mut tree = RouterTree {
        module,
        span: script.span(call.span),
        records: Vec::new(),
        open: Vec::new(),
    };
    let mut extractor = Extractor {
        project,
        tree: &mut tree,
        depth: 0,
    };
    let routes = match call
        .arguments
        .first()
        .and_then(|argument| match argument {
            Argument::SpreadElement(_) => None,
            argument => argument.as_expression(),
        })
        .map(Expression::get_inner_expression)
    {
        Some(Expression::ObjectExpression(options)) => routes_property(options),
        _ => Slot::Unknown,
    };
    match routes {
        Slot::Known(routes) => extractor.value(module, script, routes, &Parent::Root),
        Slot::Absent | Slot::Unknown => extractor.open_routes(module, script.span(call.span)),
    }
    tree
}

struct Extractor<'s, 'r, 'a> {
    project: &'s Project<'r, 'a>,
    tree: &'s mut RouterTree,
    depth: u32,
}

impl Extractor<'_, '_, '_> {
    fn open_routes(&mut self, module: usize, span: Span) {
        self.tree
            .open
            .push(OpenReason::DynamicRoutes { module, span });
    }

    fn value<'a>(
        &mut self,
        module: usize,
        script: &Script<'a>,
        expr: &Expression<'a>,
        parent: &Parent,
    ) {
        if self.depth >= MAX_DEPTH {
            return self.open_routes(module, script.span(expr.span()));
        }
        self.depth += 1;
        match expr.get_inner_expression() {
            Expression::ArrayExpression(array) => {
                for element in &array.elements {
                    match element {
                        ArrayExpressionElement::SpreadElement(spread) => {
                            self.value(module, script, &spread.argument, parent)
                        }
                        ArrayExpressionElement::Elision(_) => {}
                        element => match element.as_expression() {
                            Some(element) => self.value(module, script, element, parent),
                            None => self.tree.open.push(OpenReason::DynamicRecord {
                                module,
                                span: script.span(element.span()),
                            }),
                        },
                    }
                }
            }
            Expression::ObjectExpression(object) => self.record(module, script, object, parent),
            Expression::Identifier(ident) => {
                if let Some(init) = script.const_init(ident) {
                    self.value(module, script, init, parent);
                } else if let Some(import) = script.import(ident) {
                    self.imported(module, import, parent, script.span(ident.span));
                } else {
                    self.open_routes(module, script.span(ident.span));
                }
            }
            other => self.open_routes(module, script.span(other.span())),
        }
        self.depth -= 1;
    }

    fn imported(&mut self, from: usize, import: Import<'_>, parent: &Parent, span: Span) {
        let target = self.project.resolve(from, import.source);
        let name = match import.imported {
            Imported::Named(name) => Some(name),
            Imported::Default => Some("default"),
            Imported::Namespace => None,
        };
        let (Some(target), Some(name)) = (target, name) else {
            return self.open_routes(from, span);
        };
        if self.depth >= MAX_DEPTH {
            return self.open_routes(from, span);
        }
        self.depth += 1;
        let project = self.project;
        let found = if let Some(script) = project.script(target) {
            match script.export(name) {
                Some(Export::Local(symbol)) => {
                    match script.const_of(symbol) {
                        Some(init) => self.value(target, script, init, parent),
                        None => self.open_routes(target, span),
                    }
                    true
                }
                Some(Export::Expr(expression)) => {
                    self.value(target, script, expression, parent);
                    true
                }
                Some(Export::From { source, name }) => {
                    self.imported(
                        target,
                        Import {
                            source,
                            imported: Imported::Named(name),
                        },
                        parent,
                        span,
                    );
                    true
                }
                None => false,
            }
        } else {
            false
        };
        if !found {
            self.open_routes(from, span);
        }
        self.depth -= 1;
    }

    fn record<'a>(
        &mut self,
        module: usize,
        script: &Script<'a>,
        object: &ObjectExpression<'a>,
        parent: &Parent,
    ) {
        let mut name: Slot<(String, Span)> = Slot::Absent;
        let mut path: Slot<String> = Slot::Absent;
        let mut children: Slot<&Expression<'a>> = Slot::Absent;
        for property in &object.properties {
            let property = match property {
                ObjectPropertyKind::ObjectProperty(property) if !property.computed => property,
                _ => {
                    (name, path, children) = (Slot::Unknown, Slot::Unknown, Slot::Unknown);
                    continue;
                }
            };
            match property.key.static_name().as_deref() {
                Some("name") => {
                    name = match static_string(&property.value) {
                        Some(literal) => Slot::Known((literal, script.span(property.value.span()))),
                        None if property.value.get_inner_expression().is_undefined() => {
                            Slot::Absent
                        }
                        None => Slot::Unknown,
                    };
                }
                Some("path") => {
                    path = static_string(&property.value).map_or(Slot::Unknown, Slot::Known)
                }
                Some("children") => children = Slot::Known(&property.value),
                _ => {}
            }
        }
        let (name, name_span) = match name {
            Slot::Known((name, span)) => (Some(name), span),
            Slot::Absent => (None, script.span(object.span)),
            Slot::Unknown => {
                self.tree.open.push(OpenReason::DynamicRecord {
                    module,
                    span: script.span(object.span),
                });
                (None, script.span(object.span))
            }
        };
        let full_path = match &path {
            Slot::Known(path) => parent.full_path(path),
            Slot::Absent | Slot::Unknown => None,
        };
        let index = self.tree.records.len() as u32;
        self.tree.records.push(RouteRecord {
            name,
            name_span,
            path: full_path.clone(),
            module,
            parent: parent.index(),
        });
        match children {
            Slot::Known(children) => {
                let parent = match full_path {
                    Some(path) => Parent::Known(index, path),
                    None => Parent::Unknown(index),
                };
                self.value(module, script, children, &parent);
            }
            Slot::Absent => {}
            Slot::Unknown => self.open_routes(module, script.span(object.span)),
        }
    }
}

fn routes_property<'b, 'a>(options: &'b ObjectExpression<'a>) -> Slot<&'b Expression<'a>> {
    let mut routes = Slot::Absent;
    for property in &options.properties {
        match property {
            ObjectPropertyKind::SpreadProperty(_) => routes = Slot::Unknown,
            ObjectPropertyKind::ObjectProperty(property) if property.computed => {
                routes = Slot::Unknown
            }
            ObjectPropertyKind::ObjectProperty(property) => {
                if property.key.is_specific_static_name("routes") {
                    routes = Slot::Known(&property.value);
                }
            }
        }
    }
    routes
}

fn static_string(expr: &Expression<'_>) -> Option<String> {
    match expr.get_inner_expression() {
        Expression::StringLiteral(literal) => Some(String::new(literal.value.as_str())),
        Expression::TemplateLiteral(literal) => literal
            .single_quasi()
            .map(|quasi| String::new(quasi.as_str())),
        _ => None,
    }
}
