use crate::script_pass::{NodeRule, Root, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{
    CallExpression, ExportAllDeclaration, ExportNamedDeclaration, Expression, ImportDeclaration,
    ImportExpression, StringLiteral, TSExternalModuleReference, TSImportType,
};
use oxc_ast::{AstKind, AstType};
use vize_l0::String;

#[derive(Default)]
pub(crate) struct Specifiers(pub(super) Vec<(u32, u32, String)>);

impl Specifiers {
    /// Module specifiers `program` imports, exports or loads, in source order.
    pub(super) fn collect(program: &oxc_ast::ast::Program<'_>) -> Self {
        ScriptPass::walk(Self::default(), Root::Program(program))
            .map_or_else(Self::default, |(specifiers, _)| specifiers)
    }
}

impl Specifiers {
    fn push(&mut self, literal: &StringLiteral<'_>) {
        self.0.push((
            literal.span.start + 1,
            literal.span.end - 1,
            literal.value.as_str().into(),
        ));
    }
}

impl<'a> Specifiers {
    fn on_import_declaration(&mut self, declaration: &ImportDeclaration<'a>) {
        self.push(&declaration.source);
    }

    fn on_export_named_declaration(&mut self, declaration: &ExportNamedDeclaration<'a>) {
        if let Some(source) = &declaration.source {
            self.push(source);
        }
    }

    fn on_export_all_declaration(&mut self, declaration: &ExportAllDeclaration<'a>) {
        self.push(&declaration.source);
    }

    fn on_import_expression(&mut self, expression: &ImportExpression<'a>) {
        if let Expression::StringLiteral(source) = &expression.source {
            self.push(source);
        }
    }

    fn on_call_expression(&mut self, expression: &CallExpression<'a>) {
        if let Some(source) = expression.common_js_require() {
            self.push(source);
        }
    }

    fn on_ts_import_type(&mut self, import_type: &TSImportType<'a>) {
        self.push(&import_type.source);
    }

    fn on_ts_external_module_reference(&mut self, reference: &TSExternalModuleReference<'a>) {
        self.push(&reference.expression);
    }
}

impl<'a> NodeRule<'a> for Specifiers {
    const ENTER: &'static [AstType] = &[
        AstType::ImportDeclaration,
        AstType::ExportNamedDeclaration,
        AstType::ExportAllDeclaration,
        AstType::ImportExpression,
        AstType::CallExpression,
        AstType::TSImportType,
        AstType::TSExternalModuleReference,
    ];
    const TYPES: TypeSyntax = TypeSyntax::All;

    fn enter(
        &mut self,
        kind: AstKind<'a>,
        _result: &mut crate::rules::script::ScriptLintResult,
    ) -> Walk {
        match kind {
            AstKind::ImportDeclaration(it) => self.on_import_declaration(it),
            AstKind::ExportNamedDeclaration(it) => self.on_export_named_declaration(it),
            AstKind::ExportAllDeclaration(it) => self.on_export_all_declaration(it),
            AstKind::ImportExpression(it) => self.on_import_expression(it),
            AstKind::CallExpression(it) => self.on_call_expression(it),
            AstKind::TSImportType(it) => self.on_ts_import_type(it),
            AstKind::TSExternalModuleReference(it) => self.on_ts_external_module_reference(it),
            _ => {}
        }
        Walk::Children
    }
}
