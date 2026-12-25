//! The nodes whose types move into a comment.

use oxc_allocator::Vec as ArenaVec;
use oxc_ast::ast::{
    ArrowFunctionExpression, CallExpression, Declaration, ExportNamedDeclaration, Expression,
    FormalParameter, FormalParameterRest, Function, ImportDeclaration, ImportDeclarationSpecifier,
    ImportOrExportKind, NewExpression, ObjectProperty, PropertyKind, Statement, TSAsExpression,
    TSEnumDeclaration, TSExportAssignment, TSGlobalDeclaration, TSImportEqualsDeclaration,
    TSInstantiationExpression, TSInterfaceDeclaration, TSModuleDeclaration, TSNonNullExpression,
    TSSatisfiesExpression, TSTypeAliasDeclaration, TSTypeAnnotation, TSTypeAssertion,
    TSTypeParameterDeclaration, TSTypeParameterInstantiation, VariableDeclaration,
};
use oxc_ast_visit::{Visit, walk};
use oxc_span::{GetSpan, Span};
use oxc_syntax::scope::ScopeFlags;
use vize_carton::cstr;

use super::super::super::tsx_syntax::rewrite::Part;
use super::{ANY_VALUE, Collector, is_entity_name, range};

fn function_name<'f>(function: &'f Function<'_>) -> Option<&'f str> {
    function.id.as_ref().map(|id| id.name.as_str())
}

impl<'a> Visit<'a> for Collector<'_> {
    fn visit_statements(&mut self, it: &ArenaVec<'a, Statement<'a>>) {
        let functions = || {
            it.iter().filter_map(|statement| match statement {
                Statement::FunctionDeclaration(function) => Some(&**function),
                _ => None,
            })
        };
        let mut overloaded = Vec::new();
        for name in functions()
            .filter(|function| function.body.is_none() && !self.is_authored(function.span))
            .map(function_name)
        {
            if !overloaded.contains(&name) {
                overloaded.push(name);
            }
        }
        for name in &overloaded {
            let same = functions().filter(|function| function_name(function) == *name);
            self.overloads(&same.collect::<Vec<_>>());
        }
        for statement in it {
            let replaced = matches!(
                statement,
                Statement::FunctionDeclaration(function)
                    if overloaded.contains(&function_name(function))
            );
            if !replaced && !self.is_authored(statement.span()) {
                let first = self.splices.len();
                self.visit_statement(statement);
                if matches!(statement, Statement::ExpressionStatement(_)) {
                    self.separate(statement.span().start, first);
                }
            }
        }
    }

    fn visit_import_declaration(&mut self, it: &ImportDeclaration<'a>) {
        if self.is_authored(it.span) {
            return;
        }
        if it.import_kind == ImportOrExportKind::Value {
            for specifier in it.specifiers.iter().flatten() {
                if let ImportDeclarationSpecifier::ImportSpecifier(specifier) = specifier
                    && specifier.import_kind == ImportOrExportKind::Type
                {
                    self.unsupported = true;
                }
            }
            return;
        }
        let clause = Span::new(it.span.start, it.source.span.start);
        let Some(names) = self
            .text(clause)
            .strip_prefix("import type ")
            .and_then(|clause| clause.trim_end().strip_suffix("from"))
        else {
            self.unsupported = true;
            return;
        };
        let start = it.span.start as usize + "import type ".len();
        self.replace(
            it.span.start,
            it.span.end,
            vec![
                Part::text("/** @import "),
                Part::Type(start..start + names.len()),
                Part::text("from "),
                Part::Type(range(it.source.span)),
                Part::text(" */ void 0;"),
            ],
        );
    }

    fn visit_export_named_declaration(&mut self, it: &ExportNamedDeclaration<'a>) {
        if self.is_authored(it.span) {
            return;
        }
        if let Some(Declaration::TSTypeAliasDeclaration(alias)) = &it.declaration {
            // A JavaScript module exports each of its typedefs.
            if !self.scoped_type(it, alias) {
                self.typedef(it.span, alias);
            }
            return;
        }
        if it.export_kind == ImportOrExportKind::Value {
            self.unsupported |= it
                .specifiers
                .iter()
                .any(|specifier| specifier.export_kind == ImportOrExportKind::Type);
            return walk::walk_export_named_declaration(self, it);
        }
        if it.source.is_some() || it.declaration.is_some() {
            self.unsupported = true;
            return;
        }
        let mut parts = Vec::new();
        for specifier in &it.specifiers {
            let (local, exported) = (specifier.local.name(), specifier.exported.name());
            if local != exported {
                parts.push(Part::Text(cstr!(
                    "\n/** @typedef {{{local}}} {exported} */ void 0;"
                )));
            }
        }
        self.replace(it.span.start, it.span.end, parts);
    }

    fn visit_ts_type_alias_declaration(&mut self, it: &TSTypeAliasDeclaration<'a>) {
        if !self.is_authored(it.span) && !self.is_moved(it.span) {
            self.typedef(it.span, it);
        }
    }

    fn visit_variable_declaration(&mut self, it: &VariableDeclaration<'a>) {
        let ambient = it.declare && !self.is_authored(it.span);
        let name = it.declarations.first().map(|it| it.id.span());
        if let Some(name) = name.filter(|_| self.is_in_block(it)) {
            self.replace(it.span.start, name.start, vec![Part::text("var ")]);
        } else if ambient {
            let end = it.span.start + "declare ".len() as u32;
            self.unsupported |= self.text(Span::new(it.span.start, end)) != "declare ";
            self.replace(it.span.start, end, Vec::new());
        }
        if let (Some(name), Some(value)) = (name, self.repeats_block_constant(it)) {
            let value = cstr!(" = {value}");
            let end = it.span.end - u32::from(self.text(it.span).ends_with(';'));
            return self.replace(name.end, end, vec![Part::Text(value)]);
        }
        for declarator in &it.declarations {
            if let Some(annotation) = declarator
                .type_annotation
                .as_deref()
                .filter(|annotation| !self.is_authored(annotation.span))
            {
                self.insert(
                    declarator.id.span().start,
                    vec![
                        Part::text("/** @type {"),
                        Part::Type(range(annotation.type_annotation.span())),
                        Part::text("} */ "),
                    ],
                );
                self.visit_binding_pattern(&declarator.id);
                let value = if ambient || declarator.definite {
                    vec![Part::text(ANY_VALUE)]
                } else {
                    Vec::new()
                };
                self.replace(declarator.id.span().end, annotation.span.end, value);
            } else {
                self.unsupported |= ambient;
                self.visit_binding_pattern(&declarator.id);
            }
            if let Some(init) = &declarator.init {
                self.visit_expression(init);
            }
        }
    }

    fn visit_object_property(&mut self, it: &ObjectProperty<'a>) {
        self.visit_property_key(&it.key);
        if it.method || it.kind != PropertyKind::Init {
            self.method_start = Some(it.span.start);
        }
        self.visit_expression(&it.value);
        self.method_start = None;
    }

    fn visit_function(&mut self, it: &Function<'a>, _: ScopeFlags) {
        let at = self.method_start.take().unwrap_or(it.span.start);
        if it.body.is_none() {
            return self.refuse(it.span);
        }
        self.signature(
            at,
            it.type_parameters.as_deref(),
            it.this_param.as_deref(),
            &it.params,
            it.return_type.as_deref(),
        );
        self.visit_formal_parameters(&it.params);
        if let Some(body) = &it.body {
            self.visit_function_body(body);
        }
    }

    fn visit_arrow_function_expression(&mut self, it: &ArrowFunctionExpression<'a>) {
        self.signature(
            it.span.start,
            it.type_parameters.as_deref(),
            None,
            &it.params,
            it.return_type.as_deref(),
        );
        self.visit_formal_parameters(&it.params);
        match it.body.statements.first() {
            Some(Statement::ExpressionStatement(body)) if it.expression => {
                self.visit_expression(&body.expression);
            }
            _ => self.visit_function_body(&it.body),
        }
    }

    fn visit_formal_parameter(&mut self, it: &FormalParameter<'a>) {
        if let Some(annotation) = it
            .type_annotation
            .as_deref()
            .filter(|annotation| !self.is_authored(annotation.span))
        {
            // The signature's comment names an optional one.
            if !it.optional {
                self.insert(
                    it.span.start,
                    vec![
                        Part::text("/** @type {"),
                        Part::Type(range(annotation.type_annotation.span())),
                        Part::text("} */ "),
                    ],
                );
            }
            self.visit_binding_pattern(&it.pattern);
            self.replace(it.pattern.span().end, annotation.span.end, Vec::new());
        } else {
            if it.optional {
                self.refuse(it.span);
            }
            self.visit_binding_pattern(&it.pattern);
        }
        if let Some(initializer) = &it.initializer {
            self.visit_expression(initializer);
        }
    }

    fn visit_formal_parameter_rest(&mut self, it: &FormalParameterRest<'a>) {
        if let Some(annotation) = it
            .type_annotation
            .as_deref()
            .filter(|annotation| !self.is_authored(annotation.span))
        {
            self.insert(
                it.rest.span.start,
                vec![
                    Part::text("/** @type {"),
                    Part::Type(range(annotation.type_annotation.span())),
                    Part::text("} */ "),
                ],
            );
            self.visit_binding_rest_element(&it.rest);
            self.replace(annotation.span.start, annotation.span.end, Vec::new());
        } else {
            self.visit_binding_rest_element(&it.rest);
        }
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        match it.type_arguments.as_deref() {
            Some(arguments) => {
                if it.optional {
                    self.refuse(it.span);
                }
                self.instantiate(&it.callee, arguments);
            }
            None => self.visit_expression(&it.callee),
        }
        self.visit_arguments(&it.arguments);
    }

    fn visit_new_expression(&mut self, it: &NewExpression<'a>) {
        match it.type_arguments.as_deref() {
            Some(arguments) => self.instantiate(&it.callee, arguments),
            None => self.visit_expression(&it.callee),
        }
        self.visit_arguments(&it.arguments);
    }

    fn visit_ts_instantiation_expression(&mut self, it: &TSInstantiationExpression<'a>) {
        self.instantiate(&it.expression, &it.type_arguments);
    }

    fn visit_ts_as_expression(&mut self, it: &TSAsExpression<'a>) {
        if self.is_authored(Span::new(it.expression.span().end, it.span.end)) {
            return self.visit_expression(&it.expression);
        }
        let parts = vec![
            Part::text("/** @type {"),
            Part::Type(range(it.type_annotation.span())),
        ];
        self.cast(it.span, &it.expression, parts);
    }

    fn visit_ts_satisfies_expression(&mut self, it: &TSSatisfiesExpression<'a>) {
        if self.is_authored(Span::new(it.expression.span().end, it.span.end)) {
            return self.visit_expression(&it.expression);
        }
        let parts = vec![
            Part::text("/** @satisfies {"),
            Part::Type(range(it.type_annotation.span())),
        ];
        self.cast(it.span, &it.expression, parts);
    }

    fn visit_ts_non_null_expression(&mut self, it: &TSNonNullExpression<'a>) {
        if self.is_authored(Span::new(it.expression.span().end, it.span.end)) {
            return self.visit_expression(&it.expression);
        }
        let parts = match &it.expression {
            Expression::NullLiteral(_) => {
                return self.replace(
                    it.span.start,
                    it.span.end,
                    vec![Part::text(
                        "/** @type {never} */ (/** @type {any} */ (null))",
                    )],
                );
            }
            expression if is_entity_name(expression) => vec![Part::Text(cstr!(
                "/** @type {{NonNullable<typeof {}>",
                self.text(expression.span())
            ))],
            _ => {
                self.unsupported = true;
                return;
            }
        };
        self.cast(it.span, &it.expression, parts);
    }

    // Every handler above skips the types it moved. A type that is still
    // reached belongs to syntax without a JSDoc form here.
    fn visit_ts_type_annotation(&mut self, it: &TSTypeAnnotation<'a>) {
        self.refuse(it.span);
    }

    fn visit_ts_type_parameter_declaration(&mut self, it: &TSTypeParameterDeclaration<'a>) {
        self.refuse(it.span);
    }

    fn visit_ts_type_parameter_instantiation(&mut self, it: &TSTypeParameterInstantiation<'a>) {
        self.refuse(it.span);
    }

    fn visit_ts_type_assertion(&mut self, it: &TSTypeAssertion<'a>) {
        self.refuse(it.span);
    }

    fn visit_ts_interface_declaration(&mut self, it: &TSInterfaceDeclaration<'a>) {
        self.refuse(it.span);
    }

    fn visit_ts_enum_declaration(&mut self, it: &TSEnumDeclaration<'a>) {
        self.refuse(it.span);
    }

    fn visit_ts_module_declaration(&mut self, it: &TSModuleDeclaration<'a>) {
        self.refuse(it.span);
    }

    fn visit_ts_global_declaration(&mut self, it: &TSGlobalDeclaration<'a>) {
        // Without the shared helper types a module declares the build flags of
        // `import.meta` itself. A JavaScript module cannot, as in `vue-tsc`.
        let import_meta = matches!(
            it.body.body.as_slice(),
            [Statement::TSInterfaceDeclaration(interface)] if interface.id.name == "ImportMeta"
        );
        if import_meta && !self.is_authored(it.span) {
            self.replace(it.span.start, it.span.end, Vec::new());
        } else {
            self.refuse(it.span);
        }
    }

    fn visit_ts_import_equals_declaration(&mut self, it: &TSImportEqualsDeclaration<'a>) {
        self.refuse(it.span);
    }

    fn visit_ts_export_assignment(&mut self, it: &TSExportAssignment<'a>) {
        self.refuse(it.span);
    }
}
