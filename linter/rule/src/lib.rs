//! # vize_linter_rule
//!
//! What a Vize lint rule is written against: the traits it implements, the
//! context it reports through, the views of the file it reads, and the
//! helpers that rules of several families share.
//!
//! This crate knows no rule and no preset. `vize_linter` chooses the rules,
//! parses the file and runs them.

#![cfg_attr(
    test,
    expect(
        clippy::disallowed_macros,
        clippy::disallowed_methods,
        clippy::disallowed_types,
        clippy::useless_asref,
        reason = "unit tests build fixtures with std strings and format!"
    )
)]

/// Skip TypeScript type syntax in an oxc `Visit` impl that only inspects
/// runtime syntax (calls, functions, objects, assignments, statements).
///
/// Type annotations, type arguments and parameters, type aliases, interfaces,
/// `implements` clauses and index signatures hold no runtime code, so these
/// visitors see the same nodes while each walk stays shorter and the type
/// walkers are not instantiated once per visitor.
#[doc(hidden)]
#[macro_export]
macro_rules! skip_type_syntax {
    ($a:lifetime) => {
        fn visit_ts_type(&mut self, _: &oxc_ast::ast::TSType<$a>) {}
        fn visit_ts_type_annotation(&mut self, _: &oxc_ast::ast::TSTypeAnnotation<$a>) {}
        fn visit_ts_type_parameter_declaration(
            &mut self,
            _: &oxc_ast::ast::TSTypeParameterDeclaration<$a>,
        ) {
        }
        fn visit_ts_type_parameter_instantiation(
            &mut self,
            _: &oxc_ast::ast::TSTypeParameterInstantiation<$a>,
        ) {
        }
        fn visit_ts_type_alias_declaration(
            &mut self,
            _: &oxc_ast::ast::TSTypeAliasDeclaration<$a>,
        ) {
        }
        fn visit_ts_interface_declaration(&mut self, _: &oxc_ast::ast::TSInterfaceDeclaration<$a>) {
        }
        fn visit_ts_class_implements(&mut self, _: &oxc_ast::ast::TSClassImplements<$a>) {}
        fn visit_ts_index_signature(&mut self, _: &oxc_ast::ast::TSIndexSignature<$a>) {}
    };
}

#[doc(hidden)]
pub mod a11y_helpers;
#[doc(hidden)]
pub mod a11y_markup;
#[doc(hidden)]
pub mod a11y_values;
#[doc(hidden)]
pub mod attribute_policy;
#[doc(hidden)]
pub mod component_name;
pub mod context;
#[doc(hidden)]
pub mod css_engine;
#[doc(hidden)]
pub mod css_value_tokens;
#[doc(hidden)]
pub mod descriptor_analysis;
pub mod diagnostic;
#[doc(hidden)]
pub mod estree;
pub mod html_content_model;
#[doc(hidden)]
pub mod html_helpers;
pub mod ir;
pub mod lint_result;
pub mod markup;
#[doc(hidden)]
pub mod name_patterns;
pub mod native;
#[doc(hidden)]
pub mod options_scope;
#[doc(hidden)]
pub mod props_shape;
pub mod rule;
#[doc(hidden)]
pub mod script_frame;
#[doc(hidden)]
pub mod script_parses;
pub mod script_rule;
#[doc(hidden)]
pub mod tag_policy;
#[doc(hidden)]
pub mod type_sources;
#[doc(hidden)]
pub mod url;
#[doc(hidden)]
pub mod visitor_scope;
#[doc(hidden)]
pub mod vue_next_tick;
