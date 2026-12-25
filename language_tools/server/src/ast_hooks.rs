//! One compiled oxc walk for the editor's small syntax collectors.
//!
//! Every `Visit` implementation compiles its own copy of oxc's walk functions.
//! The collectors here run for single editor requests, so they share one
//! visitor and act on the nodes they care about through a callback.

#[cfg(feature = "native")]
use oxc_ast::ast::{
    BindingIdentifier, IdentifierReference, TSInterfaceDeclaration, TSModuleDeclaration,
};
use oxc_ast::ast::{
    CallExpression, ComputedMemberExpression, ExportAllDeclaration, ExportNamedDeclaration,
    Expression, ImportDeclaration, ImportExpression, JSXElement, Program, StaticMemberExpression,
    StringLiteral, TSExternalModuleReference, TSImportType, TemplateElement,
};
#[cfg(all(feature = "native", feature = "glyph"))]
use oxc_ast::ast::{TSTemplateLiteralType, TSType, TemplateLiteral};
use oxc_ast_visit::{Visit, walk};

/// A node a collector can act on.
#[derive(Clone, Copy)]
pub(crate) enum Node<'n, 'a> {
    #[cfg(feature = "native")]
    BindingIdentifier(&'n BindingIdentifier<'a>),
    Call(&'n CallExpression<'a>),
    ComputedMember(&'n ComputedMemberExpression<'a>),
    ExportAll(&'n ExportAllDeclaration<'a>),
    ExportNamed(&'n ExportNamedDeclaration<'a>),
    #[cfg(feature = "native")]
    IdentifierReference(&'n IdentifierReference<'a>),
    Import(&'n ImportExpression<'a>),
    ImportDeclaration(&'n ImportDeclaration<'a>),
    JsxElement(&'n JSXElement<'a>),
    StaticMember(&'n StaticMemberExpression<'a>),
    StringLiteral(&'n StringLiteral<'a>),
    TemplateElement(&'n TemplateElement<'a>),
    #[cfg(all(feature = "native", feature = "glyph"))]
    TemplateLiteral(&'n TemplateLiteral<'a>),
    TsExternalModuleReference(&'n TSExternalModuleReference<'a>),
    TsImportType(&'n TSImportType<'a>),
    #[cfg(feature = "native")]
    TsInterface(&'n TSInterfaceDeclaration<'a>),
    #[cfg(feature = "native")]
    TsModule(&'n TSModuleDeclaration<'a>),
    #[cfg(all(feature = "native", feature = "glyph"))]
    TsTemplateLiteralType(&'n TSTemplateLiteralType<'a>),
}

/// What the walk does after a collector entered a node.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Next {
    /// Walk its children, as the default visitor does.
    Children,
    /// Walk its children, then call the collector again with [`Phase::Leave`].
    #[cfg(feature = "native")]
    ChildrenThenLeave,
    /// Leave its children unvisited.
    Skip,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Phase {
    Enter,
    #[cfg(feature = "native")]
    Leave,
}

/// A collector's callback. Its answer is read only on [`Phase::Enter`].
pub(crate) type Hook<'h, 'a> = dyn FnMut(Node<'_, 'a>, Phase) -> Next + 'h;

pub(crate) fn walk_program<'a>(program: &Program<'a>, hook: &mut Hook<'_, 'a>) {
    Hooks { hook }.visit_program(program);
}

pub(crate) fn walk_expression<'a>(expression: &Expression<'a>, hook: &mut Hook<'_, 'a>) {
    Hooks { hook }.visit_expression(expression);
}

#[cfg(all(feature = "native", feature = "glyph"))]
pub(crate) fn walk_ts_type<'a>(ts_type: &TSType<'a>, hook: &mut Hook<'_, 'a>) {
    Hooks { hook }.visit_ts_type(ts_type);
}

struct Hooks<'h, 'k, 'a> {
    hook: &'k mut Hook<'h, 'a>,
}

impl<'a> Hooks<'_, '_, 'a> {
    #[inline]
    fn node(&mut self, node: Node<'_, 'a>, children: impl FnOnce(&mut Self)) {
        match (self.hook)(node, Phase::Enter) {
            Next::Skip => {}
            Next::Children => children(self),
            #[cfg(feature = "native")]
            Next::ChildrenThenLeave => {
                children(self);
                (self.hook)(node, Phase::Leave);
            }
        }
    }
}

macro_rules! hooks {
    ($($(#[$attr:meta])* $visit:ident, $walk:ident, $ty:ident, $node:ident;)*) => {
        impl<'a> Visit<'a> for Hooks<'_, '_, 'a> {
            $(
                $(#[$attr])*
                fn $visit(&mut self, it: &$ty<'a>) {
                    self.node(Node::$node(it), |visitor| walk::$walk(visitor, it));
                }
            )*
        }
    };
}

hooks! {
    #[cfg(feature = "native")]
    visit_binding_identifier, walk_binding_identifier, BindingIdentifier, BindingIdentifier;
    visit_call_expression, walk_call_expression, CallExpression, Call;
    visit_computed_member_expression, walk_computed_member_expression, ComputedMemberExpression, ComputedMember;
    visit_export_all_declaration, walk_export_all_declaration, ExportAllDeclaration, ExportAll;
    visit_export_named_declaration, walk_export_named_declaration, ExportNamedDeclaration, ExportNamed;
    #[cfg(feature = "native")]
    visit_identifier_reference, walk_identifier_reference, IdentifierReference, IdentifierReference;
    visit_import_expression, walk_import_expression, ImportExpression, Import;
    visit_import_declaration, walk_import_declaration, ImportDeclaration, ImportDeclaration;
    visit_jsx_element, walk_jsx_element, JSXElement, JsxElement;
    visit_static_member_expression, walk_static_member_expression, StaticMemberExpression, StaticMember;
    visit_string_literal, walk_string_literal, StringLiteral, StringLiteral;
    visit_template_element, walk_template_element, TemplateElement, TemplateElement;
    #[cfg(all(feature = "native", feature = "glyph"))]
    visit_template_literal, walk_template_literal, TemplateLiteral, TemplateLiteral;
    visit_ts_external_module_reference, walk_ts_external_module_reference, TSExternalModuleReference, TsExternalModuleReference;
    visit_ts_import_type, walk_ts_import_type, TSImportType, TsImportType;
    #[cfg(feature = "native")]
    visit_ts_interface_declaration, walk_ts_interface_declaration, TSInterfaceDeclaration, TsInterface;
    #[cfg(feature = "native")]
    visit_ts_module_declaration, walk_ts_module_declaration, TSModuleDeclaration, TsModule;
    #[cfg(all(feature = "native", feature = "glyph"))]
    visit_ts_template_literal_type, walk_ts_template_literal_type, TSTemplateLiteralType, TsTemplateLiteralType;
}
